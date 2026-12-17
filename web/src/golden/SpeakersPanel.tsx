import type { GoldenEdit, GoldenSpeaker, GoldenWord } from '../api/golden'
import { usePeople } from '../api/people'
import { colorOf } from '../audio/regions'
import { cn } from '../lib/cn'
import { plural } from '../lib/fmt'

interface Props {
	speakers: GoldenSpeaker[]
	words: GoldenWord[]
	canAddSpeaker: boolean
	busy: boolean
	onEdit: (edit: GoldenEdit) => void
}

const field = 'border border-line bg-bg px-2 py-0.5 text-[13px] disabled:opacity-40'

function Row({
	s,
	others,
	count,
	busy,
	onEdit,
}: { s: GoldenSpeaker; others: GoldenSpeaker[]; count: number } & Pick<Props, 'busy' | 'onEdit'>) {
	const { data: people = [] } = usePeople()
	const linked = s.entityId !== null
	const saveName = (value: string) => {
		const name = value.trim() || null
		if (name !== s.name) onEdit({ op: 'setIdentity', speaker: s.speaker, entityId: null, name })
	}
	return (
		<li className="flex flex-wrap items-center gap-2">
			<span className="size-3 rounded-full" style={{ background: colorOf(s.speaker) }} />
			<span className="min-w-28 font-medium">{s.label}</span>
			<span className="min-w-20 text-[12px] text-dim">{plural(count, 'word')}</span>
			{/* While linked to a person the name is the bank's; unlink with "Not in the bank" to type one. */}
			<input
				key={`${s.name}-${s.entityId}`}
				aria-label={`Name of ${s.label}`}
				placeholder="Name"
				defaultValue={linked ? s.label : (s.name ?? '')}
				readOnly={linked}
				disabled={busy}
				className={cn(field, linked && 'text-dim')}
				onBlur={(e) => !linked && saveName(e.currentTarget.value)}
				onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
			/>
			<select
				aria-label={`Person for ${s.label}`}
				value={s.entityId ?? ''}
				disabled={busy}
				className={field}
				onChange={(e) => {
					const id = e.target.value ? Number(e.target.value) : null
					onEdit({ op: 'setIdentity', speaker: s.speaker, entityId: id, name: id === null ? s.name : null })
				}}
			>
				<option value="">Not in the bank</option>
				{people.map((p) => (
					<option key={p.id} value={p.id}>
						{p.label}
					</option>
				))}
			</select>
			{others.length > 0 && (
				<select
					aria-label={`Merge ${s.label} into`}
					value=""
					disabled={busy}
					className={field}
					onChange={(e) => onEdit({ op: 'mergeSpeakers', from: s.speaker, into: e.target.value })}
				>
					<option value="">Merge into…</option>
					{others.map((o) => (
						<option key={o.speaker} value={o.speaker}>
							{o.label}
						</option>
					))}
				</select>
			)}
		</li>
	)
}

export default function SpeakersPanel({ speakers, words, canAddSpeaker, busy, onEdit }: Props) {
	const counts = new Map<string, number>()
	for (const w of words) counts.set(w.speaker, (counts.get(w.speaker) ?? 0) + 1)
	return (
		<div className="flex flex-col gap-2">
			<ul aria-label="Speakers" className="flex flex-col gap-2">
				{speakers.map((s) => (
					<Row
						key={s.speaker}
						s={s}
						others={speakers.filter((o) => o.speaker !== s.speaker)}
						count={counts.get(s.speaker) ?? 0}
						busy={busy}
						onEdit={onEdit}
					/>
				))}
			</ul>
			<button
				type="button"
				className="self-start text-[13px] text-ink underline decoration-edge underline-offset-4 hover:decoration-ink disabled:opacity-40"
				disabled={busy || !canAddSpeaker}
				onClick={() => onEdit({ op: 'addSpeaker' })}
			>
				Add a speaker
			</button>
		</div>
	)
}
