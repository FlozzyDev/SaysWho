import { useEffect, useRef, useState } from 'react'
import { labelOf, mixPeaksUrl, type Run, trackPeaksUrl } from '../api/recording'
import { CANVAS_COLORS } from '../audio/colors'
import { colorOf } from '../audio/regions'
import { useTransport } from '../audio/store'
import { fmtDuration } from '../lib/fmt'
import type { Lane } from './field'

type Peaks = { peaks: number[][] }

async function peaksOf(url: string): Promise<number[]> {
	try {
		const res = await fetch(url)
		if (!res.ok) return []
		return ((await res.json()) as Peaks).peaks[0] ?? []
	} catch {
		return []
	}
}

// The player below shows the full clock; this is only where the playhead is.
function Clock() {
	const now = useTransport((s) => Math.floor(s.currentTime))
	return <span className="label">at {fmtDuration(now)}</span>
}

export const canDraw3d = () => typeof WebGL2RenderingContext !== 'undefined'

// The recording in depth: one row of bars per speaker, lit up to the playhead. Click the floor to play from there.
export default function SpeakerField({ sha256, run }: { sha256: string; run: Run }) {
	const canvas = useRef<HTMLCanvasElement>(null)
	const [failed, setFailed] = useState(false)
	const tracks = run.kind === 'A' ? [] : run.tracks
	const key = `${sha256}:${run.id}:${tracks.join(',')}`

	// biome-ignore lint/correctness/useExhaustiveDependencies: key stands for the run's tracks
	useEffect(() => {
		if (!canvas.current) return
		let gone = false
		let dispose = () => {}
		const sources =
			tracks.length > 0
				? tracks.map((id) => ({ id, color: colorOf(id), url: trackPeaksUrl(run.id, id) }))
				: [{ id: 'mix', color: colorOf('speaker_1'), url: mixPeaksUrl(sha256) }]
		Promise.all([import('./field'), ...sources.map((s) => peaksOf(s.url))])
			.then(([{ createField }, ...peaks]) => {
				if (gone || !canvas.current) return
				const lanes: Lane[] = sources.map((s, i) => ({ id: s.id, color: s.color, peaks: peaks[i] as number[] }))
				const field = createField(
					canvas.current,
					{ duration: run.duration, lanes },
					{
						background: CANVAS_COLORS.bg,
						grid: CANVAS_COLORS.line,
						playhead: CANVAS_COLORS.ink,
						still: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
						onSeek: (t) => useTransport.getState().playAt(t),
					},
				)
				field.setTime(useTransport.getState().currentTime)
				const stop = useTransport.subscribe((s) => field.setTime(s.currentTime))
				dispose = () => {
					stop()
					field.dispose()
				}
			})
			.catch(() => setFailed(true))
		return () => {
			gone = true
			dispose()
		}
	}, [key, run.duration])

	if (failed) return null
	return (
		<figure className="hud relative h-[300px] border border-line bg-bg sm:h-[360px]">
			<canvas
				ref={canvas}
				className="block h-full w-full cursor-crosshair"
				role="img"
				aria-label="The recording drawn in 3D: one row of bars per speaker"
			/>
			<figcaption className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between p-3">
				<span className="label">Speaker field</span>
				<Clock />
			</figcaption>
			<ul className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap gap-x-4 gap-y-1">
				{(tracks.length > 0 ? tracks : ['speaker_1']).map((id) => (
					<li key={id} className="flex items-center gap-2 font-mono text-[11px] text-dim">
						<span className="h-[3px] w-4" style={{ background: colorOf(id) }} />
						{tracks.length > 0 ? labelOf(run, id) : 'One voice'}
					</li>
				))}
			</ul>
			<span className="label pointer-events-none absolute right-3 bottom-3">Click to play from there</span>
		</figure>
	)
}
