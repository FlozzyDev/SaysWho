import { Link } from 'react-router'
import type { Recording } from '../api/recordings'
import { fmtDate, fmtDuration } from '../lib/fmt'
import { KIND_WORDS, say } from '../lib/words'

export default function RecordingsTable({ recordings }: { recordings: Recording[] }) {
	const rows = [...recordings].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
	return (
		<div className="mt-8 overflow-x-auto border border-line bg-panel">
			<table className="w-full min-w-[760px] text-left">
				<thead className="text-[10.5px] text-dim">
					<tr>
						{['Name', 'Kind', 'Length', 'Speakers', 'People', 'Runs', 'Golden', 'Added'].map((h) => (
							<th key={h} className="px-4 py-3 font-normal">
								{h}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{rows.map((r) => (
						<tr key={r.sha256} className="border-t border-line transition-colors hover:bg-raised">
							<td className="px-4 py-3">
								<Link
									to={`/recordings/${r.sha256}`}
									className="font-medium text-ink underline decoration-edge underline-offset-4 hover:decoration-ink"
								>
									{r.name ?? r.sha256.slice(0, 8)}
								</Link>
							</td>
							<td className="px-4 py-3">{say(KIND_WORDS, r.kind)}</td>
							<td className="px-4 py-3 font-mono text-[12.5px]">
								{r.duration === null ? '' : fmtDuration(r.duration)}
							</td>
							<td className="px-4 py-3">{r.latest?.speakers ?? ''}</td>
							<td className="px-4 py-3">{Object.values(r.latest?.labels ?? {}).join(', ')}</td>
							<td className="px-4 py-3">{r.runCount}</td>
							<td className="px-4 py-3">{r.golden ? (r.golden.complete ? 'complete' : 'draft') : ''}</td>
							<td className="px-4 py-3">{fmtDate(r.createdAt)}</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	)
}
