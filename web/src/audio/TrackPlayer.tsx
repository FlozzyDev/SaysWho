import { PlayIcon } from '../lib/icons'
import { colorOf, UNPLAYED_ALPHA } from './regions'
import { useTransport } from './store'
import { useWave } from './useWave'

interface Props {
	src: string
	peaks?: string
	speaker: string
	label: string
}

export default function TrackPlayer({ src, peaks, speaker, label }: Props) {
	const { container, ws } = useWave({
		src,
		peaks,
		height: 40,
		waveColor: colorOf(speaker) + UNPLAYED_ALPHA,
		progressColor: colorOf(speaker),
	})
	const playing = useTransport((s) => !!ws && s.source === ws && s.playing)

	const play = () => {
		if (!ws) return
		useTransport.getState().claim(ws)
		useTransport.getState().toggle()
	}

	return (
		<div className="flex items-center gap-4 border border-line bg-panel px-4 py-2.5">
			<button
				type="button"
				aria-label={`${playing ? 'Pause' : 'Play'} ${label}`}
				onMouseDown={(e) => e.preventDefault()}
				onClick={play}
				className="play h-8 w-8"
				style={{ color: colorOf(speaker) }}
			>
				<PlayIcon playing={playing} />
			</button>
			<span className="w-28 shrink-0 truncate text-[13px] font-medium">{label}</span>
			<div ref={container} className="min-w-0 flex-1" />
		</div>
	)
}
