import { checkSpeaker, isSpeakerId, MAX_SPEAKERS, sortSpeakers } from './golden.js'
import { normTok } from './lex.js'

const key = (w) => normTok(w) || w

function checkRange(doc, from, to) {
	if (!(Number.isInteger(from) && Number.isInteger(to) && from >= 0 && from <= to && to <= doc.words.length)) {
		throw new Error(`Word range ${from} to ${to} is outside the ${doc.words.length} words.`)
	}
}

// Index pairs of a longest common subsequence of two key lists.
function commonPairs(a, b) {
	const L = Array.from({ length: a.length + 1 }, () => new Int32Array(b.length + 1))
	for (let i = a.length - 1; i >= 0; i--) {
		for (let j = b.length - 1; j >= 0; j--) {
			L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
		}
	}
	const pairs = []
	let i = 0
	let j = 0
	while (i < a.length && j < b.length) {
		if (a[i] === b[j]) pairs.push([i++, j++])
		else if (L[i + 1][j] >= L[i][j + 1]) i++
		else j++
	}
	return pairs
}

// Unchanged words keep their times, speaker and ignore flag. Each run of new words between them takes the span
// of the old words it replaces, split evenly, or a zero-length slot at the word before (else the word after) when
// it replaces none. Spans are clamped to the next kept word's start so the list stays in time order. New words are
// ignored when they replace only ignored words or sit between two ignored words.
export function retext(doc, from, to, text) {
	checkRange(doc, from, to)
	const { words } = doc
	const old = words.slice(from, to)
	const toks = text.split(/\s+/).filter(Boolean)
	const speaker = (old[0] ?? words[from - 1] ?? words[from])?.speaker ?? 'unassigned'
	const out = []
	let i = 0
	let j = 0
	const fill = (i1, j1, next) => {
		const gone = old.slice(i, i1)
		const fresh = toks.slice(j, j1)
		if (!fresh.length) return
		const prev = out.at(-1) ?? words[from - 1]
		const nextStart = next ? next.start : Number.POSITIVE_INFINITY
		let start
		let end
		if (gone.length) {
			start = gone[0].start
			end = Math.max(start, Math.min(Math.max(...gone.map((x) => x.end)), nextStart))
		} else {
			start = prev ? Math.min(prev.end, nextStart) : next ? nextStart : 0
			end = start
		}
		const ignore = (gone.length && gone.every((x) => x.ignore)) || (prev?.ignore && next?.ignore)
		const step = (end - start) / fresh.length
		fresh.forEach((w, k) => {
			const x = { w, start: start + k * step, end: k === fresh.length - 1 ? end : start + (k + 1) * step, speaker }
			out.push(ignore ? { ...x, ignore: true } : x)
		})
	}
	for (const [pi, pj] of commonPairs(
		old.map((x) => key(x.w)),
		toks.map(key),
	)) {
		fill(pi, pj, old[pi])
		out.push({ ...old[pi], w: toks[pj] })
		i = pi + 1
		j = pj + 1
	}
	fill(old.length, toks.length, words[to])
	return { ...doc, words: [...words.slice(0, from), ...out, ...words.slice(to)] }
}

const blank = (speaker) => ({ speaker, entityId: null, name: null })

function checkListed(doc, speaker) {
	if (!doc.speakers.some((s) => s.speaker === speaker)) throw new Error(`There is no ${speaker} in this record.`)
}

const mapRange = (doc, from, to, fn) => {
	checkRange(doc, from, to)
	return doc.words.map((x, i) => (i >= from && i < to ? fn(x) : x))
}

export function respeak(doc, from, to, speaker) {
	if (speaker !== 'unassigned' && !isSpeakerId(speaker)) throw new Error(`"${speaker}" is not a speaker id.`)
	checkRange(doc, from, to)
	if (from === to) return doc
	const listed = speaker === 'unassigned' || doc.speakers.some((s) => s.speaker === speaker)
	return {
		...doc,
		words: mapRange(doc, from, to, (x) => ({ ...x, speaker })),
		speakers: listed ? doc.speakers : sortSpeakers([...doc.speakers, blank(speaker)]),
	}
}

export function setIgnore(doc, from, to, on) {
	return {
		...doc,
		words: mapRange(doc, from, to, ({ ignore, ...x }) => (on ? { ...x, ignore: true } : x)),
	}
}

export function mergeSpeakers(doc, from, into) {
	if (from === into) throw new Error('A speaker cannot be merged into itself.')
	checkListed(doc, from)
	checkListed(doc, into)
	const gone = doc.speakers.find((s) => s.speaker === from)
	const anonymous = (s) => s.entityId === null && s.name === null
	return {
		...doc,
		words: doc.words.map((x) => (x.speaker === from ? { ...x, speaker: into } : x)),
		speakers: doc.speakers
			.filter((s) => s.speaker !== from)
			.map((s) => (s.speaker === into && anonymous(s) ? { ...gone, speaker: into } : s)),
	}
}

export function addSpeaker(doc) {
	if (doc.speakers.length >= MAX_SPEAKERS) throw new Error(`A record has at most ${MAX_SPEAKERS} speakers.`)
	const used = new Set(doc.speakers.map((s) => s.speaker))
	let n = 1
	while (used.has(`speaker_${n}`)) n++
	return { ...doc, speakers: sortSpeakers([...doc.speakers, blank(`speaker_${n}`)]) }
}

export function setIdentity(doc, speaker, { entityId = null, name = null } = {}) {
	checkListed(doc, speaker)
	const who = checkSpeaker({ speaker, entityId, name })
	return { ...doc, speakers: doc.speakers.map((s) => (s.speaker === speaker ? who : s)) }
}

export const setNote = (doc, note) => ({ ...doc, note })

export const setComplete = (doc, complete) => ({ ...doc, complete })
