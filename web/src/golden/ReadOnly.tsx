import { type GoldenVersion, type GoldenWord, useGoldenEdit } from '../api/golden'
import { usePeople } from '../api/people'
import { colorOf } from '../audio/regions'
import { fmtDuration, plural } from '../lib/fmt'

type Turn = { speaker: string; start: number; words: GoldenWord[] }

function turnsOf(words: GoldenWord[]): Turn[] {
	const turns: Turn[] = []
	for (const w of words) {
		const last = turns.at(-1)
		if (last?.speaker === w.speaker) last.words.push(w)
		else turns.push({ speaker: w.speaker, start: w.start, words: [w] })
	}
	return turns
}

// Who each speaker is: the one thing about an imported record that can be set, so its names can be scored.
function People({ sha256, version }: { sha256: string; version: GoldenVersion }) {
	const { data: people = [] } = usePeople()
	const edit = useGoldenEdit(sha256)
	const counts = new Map<string, number>()
	for (const w of version.doc.words) counts.set(w.speaker, (counts.get(w.speaker) ?? 0) + 1)
	return (
		<section className="flex flex-col gap-3">
			<h2 className="label">Who the speakers are</h2>
			<p className="text-[13px] text-dim">
				Pick the person each speaker is, so a run can be scored on the names it gave. Teach it a voice on the Recordings
				page if the person is not in the list.
			</p>
			<ul aria-label="Speakers" className="flex flex-col gap-2">
				{version.doc.speakers.map((s) => (
					<li key={s.speaker} className="flex flex-wrap items-center gap-3">
						<span className="size-3 rounded-full" style={{ background: colorOf(s.speaker) }} />
						<span className="min-w-28 font-medium">{s.label}</span>
						<span className="min-w-20 text-[12px] text-dim">{plural(counts.get(s.speaker) ?? 0, 'word')}</span>
						<select
							aria-label={`Person for ${s.label}`}
							value={s.entityId ?? ''}
							disabled={edit.isPending}
							className="border border-line bg-bg px-2 py-0.5 text-[13px] disabled:opacity-40"
							onChange={(e) =>
								edit.mutate({
									op: 'setIdentity',
									speaker: s.speaker,
									entityId: e.target.value ? Number(e.target.value) : null,
									name: null,
								})
							}
						>
							<option value="">Not linked</option>
							{people.map((p) => (
								<option key={p.id} value={p.id}>
									{p.label}
								</option>
							))}
						</select>
					</li>
				))}
			</ul>
			{edit.error && <p className="text-[13px] text-bad">{edit.error.message}</p>}
		</section>
	)
}

// A golden record that came with the test data: its words are shown, never edited.
export default function ReadOnly({ sha256, version }: { sha256: string; version: GoldenVersion }) {
	const labels = new Map(version.doc.speakers.map((s) => [s.speaker, s.label]))
	return (
		<>
			<p className="text-dim">This golden record came with the test data, so its words cannot be changed here.</p>
			<People sha256={sha256} version={version} />
			<ol className="flex flex-col gap-4 border border-line bg-panel p-5">
				{turnsOf(version.doc.words).map((turn) => (
					<li key={turn.start} className="border-l-2 pl-4" style={{ borderColor: colorOf(turn.speaker) }}>
						<p className="flex items-baseline gap-3 text-[13px]">
							<span style={{ color: colorOf(turn.speaker) }}>{labels.get(turn.speaker) ?? turn.speaker}</span>
							<span className="font-mono text-[11px] text-dim">{fmtDuration(turn.start)}</span>
						</p>
						<p className="mt-1">{turn.words.map((w) => w.w).join(' ')}</p>
					</li>
				))}
			</ol>
		</>
	)
}
