const NICKNAME_GROUPS = [
	['joseph', 'joe', 'joey'],
	['michael', 'mike'],
	['william', 'bill', 'will'],
	['robert', 'rob', 'bob', 'bobby'],
	['james', 'jim', 'jimmy'],
	['richard', 'rick', 'ricky', 'dick'],
	['elizabeth', 'liz', 'beth'],
	['jennifer', 'jen', 'jenny'],
	['christopher', 'chris'],
	['matthew', 'matt'],
	['daniel', 'dan', 'danny'],
	['anthony', 'tony'],
	['alexander', 'alex'],
	['francis', 'frank', 'frankie'],
	['edward', 'ed', 'eddie'],
	['katherine', 'kathryn', 'kate', 'katie', 'kathy'],
	['margaret', 'maggie', 'meg'],
	['patricia', 'pat', 'patty'],
	['steven', 'stephen', 'steve'],
	['thomas', 'tom', 'tommy'],
	['charles', 'charlie', 'chuck'],
	['joshua', 'josh'],
	['andrew', 'andy', 'drew'],
	['nicholas', 'nick'],
	['samuel', 'sam'],
	['benjamin', 'ben'],
	['jonathan', 'jon'],
	['david', 'dave'],
	['kenneth', 'ken', 'kenny'],
	['ronald', 'ron'],
	['timothy', 'tim'],
]

const GROUPS_OF = new Map()
NICKNAME_GROUPS.forEach((group, i) => {
	for (const name of group) {
		if (!GROUPS_OF.has(name)) GROUPS_OF.set(name, new Set())
		GROUPS_OF.get(name).add(i)
	}
})

// Turns searched for a self-introduction; later "this is" is mostly not an introduction.
const SCAN = 10

// Names shorter than this only match exactly or by nickname; longer ones may also match by prefix or one typo.
const FUZZY_MIN = 5

// Capitalised words that follow an introduction frame but are not names.
const NOT_NAMES = new Set([
	'monday',
	'tuesday',
	'wednesday',
	'thursday',
	'friday',
	'saturday',
	'sunday',
	'january',
	'february',
	'march',
	'april',
	'may',
	'june',
	'july',
	'august',
	'september',
	'october',
	'november',
	'december',
	'okay',
	'ok',
	'hello',
	'hey',
	'hi',
	'yeah',
	'yes',
	'no',
	'sir',
	'maam',
	'i',
	'im',
	'there',
	'everyone',
	'everybody',
	'guys',
	'all',
	'sorry',
	'good',
	'morning',
	'afternoon',
	'evening',
	'miss',
	'mister',
	'mrs',
	'mr',
	'ms',
	'dr',
	'um',
	'uh',
	'oh',
	'so',
	'well',
	'thanks',
	'thank',
	'here',
	'fine',
])

const WORD = "[A-Za-z][A-Za-z'-]*"
const INTRO_RE = new RegExp(`\\b(?:this is|it'?s|it is|my name is|i'?m|i am)\\s+(${WORD})`, 'gi')
const SPEAKING_RE = new RegExp(`\\b(${WORD})\\s+speaking\\b`, 'gi')
const CONFIRM_RE = new RegExp(`\\b(?:is this|is that|are you|am i (?:speaking|talking) (?:to|with))\\s+(${WORD})`, 'gi')
// Without a name list, a word after an intro frame is a name only if the clause ends there or a
// surname or one of these follows ("I'm Glad you came" is not an introduction).
const NAME_END_RE = /^(?:\s*(?:$|[.,!?;:])|\s+(?:and|from|with|here|calling|speaking)\b|\s+[A-Z])/
const YES_RE = /^\W*(?:yes|yeah|yep|speaking|this is (?:he|she)|it is)\b/i

const firstWord = (s) =>
	String(s || '')
		.trim()
		.split(/\s+/)[0]

const normalize = (s) =>
	String(s || '')
		.toLowerCase()
		.replace(/[^a-z]/g, '')

