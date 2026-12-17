import { memo, useEffect, useRef } from 'react'
import type { GoldenWord as Word } from '../api/golden'
import { colorOf } from '../audio/regions'
import { useTransport } from '../audio/store'
import { fmtDuration } from '../lib/fmt'
import type { TurnRange } from '../transcript/turns'
import { wordAt } from '../transcript/wordAt'
import EditBox from './EditBox'
import GoldenWord from './GoldenWord'
import { type Box, boxText, type Range } from './selection'

interface Props {
	turn: TurnRange
	label: string
	all: Word[]
	// The selection clipped to this turn, or null.
	sel: Range | null
	// The open text box when it touches this turn. It is drawn in the turn where `boxHere`, in place of its words;
	// a later turn it reaches shows its words struck through.
	box: Box | null
	boxHere: boolean
	follow: (word: HTMLElement) => void
	onPick: (i: number, shift: boolean) => void
	onEdit: () => void
	onInsert: (i: number) => void
	onType: (text: string) => void
	onSave: (text: string) => void
	onCancel: () => void
}

const inside = (r: Range | null, i: number) => !!r && i >= r.from && i < r.to

// As the run transcript's Turn: the playing word is read only while it falls inside this turn.
function GoldenTurn({ turn, label, all, sel, box, boxHere, follow, onPick, onEdit, onInsert, ...boxFns }: Props) {
	const current = useTransport((s) => {
		const i = wordAt(all, s.currentTime)
		return i >= turn.from && i < turn.to ? i : -1
	})
	const active = useRef<HTMLButtonElement>(null)
	useEffect(() => {
		if (current >= 0 && active.current) follow(active.current)
	}, [current, follow])

	const boxAt = boxHere && box ? box.from : -1
	const editBox = box && <EditBox key="box" text={boxText(all, box)} {...boxFns} />
	const items = []
	for (let i = turn.from; i < turn.to; i++) {
		if (i === boxAt) items.push(editBox)
		const covered = inside(box, i)
		if (covered && boxHere) continue
		items.push(
			<GoldenWord
				key={i}
				word={all[i]}
				index={i}
				selected={inside(sel, i)}
				replaced={covered}
				current={i === current}
				ref={i === current ? active : undefined}
				onPick={onPick}
				onEdit={onEdit}
			/>,
		)
	}
	if (boxAt === turn.to) items.push(editBox)

	const color = colorOf(turn.speaker)
	return (
		<section className="border-l-4 pl-3" style={{ borderColor: color }}>
			<header className="flex gap-2 text-[12px]">
				<span className="font-medium" style={{ color }}>
					{label}
				</span>
				<span className="font-mono text-dim">{fmtDuration(turn.start)}</span>
			</header>
			<p className="leading-7">
				{items}
				<button
					type="button"
					aria-label="Add words here"
					onMouseDown={(e) => e.preventDefault()}
					onClick={() => onInsert(turn.to)}
					className="px-1 text-dim hover:bg-raised hover:text-ink"
				>
					+
				</button>
			</p>
		</section>
	)
}

export default memo(GoldenTurn)
