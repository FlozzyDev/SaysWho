import { GREETINGS, normTok, OPENING_S } from './lex.js'
import { byTime } from './words.js'

// Copies of a phrase starting this close (s) on different speakers are one utterance heard on several tracks.
const ECHO_WINDOW_S = 1.5
// A one-word match is an echo only when its copies start this close (s); two people can say the same word 1.5 s apart.
const ECHO_SINGLE_S = 0.4
// Timeline coverage within this share of the phrase span of the best counts as a tie for ownership.
const OWNER_TIE = 0.2
// Mean p values closer than this count as equal in the owner tie-break.
const MEAN_P_TIE = 1e-9
// An opening greeting with copies further apart than this (s) is people greeting each other, not an echo.
const GREET_ECHO_S = 0.4
// Longest immediate repeat, in words, that rule 2 looks for.
const MAX_REPEAT = 6
// The two copies of a repeat must be this close (s) to count as immediate.
const REPEAT_GAP_S = 1.5
// A gap longer than this (s) inside one copy of a repeat cannot be real speech.
const BROKEN_GAP_S = 3
// A difference in mean p this large between two copies of a repeat marks a decode loop.
const CLIFF_P = 0.5

const meanP = (run) => run.reduce((s, e) => s + e.p, 0) / run.length
const maxGap = (run) => run.slice(1).reduce((g, e, t) => Math.max(g, e.start - run[t].end), 0)

const dropEdit = (e, reason) => ({
	stage: 'arbiter',
	action: 'drop',
	w: e.word.w,
	start: e.word.start,
	speaker: e.speaker,
	reason,
})

function firstAtOrAfter(track, t) {
	let lo = 0
	let hi = track.length
	while (lo < hi) {
		const mid = (lo + hi) >> 1
		if (track[mid].start < t) lo = mid + 1
		else hi = mid
	}
	return lo
}

function coverage(timeline, speaker, start, end) {
	let sum = 0
	for (const seg of timeline) {
		if (seg.speaker === speaker) sum += Math.max(0, Math.min(end, seg.end) - Math.max(start, seg.start))
	}
	return sum
}

const meanPOrder = (a, b) => {
	const d = meanP(b.run) - meanP(a.run)
	return Math.abs(d) > MEAN_P_TIE ? d : 0
}

// The copy to keep: the speaker whose segments cover the span most; near ties go to the longer run,
// then the higher mean p, then the earlier start.
function owner(copies, timeline) {
	const start = Math.min(...copies.map((c) => c.run[0].start))
	const end = Math.max(...copies.map((c) => c.run.at(-1).end))
	const span = Math.max(1e-9, end - start)
	const cov = copies.map((c) => coverage(timeline, c.speaker, start, end))
	const top = Math.max(...cov)
	const contenders = copies.filter((_, k) => cov[k] > top - OWNER_TIE * span)
	return contenders.sort(
		(a, b) => b.run.length - a.run.length || meanPOrder(a, b) || a.run[0].start - b.run[0].start,
	)[0]
}

// A word is compared with each other speaker at most once, so it is never judged twice against the same track.
const canPair = (a, b) =>
	!a.drop && !b.drop && a.n && a.n === b.n && !a.paired.has(b.speaker) && !b.paired.has(a.speaker)
const near = (a, b) => Math.abs(a.start - b.start) <= ECHO_WINDOW_S

function matchRun(own, i, track, j) {
	const run = []
	for (let t = 0; own[i + t] && track[j + t]; t++) {
		const a = own[i + t]
		const b = track[j + t]
		if (!canPair(a, b) || !near(a, b)) break
		run.push(b)
	}
	return run
}

// Marks the first `len` words of every copy as compared with every other copy's speaker.
function pairAll(copies, len) {
	for (const c of copies) {
		for (const d of copies) {
			if (c === d) continue
			const n = Math.min(c.run.length, d.run.length, len)
			for (let t = 0; t < n; t++) c.run[t].paired.add(d.speaker)
		}
	}
}

function findCopy(base, own, track) {
	for (let j = firstAtOrAfter(track, base.start - ECHO_WINDOW_S); j < track.length; j++) {
		if (track[j].start - base.start > ECHO_WINDOW_S) break
		const run = matchRun(own, base.i, track, j)
		if (!run.length) continue
		const gap = Math.abs(run[0].start - base.start)
		if (GREETINGS.has(base.n) && Math.min(base.start, run[0].start) <= OPENING_S && gap > GREET_ECHO_S) {
			pairAll(
				[
					{ speaker: base.speaker, run: own.slice(base.i, base.i + run.length) },
					{ speaker: run[0].speaker, run },
				],
				run.length,
			)
			return null
		}
		if (run.length === 1 && gap > ECHO_SINGLE_S) continue
		return run
	}
	return null
}

