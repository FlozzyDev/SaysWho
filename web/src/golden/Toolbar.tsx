import type { GoldenSpeaker } from '../api/golden'
import { colorOf } from '../audio/regions'
import { cn } from '../lib/cn'
import { plural } from '../lib/fmt'
import type { EditKeys } from './useEditKeys'

interface Props {
	count: number
	ignored: boolean
	speakers: GoldenSpeaker[]
	canAddSpeaker: boolean
	canUndo: boolean
	busy: boolean
	keys: EditKeys
}

const btn = 'btn'

// Buttons keep the focus where it was, so Enter and Space go on meaning what the key map says.
const keep = (e: React.MouseEvent) => e.preventDefault()

export default function Toolbar({ count, ignored, speakers, canAddSpeaker, canUndo, busy, keys }: Props) {
	const none = count === 0 || busy
	return (
		<div role="toolbar" aria-label="Edit" className="flex flex-wrap items-center gap-2 text-[13px]">
			<span className="min-w-36 text-dim">{count ? `${plural(count, 'word')} selected` : 'Nothing selected'}</span>
			{(
				[
					['Fix text', 'Enter', keys.fix],
					['Add after', 'A', keys.addAfter],
					['Delete', 'Del', keys.remove],
					[ignored ? 'Stop ignoring' : 'Ignore', 'I', keys.ignore],
					['Clear', 'C', keys.clear],
				] as const
			).map(([name, key, run]) => (
				<button key={key} type="button" className={btn} disabled={none} onMouseDown={keep} onClick={run}>
					{name} <kbd className="text-dim">{key}</kbd>
				</button>
			))}
			<span className="ml-2 text-dim">Move to</span>
			{speakers.map((s, i) => (
				<button
					key={s.speaker}
					type="button"
					className={cn(btn, 'flex items-center gap-1')}
					disabled={none}
					onMouseDown={keep}
					onClick={() => keys.moveToNth(i + 1)}
				>
					<span className="size-2 rounded-full" style={{ background: colorOf(s.speaker) }} />
					{s.label} <kbd className="text-dim">{i + 1}</kbd>
				</button>
			))}
			<button
				type="button"
				className={btn}
				disabled={busy || !canAddSpeaker}
				onMouseDown={keep}
				onClick={keys.newSpeaker}
			>
				New speaker <kbd className="text-dim">N</kbd>
			</button>
			<button
				type="button"
				className={cn(btn, 'ml-2')}
				disabled={busy || !canUndo}
				onMouseDown={keep}
				onClick={keys.undo}
			>
				Undo <kbd className="text-dim">Ctrl+Z</kbd>
			</button>
		</div>
	)
}
