import type { Run } from '../api/recording'
import { plural } from '../lib/fmt'

// Speech the transcript does not give to a kept speaker.
export default function Leftovers({ run }: { run: Run }) {
	const dropped = run.dropped ?? []
	if (dropped.length === 0 && run.unassigned === 0) return null
	return (
		<div className="flex flex-col gap-1 text-[13px] text-dim">
			{dropped.length > 0 && (
				<p>Voices the engine left out: {dropped.map((d) => `${d.seconds.toFixed(1)} s`).join(', ')}</p>
			)}
			{run.unassigned > 0 && (
				<p>
					{plural(run.unassigned, 'word')} {run.unassigned === 1 ? 'is' : 'are'} not assigned to a speaker.
				</p>
			)}
		</div>
	)
}
