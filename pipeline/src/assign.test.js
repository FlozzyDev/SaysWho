import { describe, expect, it } from 'vitest'
import { assign, STRETCHED_S, TAIL_S, WORD_LAG_S } from './assign.js'

const w = (word, start, end) => ({ w: word, start, end, p: 0.9 })
// Times below are written as Whisper would give them; anything from the timeline sits WORD_LAG_S later, as it does live.
const span = (start, end) => ({ start: start + WORD_LAG_S, end: end + WORD_LAG_S })
const seg = (speaker, start, end) => ({ speaker, ...span(start, end) })
const speakers = (result) => result.words.map((x) => x.speaker)

describe('assign', () => {
	it('follows clean alternating turns for 2, 3 and 4 speakers', () => {
		for (const n of [2, 3, 4]) {
			const timeline = []
			const words = []
			for (let i = 0; i < n * 2; i++) {
				timeline.push(seg(`speaker_${(i % n) + 1}`, i * 2, i * 2 + 2))
				words.push(w(`word${i}a`, i * 2 + 0.2, i * 2 + 0.8), w(`word${i}b`, i * 2 + 1.0, i * 2 + 1.6))
			}
			const result = assign(words, timeline)
			const expected = words.map((_, k) => `speaker_${(Math.floor(k / 2) % n) + 1}`)
			expect(speakers(result)).toEqual(expected)
			expect(result.edits).toEqual([])
		}
	})

	it('gives a word straddling a boundary to the larger share', () => {
		const timeline = [seg('speaker_1', 0, 2), seg('speaker_2', 2, 4)]
		const result = assign([w('over', 1.8, 2.6)], timeline)
		expect(speakers(result)).toEqual(['speaker_2'])
	})

	it('gives a word in a short gap to the nearer segment', () => {
		const timeline = [seg('speaker_1', 0, 2), seg('speaker_2', 3, 5)]
		const words = [w('hello', 0.5, 1.5), w('there', 2.6, 2.8), w('friend', 3.5, 4.5)]
		expect(speakers(assign(words, timeline))).toEqual(['speaker_1', 'speaker_2', 'speaker_2'])
	})

	it('keeps continuity over proximity in a gap inside one speaker', () => {
		const timeline = [seg('speaker_1', 0, 2), seg('speaker_2', 2.8, 2.9), seg('speaker_1', 3.5, 5)]
		const words = [w('one', 0.5, 1.5), w('two', 2.95, 3.1), w('three', 3.6, 4.5)]
		const result = assign(words, timeline)
		expect(speakers(result)[1]).toBe('speaker_1')
		expect(result.edits).toEqual([])
	})

	it('ignores a neighbour more than UNASSIGNED_GAP_S away for continuity', () => {
		const timeline = [seg('speaker_1', 0, 0.6), seg('speaker_2', 2.8, 2.9), seg('speaker_1', 3.5, 5)]
		const words = [w('one', 0.2, 0.6), w('two', 2.95, 3.1), w('three', 3.6, 4.5)]
		expect(assign(words, timeline).edits.map((e) => [e.w, e.reason])).toEqual([['two', 'smoothed from speaker_2']])
	})

	it('marks crosstalk as overlap', () => {
		const timeline = [seg('speaker_1', 0, 3), seg('speaker_2', 2, 5)]
		const overlaps = [{ ...span(2, 3), speakers: ['speaker_1', 'speaker_2'] }]
		const result = assign([w('alone', 0.5, 1), w('both', 2.2, 2.8), w('later', 4, 4.5)], timeline, { overlaps })
		expect(result.words.map((x) => x.overlap)).toEqual([undefined, true, undefined])
	})

	it('smooths an isolated one-word flip between words of another speaker', () => {
		const timeline = [seg('speaker_1', 0, 1.1), seg('speaker_2', 1.3, 1.8), seg('speaker_1', 1.9, 3)]
		const words = [w('we', 0.2, 0.8), w('should', 1.0, 2.0), w('go', 2.2, 2.8)]
		const result = assign(words, timeline)
		expect(speakers(result)).toEqual(['speaker_1', 'speaker_1', 'speaker_1'])
		expect(result.edits).toEqual([
			{
				stage: 'assign',
				action: 'relabel',
				w: 'should',
				start: 1.0,
				speaker: 'speaker_1',
				reason: 'smoothed from speaker_2',
			},
		])
	})

	it('keeps a real one-word turn far from others', () => {
		const timeline = [seg('speaker_1', 0, 3), seg('speaker_2', 10, 10.5), seg('speaker_1', 20, 23)]
		const words = [w('right', 1, 1.5), w('so', 2, 2.5), w('yes', 10.1, 10.4), w('good', 20.5, 21), w('then', 21.5, 22)]
		const result = assign(words, timeline)
		expect(speakers(result)[2]).toBe('speaker_2')
		expect(result.edits).toEqual([])
	})

	it('dissolves a too-short turn into its neighbours', () => {
		const timeline = [seg('speaker_1', 0, 5.15), seg('speaker_2', 4.95, 5.25), seg('speaker_1', 5.25, 7)]
		const words = [w('look', 4.5, 4.9), w('uh', 5.0, 5.2), w('here', 5.3, 5.8)]
		const result = assign(words, timeline)
		expect(speakers(result)).toEqual(['speaker_1', 'speaker_1', 'speaker_1'])
		expect(result.edits.map((e) => e.reason)).toEqual(['short turn from speaker_2'])
	})

	it('marks a word inside a dropped speaker segment unassigned and never smooths it', () => {
		const timeline = [seg('speaker_1', 0, 2), seg('speaker_1', 2.6, 5)]
		const dropped = [{ seconds: 0.5, segments: [span(2, 2.5)] }]
		const words = [w('one', 0.5, 1.5), w('psst', 2.05, 2.45), w('two', 3, 4)]
		const result = assign(words, timeline, { dropped })
		expect(speakers(result)).toEqual(['speaker_1', 'unassigned', 'speaker_1'])
		expect(result.edits).toEqual([])
	})

	it('places a zero-length word by its midpoint', () => {
		const timeline = [seg('speaker_1', 0, 2), seg('speaker_1', 2.6, 5)]
		const dropped = [{ seconds: 0.5, segments: [span(2, 2.5)] }]
		const words = [w('a', 1, 1), w('b', 2.2, 2.2), w('c', 3, 3)]
		expect(speakers(assign(words, timeline, { dropped }))).toEqual(['speaker_1', 'unassigned', 'speaker_1'])
	})

	it('leaves no edit for a word that flips and flips back', () => {
		const timeline = [seg('speaker_2', 0, 1.1), seg('speaker_2', 1.1, 1.7), seg('speaker_1', 2.1, 3)]
		const words = [w('w0', 0.3, 1), w('w1', 1.2, 1.7), w('w2', 2.1, 2.8), w('w3', 3, 3.1), w('w4', 3.1, 3.5)]
		const result = assign(words, timeline)
		expect(speakers(result)).toEqual(['speaker_2', 'speaker_2', 'speaker_1', 'speaker_1', 'speaker_1'])
		expect(result.edits).toEqual([])
	})

	it('drops an overlap flag the input word already had', () => {
		const result = assign([{ ...w('hi', 0, 1), overlap: true }], [seg('speaker_1', 0, 2)])
		expect(result.words[0]).toEqual({ w: 'hi', start: 0, end: 1, p: 0.9, speaker: 'speaker_1' })
	})

	it('keeps a word covered more by a kept speaker than by a dropped one', () => {
		const timeline = [seg('speaker_1', 0, 3)]
		const dropped = [{ seconds: 1, segments: [span(1, 2)] }]
		expect(speakers(assign([w('mine', 1.2, 1.8)], timeline, { dropped }))).toEqual(['speaker_1'])
	})

	it('marks a word 3 s from any segment unassigned and keeps one 1 s away', () => {
		const timeline = [seg('speaker_1', 0, 2)]
		expect(speakers(assign([w('near', 3, 3.5), w('far', 5, 5.5)], timeline))).toEqual(['speaker_1', 'unassigned'])
	})

	it('marks everything unassigned with an empty timeline', () => {
		expect(speakers(assign([w('a', 0, 0.5), w('b', 1, 1.5)], []))).toEqual(['unassigned', 'unassigned'])
	})

	it('handles no words', () => {
		expect(assign([], [seg('speaker_1', 0, 2)])).toEqual({ words: [], edits: [] })
	})

	it('does not change the input', () => {
		const words = [w('we', 0.2, 0.8), w('should', 1.0, 2.0), w('go', 2.2, 2.8)]
		const copy = structuredClone(words)
		const timeline = [seg('speaker_1', 0, 1.1), seg('speaker_2', 1.3, 1.8), seg('speaker_1', 1.9, 3)]
		const result = assign(words, timeline)
		expect(words).toEqual(copy)
		expect(result.words[0]).not.toBe(words[0])
	})

	it('judges a word longer than STRETCHED_S by its tail and one no longer by its whole span', () => {
		const timeline = [seg('speaker_1', 0, 2.0), seg('speaker_2', 2.5, 4)]
		const stretched = w('fever', 2.6 - (STRETCHED_S + 0.05), 2.6)
		const normal = w('fever', 2.6 - STRETCHED_S, 2.6)
		expect(speakers(assign([stretched], timeline))).toEqual(['speaker_2'])
		expect(speakers(assign([normal], timeline))).toEqual(['speaker_1'])
	})

	it('lets only segments that reach into the last TAIL_S seconds of a stretched word decide it', () => {
		const word = w('fever', 1.0, 2.6)
		const tailStart = 2.6 - TAIL_S
		const before = [seg('speaker_1', 0, tailStart - 0.02), seg('speaker_2', 2.5, 4)]
		const into = [seg('speaker_1', 0, tailStart + 0.2), seg('speaker_2', 2.5, 4)]
		expect(speakers(assign([word], before))).toEqual(['speaker_2'])
		expect(speakers(assign([word], into))).toEqual(['speaker_1'])
	})

	it('gives the first word of a turn, stretched back over the pause, to the speaker who said it', () => {
		const timeline = [seg('speaker_1', 0, 2.0), seg('speaker_2', 2.7, 5)]
		const words = [
			w('we', 0.4, 0.9),
			w('left', 1.1, 1.5),
			w('later', 1.5, 3.0),
			w('came', 3.2, 3.6),
			w('home', 3.7, 4.2),
		]
		const result = assign(words, timeline)
		expect(speakers(result)).toEqual(['speaker_1', 'speaker_1', 'speaker_2', 'speaker_2', 'speaker_2'])
		expect(result.words[2]).toMatchObject({ start: 1.5, end: 3.0 })
		expect(result.edits).toEqual([])
	})

	it('compares a word with the timeline WORD_LAG_S later than Whisper timed it', () => {
		const raw = [
			{ speaker: 'speaker_1', start: 0, end: 2 },
			{ speaker: 'speaker_2', start: 2, end: 4 },
		]
		// Shifted by WORD_LAG_S, `late` moves wholly past 2 s and `early` stays before it.
		const late = w('then', 1.75, 1.95)
		const early = w('then', 1.2, 1.6)
		const inside = w('then', 0.5, 1.0)
		expect(speakers(assign([late], raw))).toEqual(['speaker_2'])
		expect(speakers(assign([early], raw))).toEqual(['speaker_1'])
		expect(speakers(assign([inside], raw))).toEqual(['speaker_1'])
		expect(assign([late], raw).words[0]).toMatchObject({ start: late.start, end: late.end })
	})

	it('keeps a word longer than STRETCHED_S on the speaker whose segment holds all of it', () => {
		const timeline = [seg('speaker_1', 0, 3), seg('speaker_2', 3, 5)]
		const words = [w('he', 0.5, 0.9), w('ejaculated', 1.5, 1.5 + STRETCHED_S + 0.2), w('now', 3.2, 3.6)]
		expect(speakers(assign(words, timeline))).toEqual(['speaker_1', 'speaker_1', 'speaker_2'])
	})

	it('marks a stretched word as crosstalk by its tail, not by its pulled-back start', () => {
		const timeline = [seg('speaker_1', 0, 5)]
		const word = w('fever', 1.0, 2.6)
		const atHead = [{ ...span(1.0, 1.8), speakers: ['speaker_1', 'speaker_2'] }]
		const atTail = [{ ...span(2.1, 2.6), speakers: ['speaker_1', 'speaker_2'] }]
		expect(assign([word], timeline, { overlaps: atHead }).words[0].overlap).toBeUndefined()
		expect(assign([word], timeline, { overlaps: atTail }).words[0].overlap).toBe(true)
	})

	it('gives a stretched word to a dropped speaker only when its tail lies in that speaker', () => {
		const word = w('fever', 1.0, 2.6)
		const atHead = [{ seconds: 1.5, segments: [span(0.5, 2.0)] }]
		const atTail = [{ seconds: 0.6, segments: [span(2.0, 2.6)] }]
		expect(speakers(assign([word], [seg('speaker_1', 2.0, 5)], { dropped: atHead }))).toEqual(['speaker_1'])
		expect(speakers(assign([word], [seg('speaker_1', 2.6, 5)], { dropped: atTail }))).toEqual(['unassigned'])
	})
})
