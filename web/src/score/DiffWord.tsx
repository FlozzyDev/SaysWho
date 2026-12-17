import type { DiffCell, DiffSide } from '../api/score'
import { useTransport } from '../audio/store'
import { cn } from '../lib/cn'
import { MARK } from './marks'

const DESCRIBE = { wrong: 'wrong word', missed: 'missed', extra: 'extra', speaker: 'right word, wrong speaker' }

function Word({ side, className, title }: { side: DiffSide; className?: string; title?: string }) {
	return (
		<button
			type="button"
			tabIndex={-1}
			title={title}
			onMouseDown={(e) => e.preventDefault()}
			onClick={() => useTransport.getState().playAt(side.start)}
			className={cn(
				'mr-1 cursor-pointer px-px hover:underline hover:decoration-dim hover:underline-offset-4',
				className,
			)}
		>
			{side.w}
		</button>
	)
}

const marks = (cell: DiffCell) => {
	const kind = cell.type === 'same' ? null : cell.type
	return {
		className: cn(kind && MARK[kind], cell.speakerWrong && MARK.speaker),
		title: [kind && DESCRIBE[kind], cell.speakerWrong && DESCRIBE.speaker].filter(Boolean).join(', ') || undefined,
	}
}

export function GoldenSide({ cell }: { cell: DiffCell }) {
	if (!cell.golden) return null
	return <Word side={cell.golden} {...marks(cell)} />
}

export function RunSide({ cell }: { cell: DiffCell }) {
	if (!cell.run) {
		return cell.type === 'missed' ? <span aria-hidden data-gap className={cn('mr-1', MARK.gap)} /> : null
	}
	return <Word side={cell.run} {...marks(cell)} />
}
