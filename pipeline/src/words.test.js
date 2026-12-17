import { describe, expect, it } from 'vitest'
import { byTime, mid, text, turns } from './words.js'

const w = (word, start, end, speaker = 'speaker_1') => ({ w: word, start, end, speaker })

describe('byTime', () => {
	it('sorts by start without changing the input', () => {
		const input = [w('b', 2, 3), w('a', 1, 2)]
		expect(byTime(input).map((x) => x.w)).toEqual(['a', 'b'])
		expect(input[0].w).toBe('b')
	})
	it('breaks ties on end', () => {
		expect(byTime([w('long', 1, 3), w('short', 1, 2)]).map((x) => x.w)).toEqual(['short', 'long'])
	})
})

describe('mid', () => {
	it('is halfway between start and end', () => expect(mid(w('x', 1, 2.5))).toBe(1.75))
})

describe('text', () => {
	it('joins with single spaces', () => expect(text([w('good', 0, 1), w('morning', 1, 2)])).toBe('good morning'))
	it('is empty for no words', () => expect(text([])).toBe(''))
})

describe('turns', () => {
	it('is empty for no words', () => expect(turns([])).toEqual([]))
	it('makes one turn from one word', () => {
		const word = w('hi', 1, 1.5)
		expect(turns([word])).toEqual([{ speaker: 'speaker_1', start: 1, end: 1.5, text: 'hi', words: [word] }])
	})
	it('joins a gap exactly at the limit', () => {
		const out = turns([w('a', 0, 1), w('b', 1.8, 2)])
		expect(out).toHaveLength(1)
		expect(out[0]).toMatchObject({ start: 0, end: 2, text: 'a b' })
	})
	it('splits a gap over the limit', () => {
		expect(turns([w('a', 0, 1), w('b', 1.9, 2)])).toHaveLength(2)
	})
	it('uses a custom gap', () => {
		expect(turns([w('a', 0, 1), w('b', 2.5, 3)], 2)).toHaveLength(1)
	})
	it('splits on a speaker change with no gap', () => {
		const out = turns([w('a', 0, 1), w('b', 1, 2, 'speaker_2')])
		expect(out.map((t) => [t.speaker, t.text])).toEqual([
			['speaker_1', 'a'],
			['speaker_2', 'b'],
		])
	})
	it('sorts unsorted input first', () => {
		const out = turns([w('b', 1, 2), w('a', 0, 1)])
		expect(out).toHaveLength(1)
		expect(out[0].text).toBe('a b')
	})
	it('treats unassigned like any speaker', () => {
		const out = turns([w('a', 0, 1, 'unassigned'), w('b', 1.2, 2, 'unassigned'), w('c', 2.1, 3)])
		expect(out.map((t) => [t.speaker, t.text])).toEqual([
			['unassigned', 'a b'],
			['speaker_1', 'c'],
		])
	})
})
