import type { Run, RunPerson, Suggestion } from '../api/recording'
import { colorOf } from '../audio/regions'
import { RULE_WORDS, STATUS_WORDS, say } from '../lib/words'

const num = (x: number | null) => (x == null ? null : x.toFixed(2))
// A label the API could not find: the entity was merged away or deleted.
const named = (label: string | null | undefined) => label ?? 'someone no longer in the bank'

function decision(p: RunPerson) {
	if (p.rule) return `Decided by ${say(RULE_WORDS, p.rule)}`
	if (p.status === 'unsure' && p.candidate != null) {
		return `Closest voice: ${named(p.candidateLabel)}, but too close to call`
	}
	return 'No match in the bank'
}

function Card({ p, suggestion }: { p: RunPerson; suggestion?: Suggestion }) {
	const sim = num(p.sim)
	const margin = num(p.margin)
	return (
		<li
			className="flex flex-col gap-1.5 border border-line border-t-2 bg-panel p-4 text-[13px]"
			style={{ borderTopColor: colorOf(p.speaker) }}
		>
			<p className="flex items-baseline gap-2">
				<span className="font-display text-[17px] font-semibold" style={{ color: colorOf(p.speaker) }}>
					{p.label}
				</span>
				<span className="label">{say(STATUS_WORDS, p.status)}</span>
			</p>
			{(sim || margin) && (
				<p className="font-mono text-[12px] text-dim">
					{sim && `similarity ${sim}`}
					{sim && margin && ', '}
					{margin && `margin ${margin}`}
				</p>
			)}
			<p>{decision(p)}</p>
			{p.note && <p className="text-dim">{p.note}</p>}
			<p className="text-dim">
				{p.saved ? 'Voice sample saved' : 'No voice sample saved'} ({p.seconds.toFixed(1)} s of speech)
			</p>
			{suggestion && (
				<p>
					Heard the name <span className="font-medium">{suggestion.name}</span>: "{suggestion.evidence}"
				</p>
			)}
			{p.trail.length > 0 && (
				<details className="text-[12px] text-dim">
					<summary className="cursor-pointer">Vote trail</summary>
					<ul className="mt-1 flex flex-col gap-1">
						{p.trail.map((t) => (
							<li key={t.signal} className={t.fired ? 'text-ink' : undefined}>
								{say(RULE_WORDS, t.signal)}: {t.fired ? `voted ${t.weight}` : 'no vote'}
								{t.entityId != null && ` for ${named(t.label)}`}
								{t.evidence && ` (${t.evidence})`}
							</li>
						))}
					</ul>
				</details>
			)}
		</li>
	)
}

export default function PeopleCards({ run }: { run: Run }) {
	if (run.people.length === 0) return <p className="text-[13px] text-dim">Speakers were not identified in this run.</p>
	return (
		<ul className="grid gap-3 sm:grid-cols-2">
			{run.people.map((p) => (
				<Card key={p.speaker} p={p} suggestion={run.suggestions.find((s) => s.speaker === p.speaker)} />
			))}
		</ul>
	)
}
