export const KIND_WORDS: Record<string, string> = {
	A: 'single voice',
	B: 'mixed conversation',
	C: 'split conversation',
}

export const STATUS_WORDS: Record<string, string> = {
	known: 'known',
	new: 'new',
	unsure: 'not sure',
}

// The rules that decide a speaker, and the signals in the vote trail (pipeline identity.js and identify.js).
export const RULE_WORDS: Record<string, string> = {
	voice: 'voice match',
	self_intro: 'introduced themselves',
	name_confirm: 'name confirmed by another speaker',
	first_speaker: 'hinted to speak first',
	'last one left': 'the last hinted person left',
	'same recording': 'same voice as an earlier run of this recording',
	'earlier run': 'same speaker in an earlier run',
}

export const say = (words: Record<string, string>, key: string | null | undefined) =>
	key == null ? '' : (words[key] ?? key)

export const METHOD_WORDS: Record<string, string> = {
	fusion: 'Fusion',
	mixAssign: 'Mix and assign',
}
