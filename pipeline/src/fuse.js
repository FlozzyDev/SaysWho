import { align } from './align.js'
import { GREETINGS, normTok, OPENING_S } from './lex.js'
import { byTime, mid } from './words.js'

// Below this p an unconfirmed track word is a ghost when a higher-p word on another track overlaps it.
const DROP_P = 0.45
// A mix-only word needs this p to fill a hole, unless it is part of a low-p run.
const RESCUE_P = 0.7
// A mix-only word is covered, and not added, when a track word lies within this many seconds of its middle.
const HOLE_PAD = 0.8
// Low-p mix-only words form a run worth keeping at this many words, gaps up to RUN_GAP s and mean p at least RUN_P.
const RUN_MIN = 4
const RUN_GAP = 1.0
const RUN_P = 0.45
// Seconds from the first copy of a phrase within which a second copy counts as a repeat.
const REPEAT_WINDOW = 30
// A gap inside a copy, or between copies, longer than this (s) marks a decode loop.
const BROKEN_GAP = 3.0
// Seconds either side of two track copies in which mix copies of the phrase are counted.
const CO_BAND = 2.0

const confirmed = (type) => type === 'match' || type === 'sub'
const overlapsInTime = (a, b) => Math.max(a.start, b.start) < Math.min(a.end, b.end)

const edit = (action, word, reason) => ({
	stage: 'fuse',
	action,
	w: word.w,
	start: word.start,
	speaker: word.speaker,
	reason,
})

// An unconfirmed low-p track word is dropped when a higher-p word on another track overlaps it.
function dropGhosts(trackWords, partners) {
	const kept = []
	const edits = []
	for (const word of trackWords) {
		const ghost =
			!confirmed(partners.get(word).type) &&
			word.start >= OPENING_S &&
			word.p < DROP_P &&
			trackWords.some((o) => o.speaker !== word.speaker && o.p > word.p && overlapsInTime(word, o))
		if (ghost) edits.push(edit('drop', word, 'ghost of another track'))
		else kept.push(word)
	}
	return { words: kept, edits }
}

const maxInnerGap = (copy) => Math.max(0, ...copy.slice(1).map((w, k) => w.start - copy[k].end))
const sumP = (copy) => copy.reduce((sum, w) => sum + w.p, 0)

function mixCopies(phrase, mixTokens, mixWords, from, to) {
	let count = 0
	for (let q = 0; q + phrase.length <= mixWords.length; q++) {
		if (!phrase.every((tok, t) => mixTokens[q + t] === tok)) continue
		if (mixWords[q + phrase.length - 1].end >= from && mixWords[q].start <= to) count++
	}
	return count
}

// The longest phrase starting at i that occurs again on the same track within REPEAT_WINDOW.
function longestRepeat(words, tokens, i) {
	let best = null
	for (let j = i + 1; j < words.length && words[j].start - words[i].start <= REPEAT_WINDOW; j++) {
		if (tokens[j] !== tokens[i]) continue
		let len = 0
		while (i + len < j && j + len < words.length && tokens[i + len] && tokens[i + len] === tokens[j + len]) len++
		if (!best || len > best.len) best = { j, len }
	}
	return best
}

// Which copy to drop, 'a', 'b' or null: the mix votes on how many times the phrase was said.
function judgeRepeat(a, b, votes) {
	const overlap = b[0].start < a.at(-1).end
	const markA = maxInnerGap(a) > BROKEN_GAP || overlap
	const markB = maxInnerGap(b) > BROKEN_GAP || overlap
	const weaker = sumP(a) >= sumP(b) ? 'b' : 'a'
	if (votes >= 2) return null
	if (markB && !markA) return 'b'
	if (markA && !markB) return 'a'
	if (votes === 1 || overlap) return weaker
	return null
}

function dropRepeatsOnTrack(words, mixWords) {
	const mixTokens = mixWords.map((w) => normTok(w.w))
	const tokens = words.map((w) => normTok(w.w))
	const gone = new Set()
	let i = 0
	while (i < words.length) {
		const best = tokens[i] ? longestRepeat(words, tokens, i) : null
		const greeting = best && GREETINGS.has(tokens[i]) && (i === 0 || words[i].start <= OPENING_S)
		const a = best && words.slice(i, i + best.len)
		const b = best && words.slice(best.j, best.j + best.len)
		if (!best || greeting || b[0].start - a.at(-1).end > BROKEN_GAP) {
			i++
			continue
		}
		const from = Math.min(a[0].start, b[0].start) - CO_BAND
		const to = Math.max(a.at(-1).end, b.at(-1).end) + CO_BAND
		const votes = mixCopies(tokens.slice(i, i + best.len), mixTokens, mixWords, from, to)
		const loser = judgeRepeat(a, b, votes)
		if (!loser) {
			i += best.len
			continue
		}
		const start = loser === 'a' ? i : best.j
		for (let t = start; t < start + best.len; t++) {
			gone.add(words[t])
			tokens[t] = ''
		}
		i = loser === 'a' ? i + best.len : i + 1
	}
	return gone
}

