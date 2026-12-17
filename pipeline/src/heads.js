import { normTok } from './lex.js'
import { dropIgnored, scoreRun } from './score.js'
import { markHeads } from './testset.js'

// A pass word with the same text whose start lies within this many seconds of a golden word's span is that word
// heard. Generous, because the phone truth spreads each utterance's words evenly over it.
export const NEAR_S = 1.0
// An edit names a pass word when their starts are this close (s); both come from the same Whisper times.
const SAME_START_S = 0.01

export const CAUSES = ['nowhere', 'not on its track', 'other speaker', 'dropped', 'kept', 'unexplained']

const near = (g) => (x) => normTok(x.w) === normTok(g.w) && x.start >= g.start - NEAR_S && x.start <= g.end + NEAR_S
const named = (x) => (e) => normTok(e.w) === normTok(x.w) && Math.abs(e.start - x.start) < SAME_START_S

// Where one lost golden word went. g: {w, start, end}; owner: the run speaker its golden speaker maps to, or null;
// mix: the mix pass; tracks: speaker -> that track's pass (empty for mixAssign); run: the run's words; edits: its edits.
export function whereLost(g, { owner, mix, tracks, run, edits }) {
	const isG = near(g)
	const onMix = mix.filter(isG)
	const onOwn = owner ? (tracks[owner] ?? []).filter(isG) : []
	const onOther = Object.entries(tracks).filter(([s, words]) => s !== owner && words.some(isG))
	const fusion = Object.keys(tracks).length > 0
	if (!onMix.length && !onOwn.length && !onOther.length) return { cause: 'nowhere' }

	const kept = run.filter(isG)
	if (kept.some((x) => x.speaker === owner)) return { cause: 'kept' }
	if (kept.length) {
		const relabel = edits.find((e) => e.action === 'relabel' && kept.some(named(e)))
		return { cause: 'other speaker', detail: `${relabel?.stage ?? 'assign'} gave it to ${kept[0].speaker}` }
	}
	const dropOf = (words) => edits.find((e) => e.action === 'drop' && words.some(named(e)))
	if (fusion && !onOwn.length) {
		const why = dropOf(onMix)
		const where = onOther.length ? `on ${onOther.map(([s]) => s).join(', ')}` : 'on no track'
		return { cause: 'not on its track', detail: why ? `${where}; ${why.stage}: ${why.reason}` : where }
	}
	const drop = dropOf(onOwn) ?? dropOf(onMix)
	if (drop) return { cause: 'dropped', detail: `${drop.stage}: ${drop.reason}` }
	return { cause: 'unexplained' }
}

// Golden words of another speaker overlapping in time make a word crosstalk.
const inOverlap = (g, golden) => golden.some((o) => o.speaker !== g.speaker && o.start < g.end && g.start < o.end)

// Every golden word deleted at a turn head, with where it went. score is scoreRun's; golden the counted golden words.
export function lostHeads(score, golden, passes, run) {
	const full = new Map(golden.map((g) => [`${g.start} ${g.speaker}`, g]))
	const ownerOf = new Map(score.mapping.pairs.map((p) => [p.golden, p.run]))
	return markHeads(score.diff)
		.filter(({ cell, head }) => head && cell.type === 'missed')
		.map(({ cell }) => {
			const g = full.get(`${cell.golden.start} ${cell.golden.speaker}`)
			const owner = ownerOf.get(g.speaker) ?? null
			return {
				w: g.w,
				start: g.start,
				overlap: inOverlap(g, golden),
				...whereLost(g, { owner, ...passes, run: run.words, edits: run.edits ?? [] }),
			}
		})
}

// Extra run words that another golden speaker said near that time: a track that heard its neighbour.
export function gainedFromOthers(score, golden) {
	const goldenOf = new Map(score.mapping.pairs.map((p) => [p.run, p.golden]))
	return score.diff.filter(
		({ type, run }) =>
			type === 'extra' &&
			run.speaker !== 'unassigned' &&
			golden.some((g) => g.speaker !== goldenOf.get(run.speaker) && near(g)(run)),
	).length
}

// rows: [{set, method, lost: [...lostHeads], gained}]. One line per set and method: words lost, then each cause,
// how many of the lost were spoken over someone else, and words gained from another speaker. After it, the details of
// each cause, most frequent first.
export function formatHeads(rows) {
	const groups = new Map()
	for (const r of rows) {
		const key = `${r.set} ${r.method}`
		const g = groups.get(key) ?? { lost: [], gained: 0 }
		groups.set(key, { lost: [...g.lost, ...r.lost], gained: g.gained + r.gained })
	}
	const header = ['set', 'method', 'lost', ...CAUSES, 'in overlap', 'gained']
	const table = [header]
	for (const [key, { lost, gained }] of groups) {
		const count = (f) => String(lost.filter(f).length)
		table.push([
			...key.split(' '),
			String(lost.length),
			...CAUSES.map((c) => count((x) => x.cause === c)),
			count((x) => x.overlap),
			String(gained),
		])
	}
	const width = header.map((_, i) => Math.max(...table.map((cells) => cells[i].length)))
	const lines = table.map((cells) =>
		cells
			.map((c, i) => c.padEnd(width[i]))
			.join('  ')
			.trimEnd(),
	)
	lines.splice(1, 0, '-'.repeat(Math.max(...lines.map((l) => l.length))))
	lines.push('')
	for (const [key, { lost }] of groups) {
		const details = new Map()
		for (const x of lost) {
			if (!x.detail) continue
			const d = `${x.cause}: ${x.detail}`
			details.set(d, (details.get(d) ?? 0) + 1)
		}
		for (const [d, n] of [...details].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])))
			lines.push(`${key}  ${n}  ${d}`)
	}
	return lines
}

// The latest run of each recording and method in the store, with its golden. Each pass is transcribed again once
// (Whisper decodes the same file the same way), since a run keeps only its final words.
export async function headsMain({ store, goldens, engine, log = console.log }) {
	const transcribed = new Map()
	const pass = async (path) => {
		if (!transcribed.has(path)) transcribed.set(path, (await engine.transcribe(path)).words)
		return transcribed.get(path)
	}
	const rows = []
	for (const recording of store.recordings()) {
		const golden = goldens.latest(recording.sha256)
		if (!golden) continue
		const set = recording.name.split('/')[0]
		const latest = new Map()
		for (const r of store.runs(recording.sha256)) if (!latest.has(r.method)) latest.set(r.method, r)
		for (const [method, { result }] of latest) {
			const score = await scoreRun(result, golden.doc, { engine, people: [] })
			const counted = dropIgnored(result.words, golden.doc.words).golden
			const mix = await pass(result.report.files.mix)
			const tracks = {}
			if (method === 'fusion') for (const [s, path] of Object.entries(result.tracks)) tracks[s] = await pass(path)
			const lost = lostHeads(score, counted, { mix, tracks }, result)
			log(`${recording.name} ${method}: ${lost.length} head words lost`)
			rows.push({ set, method, lost, gained: gainedFromOthers(score, counted) })
		}
	}
	return formatHeads(rows)
}
