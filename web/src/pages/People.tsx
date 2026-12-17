import { useState } from 'react'
import { Link } from 'react-router'
import { type Person, useDeletePerson, useMergePerson, usePeople } from '../api/people'
import { fmtDate, plural } from '../lib/fmt'
import Name from '../people/Name'
import { btn } from '../people/styles'

type Action = { kind: 'merge' | 'delete'; id: number; into?: number }

function Row({ person, all }: { person: Person; all: Person[] }) {
	const merge = useMergePerson()
	const remove = useDeletePerson()
	const [action, setAction] = useState<Action | null>(null)
	const others = all.filter((p) => p.id !== person.id)
	const target = others.find((p) => p.id === action?.into)
	const failure = merge.error ?? remove.error
	const choose = (next: Action | null) => {
		merge.reset()
		remove.reset()
		setAction(next)
	}

	return (
		<tr className="border-t border-line align-top">
			<td className="px-4 py-3">
				<Name person={person} all={all} />
				{action?.kind === 'delete' && (
					<p className="mt-2 text-sm">
						Delete {person.label}? Their {plural(person.samples, 'voice sample')} {person.samples === 1 ? 'is' : 'are'}{' '}
						deleted too.{' '}
						<button type="button" className={btn} onClick={() => remove.mutate(person.id)}>
							Delete
						</button>{' '}
						<button type="button" className={btn} onClick={() => choose(null)}>
							Cancel
						</button>
					</p>
				)}
				{action?.kind === 'merge' && (
					<p className="mt-2 text-sm">
						<select
							aria-label={`Merge ${person.label} into`}
							className="border border-line bg-bg px-1 py-0.5"
							value={action.into ?? ''}
							onChange={(e) => setAction({ ...action, into: Number(e.target.value) })}
						>
							<option value="" disabled>
								Merge into...
							</option>
							{others.map((p) => (
								<option key={p.id} value={p.id}>
									{p.label}
								</option>
							))}
						</select>{' '}
						{target && (
							<>
								{person.label} will disappear into {target.label}.{' '}
								<button type="button" className={btn} onClick={() => merge.mutate({ id: person.id, into: target.id })}>
									Merge
								</button>{' '}
							</>
						)}
						<button type="button" className={btn} onClick={() => choose(null)}>
							Cancel
						</button>
					</p>
				)}
				{failure && (
					<p role="alert" className="mt-2 text-sm text-bad">
						{failure.message}
					</p>
				)}
			</td>
			<td className="px-4 py-3">{person.samples}</td>
			<td className="px-4 py-3">{fmtDate(person.createdAt)}</td>
			<td className="px-4 py-3">
				{person.recordings.map((r) => (
					<Link
						key={`${r.sha256}-${r.runId}`}
						to={`/recordings/${r.sha256}`}
						className="mr-3 text-ink underline decoration-edge underline-offset-4 hover:decoration-ink"
					>
						{r.name ?? r.sha256.slice(0, 8)}
					</Link>
				))}
			</td>
			<td className="px-4 py-3 text-right">
				{others.length > 0 && (
					<button type="button" className={`${btn} mr-2`} onClick={() => choose({ kind: 'merge', id: person.id })}>
						Merge
					</button>
				)}
				<button type="button" className={btn} onClick={() => choose({ kind: 'delete', id: person.id })}>
					Delete
				</button>
			</td>
		</tr>
	)
}

export default function People() {
	const { data, error, isPending } = usePeople()
	const people = [...(data ?? [])].sort((a, b) => Number(!a.name) - Number(!b.name))

	return (
		<>
			<h1 className="font-display text-[28px] font-semibold uppercase">People</h1>
			{isPending ? (
				<p className="mt-4 text-dim">Loading...</p>
			) : error ? (
				<p className="mt-4 text-bad">{error.message}</p>
			) : people.length === 0 ? (
				<p className="mt-4 text-dim">
					Nobody is in the bank yet. Upload a recording, or run <code>pnpm enroll</code>.
				</p>
			) : (
				<div className="mt-8 overflow-x-auto border border-line bg-panel">
					<table className="w-full min-w-[640px] text-left">
						<thead className="text-[10.5px] text-dim">
							<tr>
								<th className="px-4 py-3 font-normal">Person</th>
								<th className="px-4 py-3 font-normal">Samples</th>
								<th className="px-4 py-3 font-normal">Added</th>
								<th className="px-4 py-3 font-normal">Recordings</th>
								<th />
							</tr>
						</thead>
						<tbody>
							{people.map((p) => (
								<Row key={p.id} person={p} all={people} />
							))}
						</tbody>
					</table>
				</div>
			)}
		</>
	)
}
