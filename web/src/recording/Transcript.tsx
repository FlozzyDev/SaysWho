import { useMemo } from 'react'
import type { Turn as TurnData } from '../api/recording'
import { useTransport } from '../audio/store'
import Spacer from '../lib/Spacer'
import { charsOf, estimateHeight, indexAt } from '../lib/windowing'
import { wordAt } from '../transcript/wordAt'
import { OVERLAP, UNASSIGNED } from './styles'
import Turn from './Turn'
import { useFollowWindow } from './useFollowWindow'

// Only the turns near the view are drawn.
export default function Transcript({ turns }: { turns: TurnData[] }) {
	const { all, offsets, estimates } = useMemo(() => {
		const offsets: number[] = []
		let n = 0
		for (const t of turns) {
			offsets.push(n)
			n += t.words.length
		}
		const estimates = turns.map((t) => estimateHeight(charsOf(t.words)))
		return { all: turns.flatMap((t) => t.words), offsets, estimates }
	}, [turns])
	const playing = useTransport((s) => indexAt(offsets, wordAt(all, s.currentTime)))
	const { setBox, follow, span } = useFollowWindow(estimates, playing)

	if (turns.length === 0) return <p className="text-dim">No words were heard.</p>
	return (
		<div className="flex flex-col gap-2">
			<p className="flex gap-4 text-[12px] text-dim">
				<span className={OVERLAP}>spoken over someone</span>
				<span className={UNASSIGNED}>not assigned to a speaker</span>
			</p>
			<div
				ref={setBox}
				data-testid="transcript"
				className="relative flex max-h-[60vh] flex-col gap-5 overflow-y-auto border border-line bg-panel p-5"
			>
				<Spacer px={span.before} />
				{turns.slice(span.first, span.last).map((t, k) => {
					const i = span.first + k
					return (
						<div key={`${t.speaker}-${t.start}`} data-index={i}>
							<Turn turn={t} offset={offsets[i]} all={all} follow={follow} />
						</div>
					)
				})}
				<Spacer px={span.after} />
			</div>
		</div>
	)
}
