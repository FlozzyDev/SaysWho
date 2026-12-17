import { normTok } from './lex.js'
import { byTime, turns } from './words.js'

const tokens = (s) =>
	String(s ?? '')
		.toLowerCase()
		.replace(/'/g, '')
		.replace(/[^a-z0-9]+/g, ' ')
		.trim()
		.split(' ')
		.filter(Boolean)

// Phrases Whisper invents over silence; matched as a run of tokens inside one turn.
const BLOCKLIST = [
	'thanks for watching',
	'thank you for watching',
	'thanks for watching this video',
	'please subscribe',
	"don't forget to like and subscribe",
	'like and subscribe',
	'see you next time',
	'see you in the next video',
	'subtitles by the amara org community',
	'subtitles by the amara org',
	'transcription by eso',
	'translation by',
]
	.map(tokens)
	.sort((a, b) => b.length - a.length)

export const isMusic = (w) => {
	const t = String(w ?? '').trim()
	return /^\[.*\]$/.test(t) || /^[♪♫\s]+$/.test(t) || ['music', 'music playing'].includes(tokens(t).join(' '))
}

const drop = (word, reason) => ({
	stage: 'scrub',
	action: 'drop',
	w: word.w,
	start: word.start,
	speaker: word.speaker,
	reason,
})

function scrubPhrases(turn, edits) {
	const flat = turn.words.flatMap((word, index) => tokens(word.w).map((t) => ({ t, index })))
	const gone = new Set()
	for (const phrase of BLOCKLIST) {
		for (let i = 0; i + phrase.length <= flat.length; i++) {
			if (phrase.every((t, k) => flat[i + k].t === t)) {
				for (let k = 0; k < phrase.length; k++) gone.add(flat[i + k].index)
			}
		}
	}
	turn.words.forEach((word, index) => {
		if (gone.has(index)) edits.push(drop(word, 'hallucination-phrase'))
		else if (isMusic(word.w)) {
			gone.add(index)
			edits.push(drop(word, 'music-marker'))
		}
	})
	turn.words = turn.words.filter((_, index) => !gone.has(index))
}

// "you" goes only when it is a turn by itself or the last word of the recording; mid-sentence it is real.
// "oh" goes when it ends a turn.
export function scrub(words) {
	const edits = []
	let all = turns(words)
	for (const turn of all) scrubPhrases(turn, edits)
	all = all.filter((turn) => turn.words.length)

	all = all.filter((turn) => {
		const lone = turn.words.length === 1 && normTok(turn.words[0].w) === 'you'
		if (lone) edits.push(drop(turn.words[0], 'lone-you'))
		return !lone
	})

	for (const turn of all) {
		while (turn.words.length && normTok(turn.words.at(-1).w) === 'oh') edits.push(drop(turn.words.pop(), 'trailing-oh'))
	}
	all = all.filter((turn) => turn.words.length)

	const last = all.at(-1)?.words
	if (last && normTok(last.at(-1).w) === 'you') edits.push(drop(last.pop(), 'trailing-you'))

	return { words: byTime(all.flatMap((turn) => turn.words)), edits }
}
