import { SAME_RECORDING_SIM } from './components/identify.js'
import { cosine } from './enroll.js'
import { normTok } from './lex.js'
import { mid } from './words.js'

// A moved word and a word of the speaker it joins, alike and starting this close (s), are one word both tracks heard.
const DUPLICATE_S = 0.4

const round2 = (x) => Math.round(x * 100) / 100

// Which speakers are an earlier speaker found again: each later speaker whose voice is SAME_RECORDING_SIM alike or
// more to an earlier kept one joins the most alike. voices: [{speaker, vector}] in order of first appearance.
export function sameVoices(voices) {
	const kept = []
	const merges = []
	for (const v of voices) {
		const best = kept
			.map((k) => ({ into: k.speaker, sim: cosine(v.vector, k.vector) }))
			.filter((m) => m.sim >= SAME_RECORDING_SIM)
			.sort((a, b) => b.sim - a.sim)[0]
		if (best) merges.push({ from: v.speaker, into: best.into, sim: round2(best.sim) })
		else kept.push(v)
	}
	return merges
}

// Folds each merged speaker into the one it joins and renumbers the rest in order, so speakers stay speaker_1 to
// speaker_n by first appearance. The merged speaker's own track is dropped; its words are relabelled, one edit each,
// or dropped when the speaker it joins already has them. Overlap marks the merge made false are cleared.
// voices ([{speaker, vector, seconds}]) come back under the new names, the merged speakers' left out.
export function mergeSpeakers(found, words, merges, voices = []) {
	if (!merges.length) return { found, words, edits: [], voices }
	const intoOf = new Map(merges.map((m) => [m.from, m]))
	const kept = found.speakers.filter((s) => !intoOf.has(s.id))
	const name = new Map(kept.map((s, i) => [s.id, `speaker_${i + 1}`]))
	for (const m of merges) name.set(m.from, name.get(m.into))
	const rename = (id) => name.get(id) ?? id

	const speakers = kept.map((s) => {
		const joined = found.speakers.filter((t) => t.id === s.id || intoOf.get(t.id)?.into === s.id)
		return {
			...s,
			id: rename(s.id),
			seconds: round2(joined.reduce((a, t) => a + t.seconds, 0)),
			share: round2(joined.reduce((a, t) => a + t.share, 0)),
		}
	})
	const overlaps = found.overlaps
		.map((o) => ({ ...o, speakers: [...new Set(o.speakers.map(rename))].sort() }))
		.filter((o) => o.speakers.length > 1)
	const tracks = Object.fromEntries(kept.map((s) => [rename(s.id), found.tracks[s.id]]))
	const touched = new Set(merges.flatMap((m) => [m.from, m.into]))
	const overlapped = (w) => overlaps.some((o) => o.speakers.includes(w.speaker) && mid(w) >= o.start && mid(w) <= o.end)
	const renamed = words.map((w) => {
		const out = { ...w, speaker: rename(w.speaker) }
		if (touched.has(w.speaker) && out.overlap && !overlapped(out)) delete out.overlap
		return out
	})
	const edits = []
	const relabelled = []
	for (const [i, w] of renamed.entries()) {
		const m = intoOf.get(words[i].speaker)
		if (!m) {
			relabelled.push(w)
			continue
		}
		const copy = renamed.some(
			(x, j) =>
				!intoOf.has(words[j].speaker) &&
				x.speaker === w.speaker &&
				normTok(w.w) !== '' &&
				normTok(x.w) === normTok(w.w) &&
				Math.abs(x.start - w.start) <= DUPLICATE_S,
		)
		const why = `${m.from} has the voice of ${m.into} (sim ${m.sim.toFixed(2)})`
		edits.push({
			stage: 'merge',
			action: copy ? 'drop' : 'relabel',
			w: w.w,
			start: w.start,
			speaker: w.speaker,
			reason: copy ? `${why}, and ${m.into} has this word` : why,
		})
		if (!copy) relabelled.push(w)
	}
	return {
		found: {
			...found,
			speakers,
			timeline: found.timeline.map((seg) => ({ ...seg, speaker: rename(seg.speaker) })),
			overlaps,
			tracks,
		},
		words: relabelled,
		edits,
		voices: voices.filter((v) => !intoOf.has(v.speaker)).map((v) => ({ ...v, speaker: rename(v.speaker) })),
	}
}
