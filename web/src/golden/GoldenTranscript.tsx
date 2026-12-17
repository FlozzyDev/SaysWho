import { useEffect, useMemo } from 'react'
import type { GoldenWord } from '../api/golden'
import { useTransport } from '../audio/store'
import Spacer from '../lib/Spacer'
import { charsOf, estimateHeight, indexAt } from '../lib/windowing'
import { useFollowWindow } from '../recording/useFollowWindow'
import type { TurnRange } from '../transcript/turns'
import { wordAt } from '../transcript/wordAt'
import EditBox from './EditBox'
import GoldenTurn from './GoldenTurn'
import type { Box, Range } from './selection'

interface Props {
	words: GoldenWord[]
	turns: TurnRange[]
	labelOf: (speaker: string) => string
	sel: Range | null
	box: Box | null
	onPick: (i: number, shift: boolean) => void
	onEdit: () => void
	onInsert: (i: number) => void
	onType: (text: string) => void
	onSave: (text: string) => void
	onCancel: () => void
}

const clip = (r: Range | null, t: TurnRange): Range | null =>
	r && r.from < t.to && r.to > t.from ? { from: Math.max(r.from, t.from), to: Math.min(r.to, t.to) } : null

// The turn that draws the box: the one holding its first word, or for an empty box the turn it ends (the first
// turn for index 0).
const holds = (box: Range, t: TurnRange) =>
	box.from === box.to
		? box.from === 0
			? t.from === 0
			: box.from > t.from && box.from <= t.to
		: box.from >= t.from && box.from < t.to

// Windowed as the run transcript. The open text box is scrolled to when it opens, so it can take the typing.
export default function GoldenTranscript({ words, turns, labelOf, sel, box, ...on }: Props) {
	const { froms, estimates } = useMemo(() => {
		const estimates = turns.map((t) => estimateHeight(charsOf(words.slice(t.from, t.to))))
		return { froms: turns.map((t) => t.from), estimates }
	}, [words, turns])
	const playing = useTransport((s) => indexAt(froms, wordAt(words, s.currentTime)))
	const { setBox, follow, span, show } = useFollowWindow(estimates, playing)
	const boxTurn = box ? turns.findIndex((t) => holds(box, t)) : -1

	useEffect(() => {
		if (boxTurn >= 0) show(boxTurn)
	}, [boxTurn, show])
	const { onType, onSave, onCancel } = on
	return (
		<div
			ref={setBox}
			data-testid="transcript"
			className="relative flex max-h-[60vh] flex-col gap-3 overflow-y-auto rounded-xl border border-line p-3"
		>
			{turns.length === 0 && box ? (
				<EditBox text={box.text ?? ''} onType={onType} onSave={onSave} onCancel={onCancel} />
			) : (
				span.first === 0 && (
					<button
						type="button"
						aria-label="Add words at the start"
						onMouseDown={(e) => e.preventDefault()}
						onClick={() => on.onInsert(0)}
						className="self-start px-1 text-[12px] text-dim hover:bg-raised hover:text-ink"
					>
						{turns.length === 0 ? 'No words. Add words here' : '+ at the start'}
					</button>
				)
			)}
			<Spacer px={span.before} />
			{turns.slice(span.first, span.last).map((t, k) => {
				const here = !!box && holds(box, t)
				return (
					<div key={t.from} data-index={span.first + k}>
						<GoldenTurn
							turn={t}
							label={labelOf(t.speaker)}
							all={words}
							sel={clip(sel, t)}
							box={here || clip(box, t) ? box : null}
							boxHere={here}
							follow={follow}
							{...on}
						/>
					</div>
				)
			})}
			<Spacer px={span.after} />
		</div>
	)
}
