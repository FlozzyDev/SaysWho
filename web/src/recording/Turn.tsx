import { memo, useEffect, useRef } from 'react'
import type { Turn as TurnData, Word } from '../api/recording'
import { colorOf } from '../audio/regions'
import { useTransport } from '../audio/store'
import { cn } from '../lib/cn'
import { fmtDuration } from '../lib/fmt'
import { wordAt } from '../transcript/wordAt'
import { CURRENT, OVERLAP, UNASSIGNED } from './styles'

interface Props {
	turn: TurnData
	// Index of this turn's first word in `all`.
	offset: number
	all: Word[]
	// Scrolls the transcript so the playing word stays in view.
	follow: (word: HTMLElement) => void
}

// Each turn subscribes to the playing word only when it falls inside the turn, so a time update re-renders at most
// the turn that loses the highlight and the one that gains it.
function Turn({ turn, offset, all, follow }: Props) {
	const current = useTransport((s) => {
		const i = wordAt(all, s.currentTime) - offset
		return i >= 0 && i < turn.words.length ? i : -1
	})
	const active = useRef<HTMLButtonElement>(null)

	useEffect(() => {
		if (current >= 0 && active.current) follow(active.current)
	}, [current, follow])

	const unassigned = turn.speaker === 'unassigned'
	return (
		<section className="border-l-2 pl-4" style={{ borderColor: colorOf(turn.speaker) }}>
			<header className="flex items-baseline gap-3 text-[12px]">
				<span className="font-medium" style={{ color: colorOf(turn.speaker) }}>
					{turn.label}
				</span>
				<span className="font-mono text-[11px] text-dim">{fmtDuration(turn.start)}</span>
			</header>
			<p className={cn('text-[15px] leading-7', unassigned && UNASSIGNED)}>
				{turn.words.map((w, i) => (
					<button
						key={`${w.start}-${w.end}-${w.w}`}
						type="button"
						tabIndex={-1}
						ref={i === current ? active : undefined}
						aria-current={i === current || undefined}
						onMouseDown={(e) => e.preventDefault()}
						onClick={() => useTransport.getState().playAt(w.start)}
						className={cn(
							'mr-1 cursor-pointer px-px hover:underline hover:decoration-dim hover:underline-offset-4',
							w.overlap && OVERLAP,
							i === current && CURRENT,
						)}
					>
						{w.w}
					</button>
				))}
			</p>
		</section>
	)
}

export default memo(Turn)