// A phrase said twice in a row on one track: kept if the mix heard that speaker say it twice, else the looped or weaker copy goes.
function dropRepeats(trackWords, mixWords) {
	const gone = new Set()
	for (const speaker of new Set(trackWords.map((w) => w.speaker))) {
		const own = trackWords.filter((w) => w.speaker === speaker)
		const heard = mixWords.filter((m) => m.speaker === speaker)
		for (const word of dropRepeatsOnTrack(own, heard)) gone.add(word)
	}
	return {
		words: trackWords.filter((w) => !gone.has(w)),
		edits: trackWords.filter((w) => gone.has(w)).map((w) => edit('drop', w, 'repeat the mix did not hear')),
	}
}

// Terminal punctuation and a leading capital come from the mix partner; the track's own punctuation wins.
function punctuate(word, partner) {
	let text = word.w
	const tail = partner.w.match(/[.?!]$/)
	if (tail && !/[.?!,;:]$/.test(text)) text += tail[0]
	if (/^[A-Z]/.test(partner.w) && /^[a-z]/.test(text)) text = text[0].toUpperCase() + text.slice(1)
	return text
}

function dressTrackWords(trackWords, partners) {
	return trackWords.map((word) => {
		const { type, mix } = partners.get(word)
		const out = { ...word }
		if (confirmed(type)) out.w = punctuate(word, mix)
		if (word.overlap || mix?.overlap) out.overlap = true
		return out
	})
}

function lowPRuns(holes) {
	const inRun = new Set()
	let run = []
	const flush = () => {
		if (run.length >= RUN_MIN && run.reduce((sum, m) => sum + (m.p ?? 0), 0) / run.length >= RUN_P) {
			for (const m of run) inRun.add(m)
		}
		run = []
	}
	for (const m of holes) {
		if (m.start < OPENING_S || m.p >= RESCUE_P) {
			flush()
			continue
		}
		if (run.length && m.start - run.at(-1).end > RUN_GAP) flush()
		run.push(m)
	}
	flush()
	return inRun
}

// Mix words with no track partner fill holes; each keeps the speaker assign gave it.
function rescueHoles(holes, trackWords, overlaps) {
	const inRun = lowPRuns(holes)
	const inOverlap = (m) => overlaps.some((o) => mid(m) >= o.start && mid(m) <= o.end)
	const covered = (m) => trackWords.some((s) => s.start - HOLE_PAD <= mid(m) && mid(m) <= s.end + HOLE_PAD)
	const added = []
	const edits = []
	const reasonToAdd = (m) => {
		if (m.start < OPENING_S) return 'mix-only word in the opening'
		if (inOverlap(m)) return 'mix-only word in an overlap'
		if (covered(m)) return null
		return inRun.has(m) ? 'low p run in a hole' : 'mix-only word in a hole'
	}
	for (const m of holes) {
		if (m.start >= OPENING_S && m.p < RESCUE_P && !inRun.has(m)) {
			edits.push(edit('drop', m, 'low p mix-only word'))
			continue
		}
		const reason = reasonToAdd(m)
		if (!reason) {
			edits.push(edit('drop', m, 'mix-only word covered by a track'))
			continue
		}
		added.push({ ...m })
		edits.push(edit('add', m, reason))
	}
	return { words: added, edits }
}

export function fuse(trackWords, mixWords, { overlaps = [] } = {}) {
	const tracks = byTime(trackWords)
	const mix = byTime(mixWords)
	const universe = [...tracks, ...mix].map((w) => ({ ...w }))

	const partners = new Map()
	const holes = []
	for (const cell of align(tracks, mix)) {
		if (cell.type === 'mix') holes.push(cell.mix)
		else partners.set(cell.track, { type: cell.type, mix: cell.mix })
	}

	const ghosts = dropGhosts(tracks, partners)
	const single = new Set(tracks.map((w) => w.speaker)).size <= 1
	const repeats = single ? { words: ghosts.words, edits: [] } : dropRepeats(ghosts.words, mix)
	const rescued = rescueHoles(holes, tracks, overlaps)

	return {
		words: byTime([...dressTrackWords(repeats.words, partners), ...rescued.words]),
		edits: [...ghosts.edits, ...repeats.edits, ...rescued.edits],
		universe,
	}
}
