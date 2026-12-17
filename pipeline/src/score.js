import { samePerson } from './analysis/tasks.js'
import { byTime } from './words.js'

export const IGNORE_PAD = 0.2 // seconds added to each side of an ignored stretch; run words whose midpoint falls inside are dropped

// Runs of consecutive ignored golden words as padded [start, end] spans. The padding never reaches past the
// counted golden word before or after, so a real neighbour is never swallowed.
export function ignoredStretches(goldenWords) {
	const words = byTime(goldenWords)
	const out = []
	for (let i = 0; i < words.length; i++) {
		if (!words[i].ignore) continue
		let k = i
		let end = words[i].end
		while (words[k + 1]?.ignore) end = Math.max(end, words[++k].end)
		const before = words[i - 1]
		const after = words[k + 1]
		out.push({
			start: Math.max(words[i].start - IGNORE_PAD, before ? before.end : Number.NEGATIVE_INFINITY),
			end: Math.min(end + IGNORE_PAD, after ? after.start : Number.POSITIVE_INFINITY),
		})
		i = k
	}
	return out
}

export function dropIgnored(runWords, goldenWords) {
	const stretches = ignoredStretches(goldenWords)
	const inside = (x) => {
		const m = (x.start + x.end) / 2
		return stretches.some((s) => m >= s.start && m <= s.end)
	}
	return {
		golden: byTime(goldenWords).filter((x) => !x.ignore),
		run: byTime(runWords).filter((x) => !inside(x)),
	}
}

// A speaker counts when at least one of their words is left once ignored audio is taken out.
export const speakersIn = (words) => [...new Set(words.map((x) => x.speaker).filter((s) => s !== 'unassigned'))].sort()

export function speakerCount(golden, run) {
	const g = speakersIn(golden).length
	const r = speakersIn(run).length
	return { golden: g, run: r, right: g === r }
}

// Run speaker to golden speaker, one to one, taking the pair with the most words aligned as the same first.
export function mapSpeakers(golden, run, alignment) {
	const shared = new Map()
	for (const c of alignment) {
		if (c.type !== 'same') continue
		const r = run[c.hyp].speaker
		const g = golden[c.ref].speaker
		if (r === 'unassigned' || g === 'unassigned') continue
		const key = `${r} ${g}`
		shared.set(key, (shared.get(key) ?? 0) + 1)
	}
	const candidates = [...shared].map(([key, words]) => {
		const [r, g] = key.split(' ')
		return { run: r, golden: g, words }
	})
	candidates.sort((a, b) => b.words - a.words || a.run.localeCompare(b.run) || a.golden.localeCompare(b.golden))
	const pairs = []
	const usedRun = new Set()
	const usedGolden = new Set()
	for (const c of candidates) {
		if (usedRun.has(c.run) || usedGolden.has(c.golden)) continue
		pairs.push(c)
		usedRun.add(c.run)
		usedGolden.add(c.golden)
	}
	return {
		pairs,
		unmatchedRun: speakersIn(run).filter((s) => !usedRun.has(s)),
		unmatchedGolden: speakersIn(golden).filter((s) => !usedGolden.has(s)),
	}
}

// people: [{speaker, entityId, name}], name null when the entity has none.
export function scoreIdentity(goldenSpeakers, counted, mapping, people) {
	const runFor = new Map(mapping.pairs.map((p) => [p.golden, p.run]))
	const personOf = new Map(people.map((p) => [p.speaker, p]))
	const speakers = goldenSpeakers
		.filter((s) => s.entityId != null && counted.includes(s.speaker))
		.map((s) => {
			const run = runFor.get(s.speaker) ?? null
			const person = run ? personOf.get(run) : undefined
			const got = person?.entityId ?? null
			const result = got === s.entityId ? 'right' : got != null && person.name != null ? 'wrong' : 'missed'
			return { speaker: s.speaker, entityId: s.entityId, run, got, result }
		})
	const count = (result) => speakers.filter((s) => s.result === result).length
	return { right: count('right'), wrong: count('wrong'), missed: count('missed'), total: speakers.length, speakers }
}

// The model's names against the golden names, for golden speakers who have one and a run speaker mapped to
// them. A result that could not be read (null) names nobody.
export function scoreNames(speakersResult, golden, mapping) {
	const runFor = new Map(mapping.pairs.map((p) => [p.golden, p.run]))
	const said = new Map((speakersResult?.speakers ?? []).map((s) => [s.speaker, s.name]))
	const speakers = golden.speakers
		.filter((s) => s.name && runFor.has(s.speaker))
		.map((s) => {
			const run = runFor.get(s.speaker)
			const name = said.get(run) ?? null
			const result = name == null ? 'silent' : samePerson(name, s.name) ? 'right' : 'wrong'
			return { speaker: s.speaker, expected: s.name, run, name, result }
		})
	const count = (result) => speakers.filter((s) => s.result === result).length
	return { right: count('right'), wrong: count('wrong'), silent: count('silent'), speakers }
}

export const newestSpeakersAnalysis = (analyses) => analyses.findLast((a) => a.task === 'speakers')

const side = ({ w, start, speaker }) => ({ w, start, speaker })

export function diff(golden, run, alignment, mapping) {
	const goldenFor = new Map(mapping.pairs.map((p) => [p.run, p.golden]))
	return alignment.map(({ type, ref, hyp }) => {
		const g = ref == null ? undefined : golden[ref]
		const r = hyp == null ? undefined : run[hyp]
		const cell = { type, ...(g && { golden: side(g) }), ...(r && { run: side(r) }) }
		if (!g || !r) return cell
		const mapped = r.speaker === 'unassigned' ? 'unassigned' : goldenFor.get(r.speaker)
		return mapped === g.speaker ? cell : { ...cell, speakerWrong: true }
	})
}

const forEngine = (words) => words.map(({ w, speaker }) => ({ w, speaker }))

// analysis: the run's newest speakers analysis, if it has one; its names are scored as `names`.
export async function scoreRun(run, golden, { engine, people, analysis }) {
	const kept = dropIgnored(run.words, golden.words)
	const [w, cp] = await Promise.all([
		engine.wer(forEngine(kept.golden), forEngine(kept.run)),
		engine.cpwer(forEngine(kept.golden), forEngine(kept.run)),
	])
	const mapping = mapSpeakers(kept.golden, kept.run, w.alignment)
	const scored = w.reference_length > 0
	return {
		words: {
			wer: scored ? w.wer : null,
			hits: w.hits,
			substitutions: w.substitutions,
			deletions: w.deletions,
			insertions: w.insertions,
			words: w.reference_length,
		},
		speakers: { ...cp, cpwer: scored ? cp.cpwer : null },
		count: speakerCount(kept.golden, kept.run),
		mapping,
		identity: scoreIdentity(golden.speakers, speakersIn(kept.golden), mapping, people),
		diff: diff(kept.golden, kept.run, w.alignment, mapping),
		...(analysis && { names: { analysisId: analysis.id, ...scoreNames(analysis.result, golden, mapping) } }),
	}
}
