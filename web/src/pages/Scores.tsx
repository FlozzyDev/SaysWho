import { Link } from 'react-router'
import { type Scores as ScoresData, useScores } from '../api/scores'
import { fmtDuration, plural } from '../lib/fmt'
import { KIND_WORDS, METHOD_WORDS, say } from '../lib/words'

const METHODS = Object.keys(METHOD_WORDS)

const pct = (x: number | null) => (x === null ? '-' : `${(x * 100).toFixed(1)}%`)

// How many recordings the averages cover: one count when every method has the same, else one per method.
export function averageLabel(averages: ScoresData['averages']) {
	const counts = METHODS.filter((m) => averages[m]).map((m) => [m, averages[m].recordings] as const)
	if (counts.length === 0) return 'Average over complete golden records'
	if (counts.every(([, n]) => n === counts[0][1])) {
		return `Average over ${plural(counts[0][1], 'complete golden record')}`
	}
	return `Average over complete golden records (${counts.map(([m, n]) => `${METHOD_WORDS[m]} ${n}`).join(', ')})`
}

export default function Scores() {
	const { data, error, isPending } = useScores()

	return (
		<>
			<h1 className="font-display text-[28px] font-semibold uppercase">Scores</h1>
			{isPending ? (
				<p className="mt-4 text-dim">Loading...</p>
			) : error ? (
				<p className="mt-4 text-bad">{error.message}</p>
			) : data.recordings.length === 0 ? (
				<p className="mt-4 text-dim">
					No recording has a golden record yet. Open a recording, choose Golden record, correct the transcript and mark
					it complete.
				</p>
			) : (
				<div className="mt-8 overflow-x-auto border border-line bg-panel">
					<table className="w-full min-w-[640px] text-left">
						<thead className="text-[10.5px] text-dim">
							<tr>
								<th rowSpan={2} className="px-4 py-3 font-normal">
									Recording
								</th>
								<th rowSpan={2} className="px-4 py-3 font-normal">
									Kind
								</th>
								<th rowSpan={2} className="px-4 py-3 font-normal">
									Length
								</th>
								<th rowSpan={2} className="px-4 py-3 font-normal">
									Golden
								</th>
								{METHODS.map((m) => (
									<th key={m} colSpan={4} className="px-4 py-3 font-normal">
										{METHOD_WORDS[m]}
									</th>
								))}
							</tr>
							<tr>
								{METHODS.flatMap((m) =>
									['Word error', 'Speaker error', 'Speakers', 'Identity'].map((h) => (
										<th key={`${m}-${h}`} className="px-4 py-3 font-normal">
											{h}
										</th>
									)),
								)}
							</tr>
						</thead>
						<tbody>
							{data.recordings.map((r) => (
								<tr key={r.sha256} className="border-t border-line">
									<td className="px-4 py-3">
										<Link
											to={`/recordings/${r.sha256}`}
											className="text-ink underline decoration-edge underline-offset-4 hover:decoration-ink"
										>
											{r.name ?? r.sha256.slice(0, 8)}
										</Link>
									</td>
									<td className="px-4 py-3">{say(KIND_WORDS, r.kind)}</td>
									<td className="px-4 py-3">{r.duration === null ? '' : fmtDuration(r.duration)}</td>
									<td className="px-4 py-3">{r.complete ? 'complete' : 'draft'}</td>
									{METHODS.map((m) => {
										const s = r.methods[m]
										return s ? (
											<MethodCells
												key={m}
												wer={s.wer}
												cpwer={s.cpwer}
												count={s.countRight ? 'right' : 'wrong'}
												identity={`${s.identityRight} of ${s.identityTotal}`}
											/>
										) : (
											<MethodCells key={m} wer={null} cpwer={null} count="-" identity="-" />
										)
									})}
								</tr>
							))}
						</tbody>
						<tfoot>
							<tr className="border-t border-edge font-semibold">
								<td className="px-4 py-3" colSpan={4}>
									{averageLabel(data.averages)}
								</td>
								{METHODS.map((m) => {
									const a = data.averages[m]
									return a ? (
										<MethodCells
											key={m}
											wer={a.wer}
											cpwer={a.cpwer}
											count={`${a.countRight} of ${a.recordings}`}
											identity={`${a.identityRight} of ${a.identityTotal}`}
										/>
									) : (
										<MethodCells key={m} wer={null} cpwer={null} count="-" identity="-" />
									)
								})}
							</tr>
						</tfoot>
					</table>
				</div>
			)}
		</>
	)
}

function MethodCells({
	wer,
	cpwer,
	count,
	identity,
}: {
	wer: number | null
	cpwer: number | null
	count: string
	identity: string
}) {
	return (
		<>
			<td className="px-4 py-3">{pct(wer)}</td>
			<td className="px-4 py-3">{pct(cpwer)}</td>
			<td className="px-4 py-3 text-sm text-dim">{count}</td>
			<td className="px-4 py-3 text-sm text-dim">{identity}</td>
		</>
	)
}
