import type { GoldenWord as Word } from '../api/golden'
import { useTransport } from '../audio/store'
import { cn } from '../lib/cn'
import { CURRENT } from '../recording/styles'

export const IGNORED = 'line-through opacity-50'
export const SELECTED = 'ring-1 ring-ink ring-offset-2 ring-offset-panel'
// A word the open text box will replace, when the box is drawn in an earlier turn.
export const REPLACED = 'line-through opacity-40'

interface Props {
	word: Word
	index: number
	selected: boolean
	replaced: boolean
	current: boolean
	ref?: React.Ref<HTMLButtonElement>
	onPick: (i: number, shift: boolean) => void
	onEdit: () => void
}

// A click selects the word and plays from it; shift-click extends the selection without moving the audio.
export default function GoldenWord({ word, index, selected, replaced, current, ref, onPick, onEdit }: Props) {
	return (
		<button
			type="button"
			tabIndex={-1}
			ref={ref}
			aria-current={current || undefined}
			aria-pressed={selected}
			onMouseDown={(e) => e.preventDefault()}
			onClick={(e) => {
				onPick(index, e.shiftKey)
				if (!e.shiftKey) useTransport.getState().playAt(word.start)
			}}
			onDoubleClick={onEdit}
			className={cn(
				'mr-1 cursor-pointer px-px hover:underline hover:decoration-dim hover:underline-offset-4',
				word.ignore && IGNORED,
				selected && SELECTED,
				replaced && REPLACED,
				current && CURRENT,
			)}
		>
			{word.w}
		</button>
	)
}
