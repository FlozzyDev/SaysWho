import { byTime, mid } from './words.js'

// A word is crosstalk when at least this fraction of it lies in an overlap region.
const OVERLAP_FRAC = 0.5
// A word with no kept segment within this many seconds belongs to nobody we kept.
export const UNASSIGNED_GAP_S = 2.0
// A word is a dropped speaker's when more than this fraction of it lies in that speaker's segments.
const DROPPED_FRAC = 0.5
// A run shorter than this (s) and with fewer than MIN_TURN_WORDS words, flanked by one other speaker, dissolves.
const MIN_TURN = 0.3
const MIN_TURN_WORDS = 2
// Words either side that vote when smoothing.
const W_CTX = 3
// A word covered at least this much by its speaker is an anchor and is not smoothed.
const COV_ANCHOR = 0.6
// Runner-up over winner coverage at or above which a word straddles a boundary.
const STRADDLE_RATIO = 0.66
// Floor on word duration, to avoid dividing by zero.
const EPS = 0.01
// Smoothing and dissolving run this many times.
const SMOOTH_PASSES = 2
// A word longer than STRETCHED_S had its start pulled back over a pause by Whisper, and only its last TAIL_S seconds
// decide its speaker. Whisper's word ends are good (the first word of a turn ends a median 0.04 s from the track
// pass), but its starts run up to 1.6 s early; on the fixtures no mix word over 1 s was really that long. TAIL_S sits
// under the median length of the first word of a turn on the track pass, 0.64 s, so the tail stays inside the word.
export const STRETCHED_S = 1.0
export const TAIL_S = 0.5
// Whisper's word times run this early (s) against Sortformer's edges, so a word is moved this much later wherever it is
// compared with the timeline; the words that come out keep their own times. Measured on the fixtures: about 0.38 s at
// segment starts and 0.41 s at segment ends, steady across them, while Sortformer is about 0.04 s (starts) and 0.11 s
// (ends) late against the audio. Any value from 0.2 to 0.45 gave the same result.
export const WORD_LAG_S = 0.35

const UNASSIGNED = 'unassigned'

const ov = (a, b) => Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start))
const isVoice = (label) => Boolean(label) && label !== UNASSIGNED
const duration = (w) => Math.max(w.end - w.start, EPS)
function heard(w) {
	const start = w.end - w.start > STRETCHED_S ? w.end - TAIL_S : w.start
	return { start: start + WORD_LAG_S, end: w.end + WORD_LAG_S }
}

function gapDist(w, s) {
	if (ov(w, s) > 0) return 0
	return s.end < w.start ? w.start - s.end : s.start - w.end
}

// A word shorter than EPS (Whisper emits start == end) counts as fully inside any segment holding its midpoint.
function share(w, s) {
	if (w.end - w.start >= EPS) return ov(w, s)
	const t = mid(w)
	return s.start <= t && t <= s.end ? EPS : 0
}

function coverage(w, segments, labelOf) {
	const per = new Map()
	for (const s of segments) {
		const x = share(w, s)
		if (x > 0) per.set(labelOf(s), (per.get(labelOf(s)) || 0) + x)
	}
	return [...per.entries()].map(([label, val]) => ({ label, val })).sort((a, b) => b.val - a.val)
}

const droppedSegments = (dropped) => dropped.flatMap((d, i) => d.segments.map((s) => ({ ...s, speaker: i })))

function nearestFill(w, timeline, prev, next) {
	let best = null
	let bestD = Number.POSITIVE_INFINITY
	for (const s of timeline) {
		const d = gapDist(w, s)
		if (d < bestD) {
			bestD = d
			best = s
		}
	}
	if (!best || bestD > UNASSIGNED_GAP_S) return UNASSIGNED
	if (prev && prev === next && prev !== best.speaker) return prev
	return best.speaker
}

function prevVoice(labels, i) {
	for (let j = i - 1; j >= 0; j--) if (isVoice(labels[j])) return labels[j]
	return null
}

// The nearest voiced word in direction `step`, or null when it is more than UNASSIGNED_GAP_S away.
function nearbyVoice(words, labels, i, step) {
	for (let j = i + step; j >= 0 && j < words.length; j += step) {
		if (!isVoice(labels[j])) continue
		const gap = step < 0 ? words[i].start - words[j].end : words[j].start - words[i].end
		return gap <= UNASSIGNED_GAP_S ? labels[j] : null
	}
	return null
}

