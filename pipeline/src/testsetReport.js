// Lines of the test-set report: the table, the WER of long recordings per window, identity per run speaker.

// Length of the stretches a long recording's word error is printed by.
export const WINDOW_S = 600
const OWN_CLIPS_NOTE = '* enrolment clips cut from speech inside the recording; identity left out of the totals'

// Word error per WINDOW_S of a long recording: errors (wrong, missed, extra) over golden words, each cell placed by
// its golden word's start, an extra word by its own.
export function windowErrors(diff) {
	const out = []
	for (const cell of diff) {
		const i = Math.floor((cell.golden ?? cell.run).start / WINDOW_S)
		for (let j = out.length; j <= i; j++) out.push({ errors: 0, words: 0 })
		if (cell.golden) out[i].words++
		if (cell.type !== 'same') out[i].errors++
	}
	return out
}

const pct = (x) => (x == null ? '-' : `${(x * 100).toFixed(1)}%`)
const ratio = ({ missed, total }) => (total ? missed / total : null)
const mean = (xs) => {
	const kept = xs.filter((x) => x != null)
	return kept.length ? kept.reduce((a, b) => a + b, 0) / kept.length : null
}
const sum = (rows, f) => rows.reduce((a, r) => a + f(r), 0)

// Wall time, and for a long recording also as a multiple of its length.
const timeCell = (seconds, pace) =>
	seconds == null ? '-' : `${seconds.toFixed(1)}${pace == null ? '' : ` = ${pace.toFixed(2)}x`}`
const paceOf = (r) => (r.set === 'long' ? r.seconds / r.length : null)

// A row: {set, recording, method, kind, expectedKind, speakers, expectedSpeakers, wer, cpwer, identity, ownClips,
// head, rest, seconds, length, error}.
function cells(r) {
	if (r.error) return [r.recording, r.method, `error: ${r.error}`]
	return [
		r.recording,
		r.method,
		`${r.kind}/${r.expectedKind}`,
		`${r.speakers}/${r.expectedSpeakers}`,
		pct(r.wer),
		pct(r.cpwer),
		`${r.identity.right}/${r.identity.wrong}/${r.identity.missed}${r.ownClips ? '*' : ''}`,
		pct(ratio(r.head)),
		pct(ratio(r.rest)),
		timeCell(r.seconds, paceOf(r)),
	]
}

function averageCells(name, method, rows) {
	const ok = rows.filter((r) => !r.error)
	const named = ok.filter((r) => !r.ownClips)
	const totals = (key) => ({ missed: sum(ok, (r) => r[key].missed), total: sum(ok, (r) => r[key].total) })
	return [
		`${name} (${ok.length}${ok.length === rows.length ? '' : ` of ${rows.length}`})`,
		method,
		`${ok.filter((r) => r.kind === r.expectedKind).length}/${ok.length} right`,
		`${ok.filter((r) => r.speakers === r.expectedSpeakers).length}/${ok.length} right`,
		pct(mean(ok.map((r) => r.wer))),
		pct(mean(ok.map((r) => r.cpwer))),
		['right', 'wrong', 'missed'].map((k) => sum(named, (r) => r.identity[k])).join('/'),
		pct(ratio(totals('head'))),
		pct(ratio(totals('rest'))),
		timeCell(mean(ok.map((r) => r.seconds)), ok.every((r) => r.set === 'long') ? mean(ok.map(paceOf)) : null),
	]
}

const HEADER = [
	'recording',
	'method',
	'kind',
	'speakers',
	'WER',
	'cpWER',
	'id r/w/m',
	'head lost',
	'rest lost',
	'seconds',
]

const layout = (table) => {
	const width = HEADER.map((_, i) => Math.max(...table.map((cells) => String(cells[i] ?? '').length)))
	return table.map((cells) =>
		cells
			.map((c, i) => (i === cells.length - 1 ? c : String(c).padEnd(width[i])))
			.join('  ')
			.trimEnd(),
	)
}

// Rows in run order, then averages per set and method, per method over every set. Kind and speakers read
// found/expected; identity right/wrong/missed; head and rest lost are the share of golden words deleted in the
// first words of a turn and after them; seconds is wall time of the run (average in the summary lines), with its
// multiple of the recording's length for the long set.
export function formatTable(rows) {
	const sets = [...new Set(rows.map((r) => r.set))]
	const averages = []
	for (const method of new Set(rows.map((r) => r.method))) {
		for (const set of sets) {
			const some = rows.filter((r) => r.set === set && r.method === method)
			if (some.length) averages.push(averageCells(set, method, some))
		}
		const all = rows.filter((r) => r.method === method)
		if (sets.length > 1 && all.length) averages.push(averageCells('all', method, all))
	}
	const lines = layout([HEADER, ...rows.map(cells), ...averages])
	const rule = '-'.repeat(Math.max(...lines.map((l) => l.length)))
	const note = rows.some((r) => r.ownClips && !r.error) ? [OWN_CLIPS_NOTE] : []
	return [lines[0], rule, ...lines.slice(1, rows.length + 1), rule, ...lines.slice(rows.length + 1), ...note]
}

const round2 = (x) => (x == null ? '-' : x.toFixed(2))

// One line per run speaker: which truth speaker it holds, who the bank said it is and how sure.
export function identityLines(row) {
	const truthOf = new Map(row.mapping.pairs.map((p) => [p.run, p.golden]))
	return row.people.map((p) => {
		const g = truthOf.get(p.speaker)
		const w = g && row.who[g]
		const truth = w ? `${g} (${w.source}, ${w.enrolled ? 'enrolled' : w.withheld ? 'withheld' : 'not enrolled'})` : '-'
		return `  ${p.speaker} = ${truth}: ${p.label} ${p.status}, sim ${round2(p.sim)}, margin ${round2(p.margin)}, ${p.rule ?? 'no rule'}`
	})
}

const windowLine = (r) => {
	const m = WINDOW_S / 60
	const parts = r.windows.map((b, i) => `${i * m}-${(i + 1) * m} ${pct(b.words ? b.errors / b.words : null)}`)
	return `${r.recording} ${r.method}: ${parts.join(', ')}`
}

export function reportLines(rows, notes) {
	const lines = [...formatTable(rows), '']
	for (const r of rows) {
		if (r.error) continue
		if (r.problems.length) lines.push(`${r.recording} ${r.method}: ${r.problems.join('; ')}`)
	}
	const long = rows.filter((r) => r.windows)
	if (long.length) lines.push('', `WER per ${WINDOW_S / 60} minutes:`, ...long.map(windowLine))
	lines.push('', 'Identity per run speaker:')
	for (const r of rows) {
		if (r.error) continue
		lines.push(`${r.recording} ${r.method}${r.ownClips ? ' *' : ''}`, ...identityLines(r))
	}
	return [...notes, '', ...lines]
}
