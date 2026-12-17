// Lowercases and keeps only ASCII letters, digits and apostrophes inside a word, so tokens compare across
// punctuation and quote marks.
export const normTok = (s) =>
	String(s || '')
		.toLowerCase()
		.replace(/[^a-z0-9']/g, '')
		.replace(/^'+|'+$/g, '')

// Greetings never treated as repeats at the start of a recording, where two people greet each other.
export const GREETINGS = new Set(['hello'])

// Seconds at the start of a recording where words are not dropped, so introductions survive.
export const OPENING_S = 10

// Fillers that may be dropped as bleed from another speaker's track.
export const FILLER_RECONCILE = new Set([
	'yeah',
	'yep',
	'yup',
	'ya',
	'okay',
	'ok',
	'oh',
	'ah',
	'uh',
	'um',
	'umm',
	'hmm',
	'mm',
	'mhm',
	'mmhmm',
	'uhhuh',
	'huh',
	'er',
	'so',
	'well',
	'like',
	'alright',
	'alrighty',
	'the',
	'a',
	'an',
	'of',
	'to',
	'and',
	'but',
	'or',
	'for',
	'in',
	'on',
	'at',
	'as',
	'with',
])

// Fillers and function words that are not restored once every copy has been dropped; a superset of FILLER_RECONCILE.
export const FILLER_SURVIVOR = new Set([
	...FILLER_RECONCILE,
	'is',
	'was',
	'are',
	'be',
	'that',
	'this',
	'it',
	'i',
	'you',
	'we',
	'they',
	'he',
	'she',
	'just',
	'right',
	'now',
	'then',
])