// Gap words and ties are resolved after every intersecting word has a label, so continuity can see both sides.
function firstPass(words, timeline, overlaps, dropSegs) {
	const info = words.map((w) => {
		const dur = duration(w)
		const overlap = overlaps.reduce((sum, o) => sum + share(w, o), 0) / dur >= OVERLAP_FRAC
		const ranked = coverage(w, timeline, (s) => s.speaker)
		const keptBest = ranked[0]?.val || 0
		const droppedBest = coverage(w, dropSegs, (s) => s.speaker)[0]?.val || 0
		if (droppedBest / dur > DROPPED_FRAC && droppedBest > keptBest) {
			return { label: UNASSIGNED, cov: 0, overlap, ambiguous: false, resolve: null }
		}
		if (ranked.length === 0) return { label: null, cov: 0, overlap, ambiguous: false, resolve: 'gap' }
		const ambiguous = ranked.length >= 2 && ranked[1].val / ranked[0].val >= STRADDLE_RATIO
		const tie = ambiguous && ranked[1].val === ranked[0].val
		return { label: ranked[0].label, cov: ranked[0].val / dur, overlap, ambiguous, resolve: tie ? 'tie' : null }
	})
	const labels = info.map((x) => x.label)
	for (let i = 0; i < words.length; i++) {
		if (info[i].resolve === 'gap') {
			labels[i] = nearestFill(words[i], timeline, nearbyVoice(words, labels, i, -1), nearbyVoice(words, labels, i, 1))
		} else if (info[i].resolve === 'tie') {
			labels[i] = prevVoice(labels, i) || labels[i]
		}
		info[i].label = labels[i]
	}
	return info
}

function smoothVote(words, info, eligible, relabel) {
	for (let i = 0; i < words.length; i++) {
		if (!eligible(i) || info[i].cov >= COV_ANCHOR) continue
		const tally = new Map()
		for (let j = Math.max(0, i - W_CTX); j <= Math.min(words.length - 1, i + W_CTX); j++) {
			if (j === i || !isVoice(info[j].label)) continue
			const weight = info[j].cov / (1 + Math.abs(mid(words[j]) - mid(words[i])))
			tally.set(info[j].label, (tally.get(info[j].label) || 0) + weight)
		}
		let vote = null
		let voteW = 0
		for (const [label, val] of tally) {
			if (val > voteW) {
				voteW = val
				vote = label
			}
		}
		if (vote && vote !== info[i].label) relabel(i, vote, 'smoothed')
	}
}

function dissolveShortTurns(words, info, eligible, relabel) {
	const runs = []
	for (let i = 0; i < words.length; i++) {
		const cur = runs.at(-1)
		if (cur && cur.label === info[i].label) cur.end = i
		else runs.push({ label: info[i].label, start: i, end: i })
	}
	for (let r = 1; r < runs.length - 1; r++) {
		const run = runs[r]
		const before = runs[r - 1]
		const after = runs[r + 1]
		if (!isVoice(run.label) || !isVoice(before.label)) continue
		if (before.label !== after.label || before.label === run.label) continue
		if (words[run.end].end - words[run.start].start >= MIN_TURN || run.end - run.start + 1 >= MIN_TURN_WORDS) continue
		const span = Array.from({ length: run.end - run.start + 1 }, (_, k) => run.start + k)
		if (!span.every(eligible)) continue
		for (const k of span) relabel(k, before.label, 'short turn')
	}
}

export function assign(words, timeline, { overlaps = [], dropped = [] } = {}) {
	const sorted = byTime(words)
	const spans = sorted.map(heard)
	const info = firstPass(spans, timeline, overlaps, droppedSegments(dropped))
	const first = info.map((x) => x.label)
	const cause = []
	const relabel = (i, speaker, why) => {
		info[i].label = speaker
		cause[i] = why
	}
	const eligible = (i) => isVoice(info[i].label) && !info[i].overlap && (info[i].ambiguous || info[i].cov < COV_ANCHOR)

	for (let pass = 0; pass < SMOOTH_PASSES; pass++) {
		smoothVote(spans, info, eligible, relabel)
		dissolveShortTurns(spans, info, eligible, relabel)
	}

	const edits = []
	const out = sorted.map((w, i) => {
		const { overlap, ...rest } = w
		const word = { ...rest, speaker: info[i].label }
		if (info[i].overlap) word.overlap = true
		if (word.speaker !== first[i]) {
			edits.push({
				stage: 'assign',
				action: 'relabel',
				w: w.w,
				start: w.start,
				speaker: word.speaker,
				reason: `${cause[i]} from ${first[i]}`,
			})
		}
		return word
	})
	return { words: out, edits }
}
