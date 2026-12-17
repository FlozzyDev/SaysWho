import type { FileReport as Report } from '../api/recording'
import type { Kind } from '../api/recordings'
import { fmtDuration, plural } from '../lib/fmt'
import { KIND_WORDS, say } from '../lib/words'

interface Props {
	report: Report
	kind: Kind | null
	// Milliseconds per stage.
	timings?: Record<string, number>
}

export default function FileReport({ report, kind, timings }: Props) {
	const facts = [
		`${report.container} (${report.codec})`,
		plural(report.channels, 'channel'),
		`${report.sample_rate} Hz`,
		fmtDuration(report.duration),
	]
	const stages = Object.entries(timings ?? {})
	return (
		<div className="flex flex-col gap-1.5 font-mono text-[12px] text-dim">
			<p className="flex flex-wrap gap-x-4">
				{facts.map((f) => (
					<span key={f}>{f}</span>
				))}
				<span className="text-ink">{say(KIND_WORDS, kind)}</span>
				<span>{report.reason}</span>
			</p>
			{report.narrowband && (
				<p className="text-warn">Phone-quality audio (narrowband): expect more missed or wrong words.</p>
			)}
			{stages.length > 0 && (
				<p className="flex flex-wrap gap-x-4 text-[11px] text-dim">
					{stages.map(([stage, ms]) => (
						<span key={stage}>
							{stage} {(ms / 1000).toFixed(1)} s
						</span>
					))}
				</p>
			)}
		</div>
	)
}
