import { describe, expect, it } from 'vitest'
import { isMusic, scrub } from './hallucinations.js'

const say = (speaker, start, ...ws) =>
	ws.map((w, i) => ({ w, start: start + i * 0.3, end: start + i * 0.3 + 0.25, p: 0.9, speaker }))
const texts = (words) => words.map((x) => x.w)

describe('isMusic', () => {
	it('accepts bracketed markers', () => {
		expect(isMusic('[Music]')).toBe(true)
		expect(isMusic('[MUSIC PLAYING]')).toBe(true)
	})
	it('accepts note symbols', () => {
		expect(isMusic('♪♪')).toBe(true)
		expect(isMusic('♫')).toBe(true)
	})
	it('accepts the bare words', () => {
		expect(isMusic('music')).toBe(true)
		expect(isMusic('Music playing')).toBe(true)
	})
	it('rejects ordinary speech', () => {
		expect(isMusic('musical')).toBe(false)
		expect(isMusic('the music')).toBe(false)
	})
})

describe('scrub phrases', () => {
	it('removes a blocklisted phrase and keeps the rest', () => {
		const { words, edits } = scrub(say('speaker_1', 0, 'thanks', 'for', 'watching', 'everyone'))
		expect(texts(words)).toEqual(['everyone'])
		expect(edits.map((e) => e.w)).toEqual(['thanks', 'for', 'watching'])
		expect(edits.every((e) => e.reason === 'hallucination-phrase')).toBe(true)
	})
	it('drops a turn that is only a phrase', () => {
		const { words, edits } = scrub(say('speaker_1', 0, 'Please', 'subscribe.'))
		expect(words).toEqual([])
		expect(edits).toHaveLength(2)
	})
	it('removes the longer phrase once', () => {
		const { words, edits } = scrub(say('speaker_1', 0, 'thanks', 'for', 'watching', 'this', 'video'))
		expect(words).toEqual([])
		expect(edits).toHaveLength(5)
	})
	it('matches through punctuation and apostrophes', () => {
		const { words } = scrub(say('speaker_1', 0, "Don't", 'forget', 'to', 'like,', 'and', 'subscribe!'))
		expect(words).toEqual([])
	})
	it('removes music markers and notes the reason', () => {
		const { words, edits } = scrub(say('speaker_1', 0, '[Music]', 'hello', 'there'))
		expect(texts(words)).toEqual(['hello', 'there'])
		expect(edits).toEqual([
			{ stage: 'scrub', action: 'drop', w: '[Music]', start: 0, speaker: 'speaker_1', reason: 'music-marker' },
		])
	})
})

describe('scrub you and oh', () => {
	it('drops a turn that is only "you"', () => {
		const words = [
			...say('speaker_1', 0, 'see', 'the', 'plan'),
			...say('speaker_2', 5, 'you'),
			...say('speaker_1', 10, 'fine', 'then'),
		]
		const out = scrub(words)
		expect(texts(out.words)).toEqual(['see', 'the', 'plan', 'fine', 'then'])
		expect(out.edits).toEqual([
			{ stage: 'scrub', action: 'drop', w: 'you', start: 5, speaker: 'speaker_2', reason: 'lone-you' },
		])
	})
	it('drops "you" as the last word of the recording', () => {
		const { words, edits } = scrub(say('speaker_1', 0, 'that', 'is', 'all', 'you'))
		expect(texts(words)).toEqual(['that', 'is', 'all'])
		expect(edits.map((e) => e.reason)).toEqual(['trailing-you'])
	})
	it('keeps "you" mid-sentence', () => {
		const { words, edits } = scrub(say('speaker_1', 0, 'can', 'you', 'help', 'me'))
		expect(texts(words)).toEqual(['can', 'you', 'help', 'me'])
		expect(edits).toEqual([])
	})
	it('keeps a trailing "you" that is not at the end of the recording', () => {
		const words = [...say('speaker_1', 0, 'thank', 'you'), ...say('speaker_2', 5, 'sure', 'thing')]
		expect(texts(scrub(words).words)).toEqual(['thank', 'you', 'sure', 'thing'])
	})
	it('pops a trailing "oh," at the end of a turn', () => {
		const words = [...say('speaker_1', 0, 'got', 'it', 'Oh,'), ...say('speaker_2', 5, 'next', 'item')]
		const out = scrub(words)
		expect(texts(out.words)).toEqual(['got', 'it', 'next', 'item'])
		expect(out.edits.map((e) => [e.w, e.reason])).toEqual([['Oh,', 'trailing-oh']])
	})
	it('pops repeated trailing "oh"', () => {
		const { words, edits } = scrub(say('speaker_1', 0, 'right', 'oh', 'oh'))
		expect(texts(words)).toEqual(['right'])
		expect(edits).toHaveLength(2)
	})
	it('keeps a leading "oh"', () => {
		const { words } = scrub(say('speaker_1', 0, 'oh', 'okay', 'sure'))
		expect(texts(words)).toEqual(['oh', 'okay', 'sure'])
	})
	it('removes "oh" before judging the trailing "you"', () => {
		const { words, edits } = scrub(say('speaker_1', 0, 'done', 'you', 'oh'))
		expect(texts(words)).toEqual(['done'])
		expect(edits.map((e) => e.reason)).toEqual(['trailing-oh', 'trailing-you'])
	})
})

describe('scrub contracts', () => {
	it('removes nothing from a clean turn', () => {
		const input = say('speaker_1', 0, 'the', 'budget', 'looks', 'fine')
		const out = scrub(input)
		expect(out.words).toEqual(input)
		expect(out.edits).toEqual([])
	})
	it('leaves other speakers untouched', () => {
		const other = say('speaker_2', 0, 'can', 'you', 'wait')
		const out = scrub([...other, ...say('speaker_1', 10, '[Music]', 'go')])
		expect(out.words.filter((x) => x.speaker === 'speaker_2')).toEqual(other)
	})
	it('scrubs unassigned words like any others', () => {
		const out = scrub([...say('speaker_1', 0, 'hello', 'there'), ...say('unassigned', 5, 'please', 'subscribe', 'now')])
		expect(texts(out.words)).toEqual(['hello', 'there', 'now'])
		expect(out.edits.map((e) => e.speaker)).toEqual(['unassigned', 'unassigned'])
	})
	it('does not change the input list', () => {
		const input = say('speaker_1', 0, 'good', 'bye', 'you')
		scrub(input)
		expect(input).toHaveLength(3)
	})
})
