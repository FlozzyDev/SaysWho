import clsx from 'clsx'
import { demo, turnAt } from '../demo/demo'
import { type Clock, useClock } from '../lib/clock'
import { colorOf } from '../lib/colors'

const stamp = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

function Words({ clock, index }: { clock: Clock; index: number }) {
	const turn = demo.turns[index]
	const at = useClock(clock, (t) => {
		let k = -1
		for (let i = 0; i < turn.words.length; i++) if (turn.words[i][1] <= t) k = i
		return k
	})
	return (
		<p className="text-[clamp(17px,1.7vw,23px)] leading-[1.5]">
			{turn.words.map(([w, start], i) => (
				<span
					key={`${start}-${w}`}
					className={clsx('mr-[0.3em] transition-colors duration-150', i > at && 'text-faint')}
					style={i === at ? { color: colorOf(turn.speaker) } : undefined}
				>
					{w}
				</span>
			))}
		</p>
	)
}

// The words of the turn being replayed, lighting up as they are spoken.
export default function LiveTranscript({ clock }: { clock: Clock }) {
	const index = useClock(clock, (t) => turnAt(t))
	const turn = demo.turns[index]
	return (
		<div className="min-h-[9.5rem]" aria-hidden="true">
			<p className="mb-2 flex items-baseline gap-3">
				<span
					className="font-display text-[15px] font-semibold uppercase tracking-[0.06em]"
					style={{ color: colorOf(turn.speaker) }}
				>
					{turn.label}
				</span>
				<span className="font-mono text-[11px] text-faint">{stamp(turn.start)}</span>
			</p>
			<Words key={index} clock={clock} index={index} />
		</div>
	)
}

export function Readout({ clock }: { clock: Clock }) {
	const now = useClock(clock, (t) => Math.floor(t))
	const playing = useClock(clock, (_, p) => p)
	return (
		<div className="flex items-center gap-4 font-mono text-[11.5px] text-dim">
			<button
				type="button"
				onClick={clock.toggle}
				aria-label={playing ? 'Pause the replay' : 'Play the replay'}
				className="play h-9 w-9 text-ink hover:bg-ink hover:text-bg"
			>
				<svg viewBox="0 0 10 10" aria-hidden="true">
					{playing ? <path d="M1 0h3v10H1zM6 0h3v10H6z" /> : <path d="M1.5 0 10 5 1.5 10z" />}
				</svg>
			</button>
			<span className="text-[13px] text-ink tabular-nums">
				{stamp(now)} / {stamp(demo.duration)}
			</span>
			<span className="max-sm:hidden">replay of a real run on a scripted call, no sound</span>
		</div>
	)
}
