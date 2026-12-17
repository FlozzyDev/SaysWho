import { FILLER_SURVIVOR, normTok } from './lex.js'
import { byTime, mid } from './words.js'

// Lowest p a lost word needs to be put back, so a faint ghost from another track stays out.
const P_FLOOR = 0.6
// Shortest token, in characters, that counts as content; numbers count at any length.
const MIN_LEN = 3
// Share of a lost word's length that a kept word must cover for its slot to count as filled, so a second spelling
// of a word already in the transcript at that moment is not added beside it.
const SLOT_FILLED = 0.5

const pOf = (word) => word.p ?? 1

// In crosstalk only the same speaker's word fills a slot, since two people can say different words at once.
function filled(word, kept, overlaps) {
	const crosstalk = overlaps.some((o) => o.start <= mid(word) && mid(word) <= o.end)
	const rivals = crosstalk ? kept.filter((k) => k.speaker === word.speaker) : kept
	const length = word.end - word.start
	if (length <= 0) return rivals.some((k) => k.start <= word.start && word.start < k.end)
	return rivals.some((k) => Math.min(word.end, k.end) - Math.max(word.start, k.start) > SLOT_FILLED * length)
}

// Puts back one copy, the highest-p one, of each content token that cleanup removed entirely.
export function restore(words, universe, { overlaps = [] } = {}) {
	if (!Array.isArray(universe) || !universe.length) return { words, edits: [] }
	const present = new Set(words.map((word) => normTok(word.w)))
	const best = new Map()
	for (const word of universe) {
		const n = normTok(word.w)
		if (!n || (n.length < MIN_LEN && !/^\d+$/.test(n)) || FILLER_SURVIVOR.has(n) || present.has(n)) continue
		if (pOf(word) < P_FLOOR || filled(word, words, overlaps)) continue
		if (!best.has(n) || pOf(word) > pOf(best.get(n))) best.set(n, word)
	}
	const added = byTime([...best.values()].map(({ w, start, end, p, speaker }) => ({ w, start, end, p, speaker })))
	const edits = added.map((word) => ({
		stage: 'survivor',
		action: 'add',
		w: word.w,
		start: word.start,
		speaker: word.speaker,
		reason: 'last copy restored',
	}))
	return { words: byTime([...words, ...added]), edits }
}
