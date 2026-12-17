import {
	AdditiveBlending,
	BufferGeometry,
	Color,
	DynamicDrawUsage,
	Float32BufferAttribute,
	Fog,
	InstancedBufferAttribute,
	InstancedMesh,
	LineBasicMaterial,
	LineSegments,
	type Material,
	Mesh,
	MeshBasicMaterial,
	Object3D,
	PerspectiveCamera,
	Plane,
	PlaneGeometry,
	Raycaster,
	Scene,
	Vector2,
	Vector3,
	WebGLRenderer,
} from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'

export interface Lane {
	id: string
	color: string
	// Loudness per slice of time, 0 to 1, any length.
	peaks: number[]
}

export interface FieldData {
	duration: number
	lanes: Lane[]
}

export interface FieldOptions {
	background: string
	grid: string
	playhead: string
	// Called with a time in seconds when the floor is clicked.
	onSeek?: (seconds: number) => void
	// Still camera and no idle motion.
	still?: boolean
}

export interface Field {
	setTime: (seconds: number) => void
	dispose: () => void
}

// Bars per lane. Each is one slice of the recording.
const BINS = 300
// The recording is laid along x from -WIDTH/2 to WIDTH/2; lanes are spaced along z.
const WIDTH = 24
const LANE_GAP = 2.1
const BAR_HEIGHT = 2.7
// Bars ahead of the playhead are drawn at this share of their colour.
const AHEAD = 0.22
// Bars within this many bins behind the playhead are lifted and brightened.
const WAKE = 14

function resample(peaks: number[], bins: number): Float32Array {
	const out = new Float32Array(bins)
	if (peaks.length === 0) return out
	const step = peaks.length / bins
	let top = 0
	for (let i = 0; i < bins; i++) {
		const from = Math.floor(i * step)
		const to = Math.max(from + 1, Math.floor((i + 1) * step))
		let m = 0
		for (let k = from; k < to && k < peaks.length; k++) m = Math.max(m, Math.abs(peaks[k]))
		out[i] = m
		top = Math.max(top, m)
	}
	// Loudness is shown on a curve, so quiet speech is still visible.
	if (top > 0) for (let i = 0; i < bins; i++) out[i] = (out[i] / top) ** 0.7
	return out
}

function floorGrid(depth: number, color: string): LineSegments {
	const pts: number[] = []
	const half = WIDTH / 2
	const back = -depth / 2 - 1.4
	const front = depth / 2 + 1.4
	for (let i = 0; i <= 24; i++) {
		const x = -half + (WIDTH * i) / 24
		pts.push(x, 0, back, x, 0, front)
	}
	for (let z = back; z <= front + 0.001; z += 0.7) pts.push(-half, 0, z, half, 0, z)
	const g = new BufferGeometry()
	g.setAttribute('position', new Float32BufferAttribute(pts, 3))
	return new LineSegments(g, new LineBasicMaterial({ color, transparent: true, opacity: 0.5 }))
}

