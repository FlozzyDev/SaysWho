import { useEffect } from 'react'
import RegionsPlugin from 'wavesurfer.js/plugins/regions'
import { fmtDuration } from '../lib/fmt'
import { PlayIcon } from '../lib/icons'
import { CANVAS_COLORS } from './colors'
import { type Segment, speakerRegions } from './regions'
import { RATES, useTransport } from './store'
import { useWave } from './useWave'

interface Props {
	src: string
	peaks?: string
	timeline: Segment[]
	duration: number
}

export default function MixPlayer({ src, peaks, timeline, duration }: Props) {
	const { container, ws } = useWave({
		src,
		peaks,
		height: 72,
		waveColor: CANVAS_COLORS.ink,
		progressColor: CANVAS_COLORS.accent,
	})
	const { source, playing, currentTime, rate, fineMs, coarseSec } = useTransport()
	const mine = !!ws && source === ws

	useEffect(() => {
		if (!ws) return
		const regions = ws.registerPlugin(RegionsPlugin.create())
		const draw = () => {
			for (const r of speakerRegions(timeline)) {
				regions.addRegion({ start: r.start, end: r.end, color: r.color, drag: false, resize: false })
			}
		}
		if (ws.getDuration() > 0) draw()
		ws.on('ready', draw)
		return () => {
			ws.un('ready', draw)
			regions.destroy()
		}
	}, [ws, timeline])

	useEffect(() => {
		if (!ws) return
		useTransport.getState().setMix(ws)
		return () => {
			if (useTransport.getState().mix === ws) useTransport.getState().setMix(null)
		}
	}, [ws])

	const t = useTransport.getState
	const play = () => {
		if (ws) t().claim(ws)
		t().toggle()
	}

	return (
		<div className="flex flex-col gap-3 border border-line bg-panel p-4">
			<div ref={container} />
			<div className="flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-[11.5px] text-dim">
				<button
					type="button"
					aria-label={mine && playing ? 'Pause' : 'Play'}
					onMouseDown={(e) => e.preventDefault()}
					onClick={play}
					className="play h-10 w-10 text-ink hover:bg-ink hover:text-bg"
				>
					<PlayIcon playing={mine && playing} />
				</button>
				<span className="font-mono text-[13px] text-ink tabular-nums">
					{fmtDuration(mine ? currentTime : 0)} / {fmtDuration(duration)}
				</span>
				<span className="flex items-center gap-1">
					<button
						type="button"
						className="h-6 w-6 border border-line text-ink hover:border-ink"
						aria-label="Slower"
						disabled={rate === RATES[0]}
						onClick={() => t().stepRate(-1)}
					>
						−
					</button>
					<span className="w-10 text-center tabular-nums">{rate}×</span>
					<button
						type="button"
						className="h-6 w-6 border border-line text-ink hover:border-ink"
						aria-label="Faster"
						disabled={rate === RATES[RATES.length - 1]}
						onClick={() => t().stepRate(1)}
					>
						+
					</button>
				</span>
				<span className="label">Skip</span>
				<label className="flex items-center gap-1">
					Arrows
					<input
						title="How far the left and right arrow keys skip, in milliseconds"
						type="number"
						min={1}
						step={50}
						value={fineMs}
						onChange={(e) => t().setFineMs(Number(e.target.value))}
						className="w-16 border border-line bg-bg px-1.5 text-ink"
					/>
					ms
				</label>
				<label className="flex items-center gap-1">
					Shift
					<input
						title="How far Shift with an arrow key skips, in seconds"
						type="number"
						min={1}
						max={59}
						value={coarseSec}
						onChange={(e) => t().setCoarseSec(Number(e.target.value))}
						className="w-12 border border-line bg-bg px-1.5 text-ink"
					/>
					s
				</label>
			</div>
		</div>
	)
}
