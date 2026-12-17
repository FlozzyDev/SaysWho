import { describe, expect, it } from 'vitest'
import { restore } from './survivor.js'
import { turns } from './words.js'

const w = (word, start, end, speaker = 'speaker_1', p = 0.95) => ({ w: word, start, end, p, speaker })
const has = (words, token) => words.some((x) => x.w.toLowerCase().replace(/[^a-z0-9]/g, '') === token)

describe('restore', () => {
	it('puts back names that cleanup removed entirely, as add edits', () => {
		const words = [w('we', 20.0, 20.2), w('drove', 20.2, 20.5), w('past', 20.5, 20.8)]
		const universe = [...words, w('Brindle.', 20.8, 21.3, 'speaker_1', 1), w('Carrow.', 24.0, 24.5, 'speaker_2', 0.65)]
		const out = restore(words, universe)
		expect(out.words.map((x) => x.w)).toEqual(['we', 'drove', 'past', 'Brindle.', 'Carrow.'])
		expect(out.edits).toEqual([
			{
				stage: 'survivor',
				action: 'add',
				w: 'Brindle.',
				start: 20.8,
				speaker: 'speaker_1',
				reason: 'last copy restored',
			},
			{
				stage: 'survivor',
				action: 'add',
				w: 'Carrow.',
				start: 24.0,
				speaker: 'speaker_2',
				reason: 'last copy restored',
			},
		])
	})

	it('puts back a number', () => {
		const out = restore([w('built', 90.0, 90.3), w('in', 90.3, 90.4)], [w('1962', 90.4, 91.0, 'speaker_1', 0.96)])
		expect(has(out.words, '1962')).toBe(true)
	})

	it('puts back high-p content words from a removed run, and skips its fillers and low-p words', () => {
		const universe = [
			w('this', 8.0, 8.2, 'speaker_2', 0.4),
			w('is', 8.2, 8.3, 'speaker_2', 0.5),
			w('the', 8.3, 8.4, 'speaker_2', 0.9),
			w('harbour', 8.4, 8.8, 'speaker_2', 0.97),
			w('office', 8.8, 9.2, 'speaker_2', 0.93),
			w('downstairs', 9.2, 9.8, 'speaker_2', 0.4),
		]
		const out = restore([w('okay', 7.0, 7.3)], universe)
		expect(out.edits.map((e) => e.w)).toEqual(['harbour', 'office'])
	})

	it('picks the highest-p copy when several were lost', () => {
		const universe = [w('ferry', 30.0, 30.4, 'speaker_1', 0.7), w('ferry', 30.1, 30.5, 'speaker_2', 0.9)]
		const out = restore([], universe)
		expect(out.words).toEqual([{ w: 'ferry', start: 30.1, end: 30.5, p: 0.9, speaker: 'speaker_2' }])
	})

	it('leaves a token that still survives once', () => {
		const words = [w('Tolland', 12.0, 12.4)]
		const universe = [w('Tolland', 12.0, 12.4), w('Tolland', 30.0, 30.4)]
		const out = restore(words, universe)
		expect(out.words).toEqual(words)
		expect(out.edits).toEqual([])
	})

	it('leaves a lost word below the p floor', () => {
		expect(restore([w('okay', 12.0, 12.3)], [w('glimmer', 12.5, 12.9, 'speaker_1', 0.4)]).edits).toEqual([])
	})

	it('leaves a lost filler', () => {
		expect(restore([w('sure', 12.0, 12.3)], [w('yeah', 12.5, 12.9, 'speaker_1', 0.99)]).edits).toEqual([])
	})

	it('puts back a two-digit number but not a two-letter fragment', () => {
		const words = [w('about', 12.0, 12.3)]
		expect(has(restore(words, [w('35', 12.5, 12.9)]).words, '35')).toBe(true)
		expect(restore(words, [w('zx', 12.5, 12.9)]).edits).toEqual([])
		expect(has(restore(words, [w('235', 12.5, 12.9)]).words, '235')).toBe(true)
	})

	it('treats a missing p as certain', () => {
		const lost = { w: 'quarry', start: 5, end: 5.4, speaker: 'speaker_1' }
		expect(restore([], [lost]).edits).toHaveLength(1)
	})

	it('does nothing without a universe', () => {
		const words = [w('hello', 1.0, 1.3)]
		expect(restore(words, null)).toEqual({ words, edits: [] })
		expect(restore(words, [])).toEqual({ words, edits: [] })
	})

	it('a restored word near a turn of the same speaker joins that turn at output', () => {
		const words = [w('this', 12.0, 12.2), w('is', 12.2, 12.4)]
		const out = restore(words, [...words, w('Marlow', 12.6, 13.0)])
		expect(turns(out.words).map((t) => t.text)).toEqual(['this is Marlow'])
	})

	it('a restored word far from any turn of its speaker becomes its own turn', () => {
		const words = [w('this', 12.0, 12.2)]
		const out = restore(words, [...words, w('harbour', 60.0, 60.4)])
		expect(turns(out.words).map((t) => t.text)).toEqual(['this', 'harbour'])
	})
	it('does not add a second spelling of a word already at that moment', () => {
		const words = [w('mistress', 26.7, 27.1), w('Fitzuth', 27.2, 27.6)]
		const out = restore(words, [...words, w('Fitzhuth', 27.16, 27.6)])
		expect(out.edits).toEqual([])
		expect(out.words).toEqual(words)
	})

	it('restores the same word when nothing else is at its time', () => {
		const words = [w('mistress', 26.7, 27.1)]
		const out = restore(words, [...words, w('Fitzhuth', 27.16, 27.6)])
		expect(out.edits.map((e) => e.w)).toEqual(['Fitzhuth'])
	})

	it('restores a word that a kept word overlaps by only a quarter', () => {
		const words = [w('tide', 10.0, 10.5)]
		const out = restore(words, [...words, w('harbour', 10.4, 10.8)])
		expect(out.edits.map((e) => e.w)).toEqual(['harbour'])
	})

	it('treats a zero-length word as filled only when its time lies inside a kept word', () => {
		const words = [w('tide', 10.0, 10.5)]
		expect(restore(words, [w('harbour', 10.2, 10.2)]).edits).toEqual([])
		expect(restore(words, [w('harbour', 10.6, 10.6)]).edits.map((e) => e.w)).toEqual(['harbour'])
	})
	it("in crosstalk restores a lost word under another speaker's different word", () => {
		const words = [w('lantern', 30.0, 30.5, 'speaker_1')]
		const universe = [...words, w('blanket', 30.1, 30.5, 'speaker_2')]
		const overlaps = [{ start: 29.8, end: 30.8, speakers: ['speaker_1', 'speaker_2'] }]
		expect(restore(words, universe, { overlaps }).edits.map((e) => `${e.w}:${e.speaker}`)).toEqual([
			'blanket:speaker_2',
		])
	})

	it('in crosstalk a kept word of the same speaker still fills the slot', () => {
		const words = [w('Fitzuth', 30.0, 30.5, 'speaker_2')]
		const overlaps = [{ start: 29.8, end: 30.8, speakers: ['speaker_1', 'speaker_2'] }]
		expect(restore(words, [w('Fitzhuth', 30.0, 30.5, 'speaker_2')], { overlaps }).edits).toEqual([])
	})

	it("outside crosstalk another speaker's word fills the slot", () => {
		const words = [w('lantern', 30.0, 30.5, 'speaker_1')]
		const universe = [...words, w('blanket', 30.1, 30.5, 'speaker_2')]
		const overlaps = [{ start: 40, end: 41, speakers: ['speaker_1', 'speaker_2'] }]
		expect(restore(words, universe, { overlaps }).edits).toEqual([])
	})

	it('outside crosstalk a same-time spelling variant on another speaker is not restored', () => {
		const words = [w('Fitzuth', 27.2, 27.6, 'speaker_2')]
		expect(restore(words, [w('Fitzhuth', 27.16, 27.6, 'speaker_1')]).edits).toEqual([])
	})
})