export function createField(canvas: HTMLCanvasElement, data: FieldData, options: FieldOptions): Field {
	const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' })
	renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))

	const scene = new Scene()
	scene.background = new Color(options.background)
	const fog = new Fog(options.background, 16, 44)
	scene.fog = fog
	const camera = new PerspectiveCamera(34, 1, 0.1, 100)

	const lanes = data.lanes
	const depth = Math.max(0, lanes.length - 1) * LANE_GAP
	const grid = floorGrid(depth, options.grid)
	scene.add(grid)

	const dummy = new Object3D()
	const barWidth = (WIDTH / BINS) * 0.6
	const levels = lanes.map((l) => resample(l.peaks, BINS))
	const base = lanes.map((l) => new Color(l.color))
	const meshes = lanes.map((lane, li) => {
		const mesh = new InstancedMesh(
			new PlaneGeometry(barWidth, 1),
			new MeshBasicMaterial({ transparent: true, blending: AdditiveBlending, depthWrite: false, side: 2 }),
			BINS,
		)
		mesh.instanceMatrix.setUsage(DynamicDrawUsage)
		mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(BINS * 3), 3)
		mesh.instanceColor.setUsage(DynamicDrawUsage)
		mesh.position.z = li * LANE_GAP - depth / 2
		mesh.name = lane.id
		scene.add(mesh)
		return mesh
	})

	const head = new Mesh(
		new PlaneGeometry(0.05, 1),
		new MeshBasicMaterial({ color: options.playhead, transparent: true, opacity: 0.9, side: 2 }),
	)
	head.rotation.x = -Math.PI / 2
	head.scale.y = depth + 3.4
	head.position.y = 0.01
	scene.add(head)
	const composer = new EffectComposer(renderer)
	composer.addPass(new RenderPass(scene, camera))
	const bloom = new UnrealBloomPass(new Vector2(1, 1), 0.62, 0.7, 0.12)
	composer.addPass(bloom)
	composer.addPass(new OutputPass())

	let time = 0
	let drawn = -1
	const tint = new Color()
	const paint = () => {
		const at = data.duration > 0 ? (time / data.duration) * BINS : 0
		for (let li = 0; li < meshes.length; li++) {
			const mesh = meshes[li]
			const level = levels[li]
			for (let i = 0; i < BINS; i++) {
				const behind = at - i
				const wake = behind >= 0 && behind < WAKE ? 1 - behind / WAKE : 0
				const h = Math.max(0.012, level[i] * BAR_HEIGHT * (1 + wake * 0.35))
				dummy.position.set(-WIDTH / 2 + ((i + 0.5) * WIDTH) / BINS, h / 2, 0)
				dummy.scale.set(1, h, 1)
				dummy.updateMatrix()
				mesh.setMatrixAt(i, dummy.matrix)
				const lit = behind >= 0 ? 0.62 + wake * 0.9 : AHEAD
				tint.copy(base[li]).multiplyScalar(lit * (0.35 + level[i] * 0.65))
				mesh.setColorAt(i, tint)
			}
			mesh.instanceMatrix.needsUpdate = true
			if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
		}
		const x = -WIDTH / 2 + (data.duration > 0 ? time / data.duration : 0) * WIDTH
		head.position.x = x
	}

	// The camera rests above the front edge and leans a little with the pointer.
	const rest = new Vector3(0, 3.9 + depth * 0.24, 11.4 + depth * 0.5)
	const lean = new Vector2()
	const leanTo = new Vector2()
	const look = new Vector3(0, 0.95, 0)

	const size = () => {
		const box = canvas.parentElement ?? canvas
		const w = Math.max(1, box.clientWidth)
		const h = Math.max(1, box.clientHeight)
		renderer.setSize(w, h, false)
		composer.setSize(w, h)
		camera.aspect = w / h
		// A narrow box pulls the camera back so the whole recording stays in frame.
		const fit = Math.max(1, 2.5 / camera.aspect)
		camera.position.copy(rest).multiplyScalar(fit)
		fog.near = 16 * fit
		fog.far = 44 * fit
		camera.updateProjectionMatrix()
	}
	const watcher = new ResizeObserver(size)
	watcher.observe(canvas.parentElement ?? canvas)
	size()

	const ray = new Raycaster()
	const pointer = new Vector2()
	const hit = new Vector3()
	const plane = new Plane()
	const upright = new Vector3(0, 0, 1)
	const share = (x: number) => (x + WIDTH / 2) / WIDTH
	// A click on a bar means that bar's moment, not the floor seen behind it. Nearest lane first.
	const onBar = (): number | null => {
		for (let li = lanes.length - 1; li >= 0; li--) {
			plane.set(upright, -meshes[li].position.z)
			if (!ray.ray.intersectPlane(plane, hit) || hit.y < 0) continue
			const bin = Math.floor(share(hit.x) * BINS)
			if (bin >= 0 && bin < BINS && hit.y <= levels[li][bin] * BAR_HEIGHT) return share(hit.x)
		}
		return null
	}
	const toTime = (e: MouseEvent): number | null => {
		const r = canvas.getBoundingClientRect()
		pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
		ray.setFromCamera(pointer, camera)
		const bar = onBar()
		if (bar !== null) return bar * data.duration
		const d = ray.ray.direction
		if (Math.abs(d.y) < 1e-4) return null
		const t = -ray.ray.origin.y / d.y
		if (t <= 0) return null
		hit.copy(ray.ray.origin).addScaledVector(d, t)
		const at = share(hit.x)
		return at < -0.02 || at > 1.02 ? null : Math.min(1, Math.max(0, at)) * data.duration
	}
	const move = (e: PointerEvent) => {
		const r = canvas.getBoundingClientRect()
		leanTo.set(((e.clientX - r.left) / r.width - 0.5) * 2, ((e.clientY - r.top) / r.height - 0.5) * 2)
	}
	const leave = () => leanTo.set(0, 0)
	const click = (e: MouseEvent) => {
		const t = toTime(e)
		if (t !== null) options.onSeek?.(t)
	}
	if (!options.still) {
		canvas.addEventListener('pointermove', move)
		canvas.addEventListener('pointerleave', leave)
	}
	canvas.addEventListener('click', click)

	let frame = 0
	let stopped = false
	const started = performance.now()
	const tick = () => {
		if (stopped) return
		frame = requestAnimationFrame(tick)
		const bin = Math.floor((time / Math.max(data.duration, 1e-6)) * BINS * 4)
		if (bin !== drawn) {
			drawn = bin
			paint()
		}
		const fit = Math.max(1, 2.5 / camera.aspect)
		if (!options.still) {
			lean.lerp(leanTo, 0.05)
			const drift = Math.sin((performance.now() - started) / 6000) * 0.5
			camera.position.set((rest.x + lean.x * 2.4 + drift) * fit, (rest.y - lean.y * 1.1) * fit, rest.z * fit)
		}
		camera.lookAt(look)
		composer.render()
	}
	paint()
	tick()

	return {
		setTime(seconds) {
			time = Math.min(Math.max(0, seconds), data.duration)
		},
		dispose() {
			stopped = true
			cancelAnimationFrame(frame)
			watcher.disconnect()
			canvas.removeEventListener('pointermove', move)
			canvas.removeEventListener('pointerleave', leave)
			canvas.removeEventListener('click', click)
			for (const m of [...meshes, grid, head]) {
				m.geometry.dispose()
				;(m.material as Material).dispose()
			}
			for (const m of meshes) m.dispose()
			for (const pass of composer.passes) pass.dispose()
			composer.dispose()
			renderer.dispose()
		},
	}
}
