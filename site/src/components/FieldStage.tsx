import { useEffect, useRef, useState } from 'react'
import { demo } from '../demo/demo'
import type { Clock } from '../lib/clock'
import { COLORS, colorOf } from '../lib/colors'

// The 3D view of the demo run, driven by the replay clock. It loads after the page has painted.
export default function FieldStage({ clock, className }: { clock: Clock; className?: string }) {
	const canvas = useRef<HTMLCanvasElement>(null)
	const [ready, setReady] = useState(false)

	useEffect(() => {
		if (!canvas.current || typeof WebGL2RenderingContext === 'undefined') return
		let gone = false
		let dispose = () => {}
		import('../../../web/src/field/field')
			.then(({ createField }) => {
				if (gone || !canvas.current) return
				const field = createField(
					canvas.current,
					{
						duration: demo.duration,
						lanes: demo.lanes.map((l) => ({ id: l.id, color: colorOf(l.id), peaks: l.peaks })),
					},
					{
						background: COLORS.bg,
						grid: COLORS.line,
						playhead: COLORS.ink,
						still: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
						onSeek: (t) => clock.seek(t),
					},
				)
				field.setTime(clock.now())
				const stop = clock.subscribe(() => field.setTime(clock.now()))
				setReady(true)
				dispose = () => {
					stop()
					field.dispose()
				}
			})
			.catch(() => {})
		return () => {
			gone = true
			dispose()
		}
	}, [clock])

	return (
		<div className={className}>
			<canvas
				ref={canvas}
				role="img"
				aria-label="A replay of a four-speaker recording drawn in 3D: one row of bars per speaker"
				className="block h-full w-full cursor-crosshair transition-opacity duration-700"
				style={{ opacity: ready ? 1 : 0 }}
			/>
		</div>
	)
}