function echoes(tracks, timeline, edits) {
	const labels = [...tracks.keys()].filter((s) => s !== 'unassigned')
	if (labels.length < 2) return
	const all = labels.flatMap((s) => tracks.get(s)).sort((a, b) => a.start - b.start)

	for (const base of all) {
		if (base.drop || !base.n) continue
		const own = tracks.get(base.speaker)
		const others = []
		for (const s of labels) {
			if (s === base.speaker) continue
			const run = findCopy(base, own, tracks.get(s))
			if (run) others.push({ speaker: s, run })
		}
		if (!others.length) continue

		const baseLen = Math.max(...others.map((c) => c.run.length))
		const copies = [{ speaker: base.speaker, run: own.slice(base.i, base.i + baseLen) }, ...others]
		const keep = owner(copies, timeline)
		pairAll(copies, keep.run.length)
		for (const c of copies) {
			if (c === keep) continue
			const lost = c.run.slice(0, Math.min(c.run.length, keep.run.length))
			if (lost[0].start < OPENING_S) continue
			for (const e of lost) {
				e.drop = true
				edits.push(dropEdit(e, `echo: kept on ${keep.speaker}`))
			}
		}
	}
}

function decodeLoop(c1, c2) {
	const zero1 = c1.some((e) => e.end <= e.start)
	const zero2 = c2.some((e) => e.end <= e.start)
	const g1 = maxGap(c1)
	const g2 = maxGap(c2)
	const lower = meanP(c1) <= meanP(c2) ? c1 : c2
	if (g1 > BROKEN_GAP_S && g2 <= BROKEN_GAP_S) return [c1, 'decode-loop: impossible internal gap']
	if (g2 > BROKEN_GAP_S && g1 <= BROKEN_GAP_S) return [c2, 'decode-loop: impossible internal gap']
	if (zero1 && !zero2) return [c1, 'decode-loop: zero-duration copy']
	if (zero2 && !zero1) return [c2, 'decode-loop: zero-duration copy']
	if (c2[0].start < c1.at(-1).end || zero1 || zero2 || (g1 > BROKEN_GAP_S && g2 > BROKEN_GAP_S))
		return [lower, 'decode-loop: time-overlapping copies']
	if (Math.abs(meanP(c1) - meanP(c2)) >= CLIFF_P) return [lower, 'decode-loop: confidence cliff']
	return null
}

function repeats(track, edits) {
	let i = 0
	while (i < track.length) {
		if (track[i].drop || !track[i].n) {
			i++
			continue
		}
		let k = Math.min(MAX_REPEAT, (track.length - i) >> 1)
		for (; k >= 1; k--) {
			const same = track
				.slice(i, i + k)
				.every((x, t) => !x.drop && x.n && !track[i + k + t].drop && x.n === track[i + k + t].n)
			if (same && track[i + k].start - track[i + k - 1].end <= REPEAT_GAP_S) break
		}
		if (k < 1) {
			i++
			continue
		}
		const c1 = track.slice(i, i + k)
		const c2 = track.slice(i + k, i + 2 * k)
		i += 2 * k
		if (GREETINGS.has(c1[0].n) && c1[0].start <= OPENING_S) continue
		const hit = decodeLoop(c1, c2)
		if (!hit || hit[0][0].start < OPENING_S) continue
		for (const e of hit[0]) {
			e.drop = true
			edits.push(dropEdit(e, hit[1]))
		}
	}
}

function markOverlaps(entries, overlaps) {
	const inRegion = (e) => overlaps.some((r) => Math.max(e.start, r.start) < Math.min(e.end, r.end))
	const kept = entries.filter((e) => !e.drop)
	for (let i = 0; i < kept.length; i++) {
		const a = kept[i]
		if (!inRegion(a)) continue
		for (let k = i + 1; k < kept.length && kept[k].start < a.end; k++) {
			const b = kept[k]
			if (b.speaker !== a.speaker && b.start < b.end && a.n !== b.n) {
				a.overlap = true
				b.overlap = true
			}
		}
	}
}

export function arbitrate(words, timeline, { overlaps = [] } = {}) {
	const entries = byTime(words).map((word) => ({
		word,
		speaker: word.speaker,
		n: normTok(word.w),
		start: +word.start,
		end: +word.end,
		p: typeof word.p === 'number' ? word.p : 1,
		drop: false,
		overlap: false,
		paired: new Set(),
	}))
	const tracks = new Map()
	for (const e of entries) {
		if (!tracks.has(e.speaker)) tracks.set(e.speaker, [])
		e.i = tracks.get(e.speaker).push(e) - 1
	}

	const edits = []
	echoes(tracks, timeline ?? [], edits)
	for (const track of tracks.values()) repeats(track, edits)
	markOverlaps(entries, overlaps)

	return {
		words: entries.filter((e) => !e.drop).map((e) => (e.overlap ? { ...e.word, overlap: true } : e.word)),
		edits,
	}
}