const sameGroup = (a, b) => {
	const ga = GROUPS_OF.get(a)
	const gb = GROUPS_OF.get(b)
	if (!ga || !gb) return false
	for (const g of ga) if (gb.has(g)) return true
	return false
}

const withinOneEdit = (a, b) => {
	if (Math.abs(a.length - b.length) > 1) return false
	let i = 0
	let j = 0
	let edits = 0
	while (i < a.length && j < b.length) {
		if (a[i] === b[j]) {
			i++
			j++
			continue
		}
		if (++edits > 1) return false
		if (a.length > b.length) i++
		else if (b.length > a.length) j++
		else {
			i++
			j++
		}
	}
	return edits + (a.length - i) + (b.length - j) <= 1
}

export function namesMatch(a, b) {
	const x = normalize(a)
	const y = normalize(b)
	if (!x || !y) return false
	if (x === y || sameGroup(x, y)) return true
	const [short, long] = x.length <= y.length ? [x, y] : [y, x]
	if (short.length >= FUZZY_MIN && long.startsWith(short)) return true
	return x.length >= FUZZY_MIN && y.length >= FUZZY_MIN && withinOneEdit(x, y)
}

export function nameVariants(name) {
	const n = normalize(firstWord(name))
	const out = new Set(n ? [n] : [])
	for (const g of GROUPS_OF.get(n) ?? []) for (const v of NICKNAME_GROUPS[g]) out.add(v)
	return [...out]
}

const clean = (text) => String(text || '').replace(/[\u2018\u2019]/g, "'")

const isName = (word) => !/'s$/i.test(word) && !NOT_NAMES.has(normalize(word))

// The given name that `word` stands for: compared with its first word and, for confirmations, its last.
const resolve = (word, names, useLast = false) =>
	names.find((n) => {
		const parts = String(n).trim().split(/\s+/)
		const last = parts[parts.length - 1]
		return namesMatch(word, parts[0]) || (useLast && last.length > 2 && namesMatch(word, last))
	})

// Words after a frame that could be a name. Without a name list only capitalised words count, and
// only where the clause plausibly ends; with one, case is ignored because the transcript may be lower-cased.
const candidates = (text, frames, names) => {
	const out = []
	for (const { re, guard } of frames) {
		for (const m of text.matchAll(re)) {
			const word = m[1]
			if (!isName(word)) continue
			if (names) {
				if (!/^[A-Z]/.test(word) && !resolve(word, names)) continue
			} else {
				if (!/^[A-Z]/.test(word)) continue
				if (guard && !NAME_END_RE.test(text.slice(m.index + m[0].length))) continue
			}
			out.push(word)
		}
	}
	return out
}

export function selfIntros(turns, { names = null, scan = SCAN } = {}) {
	const out = []
	const frames = [
		{ re: INTRO_RE, guard: true },
		{ re: SPEAKING_RE, guard: false },
	]
	for (const turn of turns.slice(0, scan)) {
		const found = candidates(clean(turn.text), frames, names)
		const distinct = found.filter((n, i) => found.findIndex((m) => namesMatch(m, n)) === i)
		if (distinct.length !== 1) continue
		const name = names ? resolve(distinct[0], names) : distinct[0]
		if (name) out.push({ speaker: turn.speaker, name, start: turn.start, evidence: turn.text })
	}
	return out
}

export function nameConfirms(turns, { names = null } = {}) {
	const out = []
	for (let i = 0; i + 1 < turns.length; i++) {
		const ask = turns[i]
		const reply = turns[i + 1]
		if (reply.speaker === ask.speaker || !YES_RE.test(clean(reply.text))) continue
		for (const m of clean(ask.text).matchAll(CONFIRM_RE)) {
			if (!isName(m[1])) continue
			if (!names && !/^[A-Z]/.test(m[1])) continue
			const name = names ? resolve(m[1], names, true) : m[1]
			if (!name) continue
			out.push({ speaker: reply.speaker, name, start: ask.start, evidence: ask.text })
			break
		}
	}
	return out
}
