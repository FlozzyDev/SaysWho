import { useState } from 'react'
import { type Person, useMergePerson, useRenamePerson } from '../api/people'
import { btn } from './styles'

export default function Name({ person, all }: { person: Person; all: Person[] }) {
	const rename = useRenamePerson()
	const merge = useMergePerson()
	const [draft, setDraft] = useState<string | null>(null)

	const clash = rename.isError && rename.error.message.includes('merge them')
	const other = clash ? all.find((p) => p.name?.toLowerCase() === draft?.trim().toLowerCase()) : undefined

	const save = () =>
		draft !== null && rename.mutate({ id: person.id, name: draft }, { onSuccess: () => setDraft(null) })
	const cancel = () => {
		setDraft(null)
		rename.reset()
	}

	if (draft === null) {
		return (
			<button
				type="button"
				className={person.name ? 'hover:underline' : 'italic text-dim hover:underline'}
				onClick={() => setDraft(person.name ?? '')}
			>
				{person.label}
			</button>
		)
	}
	return (
		<span className="flex flex-wrap items-center gap-2">
			<input
				ref={(el) => el?.focus()}
				aria-label={`Name for ${person.label}`}
				className="border border-line bg-bg px-2 py-0.5"
				value={draft}
				onChange={(e) => setDraft(e.target.value)}
				onKeyDown={(e) => (e.key === 'Enter' ? save() : e.key === 'Escape' ? cancel() : undefined)}
			/>
			{rename.isError && <span className="text-sm text-bad">{rename.error.message}</span>}
			{merge.isError && <span className="text-sm text-bad">{merge.error.message}</span>}
			{other && (
				<button type="button" className={btn} onClick={() => merge.mutate({ id: person.id, into: other.id })}>
					Merge into {other.label}
				</button>
			)}
		</span>
	)
}
