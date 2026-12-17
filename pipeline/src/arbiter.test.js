import { describe, expect, it } from 'vitest'
import { arbitrate } from './arbiter.js'

const w = (word, start, end, speaker, p = 0.95) => ({ w: word, start, end, p, speaker })
const seg = (speaker, start, end) => ({ speaker, start, end })
const of = (words, token) => words.filter((x) => x.w.toLowerCase().replace(/[^a-z]/g, '') === token)
const speakersOf = (words, token) => of(words, token).map((x) => x.speaker)

describe('rule 1 with two speakers', () => {
	it('keeps the copy on the speaker the timeline seats the span to, even if it started later', () => {
		const input = [
			w('the', 30.0, 30.2, 'speaker_1'),
			w('garden', 30.2, 30.5, 'speaker_1'),
			w('the', 30.3, 30.5, 'speaker_2'),
			w('garden', 30.5, 30.8, 'speaker_2'),
		]
		const { words, edits } = arbitrate(input, [seg('speaker_2', 29.5, 31.0)])
		expect(speakersOf(words, 'garden')).toEqual(['speaker_2'])
		expect(speakersOf(words, 'the')).toEqual(['speaker_2'])
		expect(edits).toHaveLength(2)
		expect(edits.every((e) => e.speaker === 'speaker_1' && e.stage === 'arbiter' && e.action === 'drop')).toBe(true)
		expect(edits[0].reason).toBe('echo: kept on speaker_2')
	})

	it('follows the speaker of this span, not the one who talks most overall', () => {
		const input = [w('fine', 40.0, 40.3, 'speaker_1'), w('fine', 40.2, 40.5, 'speaker_2')]
		const timeline = [seg('speaker_1', 0, 38), seg('speaker_2', 39, 42), seg('speaker_1', 42, 90)]
		const { words, edits } = arbitrate(input, timeline)
		expect(speakersOf(words, 'fine')).toEqual(['speaker_2'])
		expect(edits.map((e) => e.speaker)).toEqual(['speaker_1'])
	})

	it('with no timeline keeps the higher-p copy, not the earlier one', () => {
		const input = [w('river', 30.0, 30.3, 'speaker_2', 0.2), w('river', 30.1, 30.4, 'speaker_1', 0.99)]
		const { words, edits } = arbitrate(input, [])
		expect(speakersOf(words, 'river')).toEqual(['speaker_1'])
		expect(edits.map((e) => e.speaker)).toEqual(['speaker_2'])
	})

	it('falls back to p when both speakers cover the span about equally', () => {
		const input = [w('river', 30.0, 30.4, 'speaker_2', 0.2), w('river', 30.05, 30.45, 'speaker_1', 0.99)]
		const timeline = [seg('speaker_1', 29.9, 30.5), seg('speaker_2', 29.9, 30.5)]
		const { edits } = arbitrate(input, timeline)
		expect(edits.map((e) => e.speaker)).toEqual(['speaker_2'])
	})

	it('keeps both copies inside the opening window', () => {
		const input = [w('lantern', 3.0, 3.3, 'speaker_1'), w('lantern', 3.2, 3.5, 'speaker_2')]
		const { words, edits } = arbitrate(input, [seg('speaker_2', 2, 4)])
		expect(of(words, 'lantern')).toHaveLength(2)
		expect(edits).toEqual([])
	})

	it('keeps an opening greeting said by two people apart, and drops an echoed greeting later on', () => {
		const twoPeople = [w('hello', 1.2, 1.5, 'speaker_1'), w('hello', 2.03, 2.33, 'speaker_2')]
		expect(of(arbitrate(twoPeople, []).words, 'hello')).toHaveLength(2)
		const echo = [w('hello', 11.0, 11.3, 'speaker_1'), w('hello', 11.1, 11.4, 'speaker_2')]
		expect(of(arbitrate(echo, []).words, 'hello')).toHaveLength(1)
	})

	it('does not crash on copies that start just over 1.5 s apart', () => {
		const input = [w('anchor', 31.2, 31.5, 'speaker_1'), w('anchor', 32.7, 33.0, 'speaker_2')]
		expect(arbitrate(input, [seg('speaker_1', 31, 34)])).toEqual({ words: input, edits: [] })
	})

	it('keeps a whole phrase that follows an opening greeting said by two people', () => {
		const phrase = (speaker, at) =>
			['hello', 'there', 'friend', 'again'].map((x, k) => w(x, at + 0.3 * k, at + 0.3 * k + 0.25, speaker))
		const input = [...phrase('speaker_1', 9.5), ...phrase('speaker_2', 10.0)]
		const { words, edits } = arbitrate(input, [])
		expect(words).toHaveLength(8)
		expect(edits).toEqual([])
	})

	it('keeps a greeting that crosses the opening edge while the same timing loses a copy of other words', () => {
		const pair = (a, b) => [
			w(a, 9.8, 10.1, 'speaker_1'),
			w(b, 10.1, 10.4, 'speaker_1'),
			w(a, 10.3, 10.6, 'speaker_2'),
			w(b, 10.6, 10.9, 'speaker_2'),
		]
		expect(arbitrate(pair('hello', 'there'), []).edits).toEqual([])
		const other = arbitrate(pair('maple', 'tree'), [])
		expect(other.edits.map((e) => `${e.speaker} ${e.w}`)).toEqual(['speaker_2 maple', 'speaker_2 tree'])
	})

	it('a one-word match is an echo only when the starts are within 0.4 s', () => {
		const close = [w('yeah', 30.0, 30.3, 'speaker_1'), w('yeah', 30.35, 30.65, 'speaker_2')]
		expect(of(arbitrate(close, []).words, 'yeah')).toHaveLength(1)
		const apart = [w('yeah', 30.0, 30.3, 'speaker_1'), w('yeah', 30.45, 30.75, 'speaker_2')]
		expect(of(arbitrate(apart, []).words, 'yeah')).toHaveLength(2)
		const later = [w('yeah', 30.0, 30.3, 'speaker_1'), w('yeah', 31.2, 31.5, 'speaker_2')]
		expect(of(arbitrate(later, []).words, 'yeah')).toHaveLength(2)
	})

	it('a two-word match 1.2 s apart is still an echo', () => {
		const input = [
			w('sounds', 30.0, 30.3, 'speaker_1'),
			w('good', 30.3, 30.6, 'speaker_1'),
			w('sounds', 31.2, 31.5, 'speaker_2'),
			w('good', 31.5, 31.8, 'speaker_2'),
		]
		const { words } = arbitrate(input, [seg('speaker_1', 29.9, 30.7)])
		expect(speakersOf(words, 'sounds')).toEqual(['speaker_1'])
		expect(speakersOf(words, 'good')).toEqual(['speaker_1'])
	})

	it('does not pair copies that start more than 1.5 s apart', () => {
		const input = [w('maybe', 30.0, 30.3, 'speaker_1'), w('maybe', 31.6, 31.9, 'speaker_2')]
		expect(arbitrate(input, []).edits).toEqual([])
	})
})

describe('rule 1 with three and four speakers', () => {
	it('an echo on all three tracks leaves one copy, on the owner', () => {
		const input = [
			w('yes', 30.0, 30.3, 'speaker_1'),
			w('yes', 30.1, 30.4, 'speaker_2'),
			w('yes', 30.2, 30.5, 'speaker_3'),
		]
		const { words, edits } = arbitrate(input, [seg('speaker_3', 29.8, 31)])
		expect(speakersOf(words, 'yes')).toEqual(['speaker_3'])
		expect(edits.map((e) => e.speaker).sort()).toEqual(['speaker_1', 'speaker_2'])
		expect(edits.every((e) => e.reason === 'echo: kept on speaker_3')).toBe(true)
	})

	it('an echo on all four tracks leaves one copy of each word of the phrase', () => {
		const phrase = (speaker, at) => [w('pass', at, at + 0.3, speaker), w('salt', at + 0.3, at + 0.6, speaker)]
		const input = [
			...phrase('speaker_1', 50.0),
			...phrase('speaker_2', 50.1),
			...phrase('speaker_3', 50.2),
			...phrase('speaker_4', 50.05),
		]
		const { words, edits } = arbitrate(input, [seg('speaker_4', 49.5, 51)])
		expect(speakersOf(words, 'pass')).toEqual(['speaker_4'])
		expect(speakersOf(words, 'salt')).toEqual(['speaker_4'])
		expect(edits).toHaveLength(6)
	})

	it('resolves two different pairs echoing in the same second', () => {
		const input = [
			w('yes', 30.0, 30.3, 'speaker_1'),
			w('yes', 30.1, 30.4, 'speaker_2'),
			w('later', 30.2, 30.6, 'speaker_3'),
			w('later', 30.3, 30.7, 'speaker_4'),
		]
		const timeline = [seg('speaker_1', 29.9, 30.5), seg('speaker_4', 30.1, 30.8)]
		const { words, edits } = arbitrate(input, timeline)
		expect(speakersOf(words, 'yes')).toEqual(['speaker_1'])
		expect(speakersOf(words, 'later')).toEqual(['speaker_4'])
		expect(edits.map((e) => e.speaker).sort()).toEqual(['speaker_2', 'speaker_3'])
	})

	it('three people saying the same word more than 1.5 s apart all keep it', () => {
		const input = [
			w('agreed', 30.0, 30.4, 'speaker_1'),
			w('agreed', 31.6, 32.0, 'speaker_2'),
			w('agreed', 33.2, 33.6, 'speaker_3'),
		]
		const { words, edits } = arbitrate(input, [])
		expect(speakersOf(words, 'agreed')).toEqual(['speaker_1', 'speaker_2', 'speaker_3'])
		expect(edits).toEqual([])
	})

	it('a near tie among three goes to the longer run, then the higher p, then the earlier start', () => {
		const timeline = [seg('speaker_1', 60, 61), seg('speaker_2', 60, 61), seg('speaker_3', 60, 61)]
		const longer = [
			w('red', 60.0, 60.2, 'speaker_1', 0.5),
			w('door', 60.3, 60.5, 'speaker_1', 0.5),
			w('red', 60.1, 60.3, 'speaker_2', 0.5),
			w('door', 60.4, 60.6, 'speaker_2', 0.5),
			w('red', 60.05, 60.25, 'speaker_3', 0.99),
		]
		const a = arbitrate(longer, timeline)
		expect(speakersOf(a.words, 'red')).toEqual(['speaker_1'])
		expect(speakersOf(a.words, 'door')).toEqual(['speaker_1'])

		const higherP = [
			w('red', 60.0, 60.2, 'speaker_1', 0.6),
			w('red', 60.1, 60.3, 'speaker_2', 0.9),
			w('red', 60.2, 60.4, 'speaker_3', 0.7),
		]
		expect(speakersOf(arbitrate(higherP, timeline).words, 'red')).toEqual(['speaker_2'])

		const earlier = [
			w('red', 60.2, 60.4, 'speaker_1'),
			w('red', 60.1, 60.3, 'speaker_2'),
			w('red', 60.15, 60.35, 'speaker_3'),
		]
		expect(speakersOf(arbitrate(earlier, timeline).words, 'red')).toEqual(['speaker_2'])
	})

	it('a speaker with no coverage does not win on p when another clearly owns the span', () => {
		const input = [
			w('north', 70.0, 70.3, 'speaker_1', 0.99),
			w('north', 70.1, 70.4, 'speaker_2', 0.5),
			w('north', 70.2, 70.5, 'speaker_3', 0.6),
		]
		const timeline = [seg('speaker_2', 69.9, 70.6), seg('speaker_3', 69.9, 70.6)]
		expect(speakersOf(arbitrate(input, timeline).words, 'north')).toEqual(['speaker_3'])
	})

	it('drops on a shorter loser only the words the kept copy also has', () => {
		const input = [
			w('the', 80.0, 80.2, 'speaker_1'),
			w('blue', 80.2, 80.4, 'speaker_1'),
			w('car', 80.4, 80.6, 'speaker_1'),
			w('the', 80.1, 80.3, 'speaker_2'),
			w('blue', 80.3, 80.5, 'speaker_2'),
			w('car', 80.5, 80.7, 'speaker_2'),
			w('the', 80.05, 80.25, 'speaker_3'),
			w('blue', 80.25, 80.45, 'speaker_3'),
		]
		const { words } = arbitrate(input, [seg('speaker_3', 79.9, 80.5)])
		expect(speakersOf(words, 'the')).toEqual(['speaker_3'])
		expect(speakersOf(words, 'blue')).toEqual(['speaker_3'])
		expect(of(words, 'car')).toHaveLength(1)
	})

	it('a kept copy is not matched again against the same speaker, so a later real copy survives', () => {
		const input = [
			w('green', 30.0, 30.3, 'speaker_1'),
			w('light', 30.3, 30.6, 'speaker_1'),
			w('green', 30.2, 30.5, 'speaker_2'),
			w('light', 30.5, 30.8, 'speaker_2'),
			w('green', 31.4, 31.7, 'speaker_2'),
			w('light', 31.7, 32.0, 'speaker_2'),
		]
		const { words, edits } = arbitrate(input, [seg('speaker_1', 29.8, 30.8)])
		expect(edits.map((e) => e.start)).toEqual([30.2, 30.5])
		expect(words.filter((x) => x.speaker === 'speaker_2').map((x) => x.start)).toEqual([31.4, 31.7])
	})

	it('a partial copy on a third track that starts later is still resolved to the owner', () => {
		const input = [
			w('a', 50.0, 50.3, 'speaker_1'),
			w('b', 50.3, 50.6, 'speaker_1'),
			w('c', 50.6, 50.9, 'speaker_1'),
			w('a', 50.1, 50.4, 'speaker_2'),
			w('b', 50.4, 50.7, 'speaker_2'),
			w('c', 50.7, 51.0, 'speaker_2'),
			w('b', 50.5, 50.8, 'speaker_3'),
			w('c', 50.8, 51.1, 'speaker_3'),
		]
		const { words } = arbitrate(input, [seg('speaker_1', 49.5, 51.5)])
		expect(words.map((x) => `${x.speaker} ${x.w}`)).toEqual(['speaker_1 a', 'speaker_1 b', 'speaker_1 c'])
	})

	it('never drops a word twice and never adds one', () => {
		const input = [
			w('fine', 20.0, 20.4, 'speaker_2', 0.9),
			w('fine', 20.2, 20.6, 'speaker_2', 0.4),
			w('fine', 20.1, 20.5, 'speaker_1', 0.9),
			w('fine', 20.15, 20.45, 'speaker_3', 0.8),
			w('fine', 20.3, 20.7, 'speaker_4', 0.7),
		]
		const { words, edits } = arbitrate(input, [seg('speaker_2', 19, 21)])
		expect(words.length + edits.length).toBe(input.length)
		const keys = edits.map((e) => `${e.speaker}@${e.start}`)
		expect(new Set(keys).size).toBe(keys.length)
		expect(words.every((x) => input.includes(x))).toBe(true)
	})

	it('with one speaker rule 1 does nothing', () => {
		const input = [
			w('wait', 30.0, 30.3, 'speaker_1'),
			w('go', 30.4, 30.6, 'speaker_1'),
			w('wait', 30.8, 31.1, 'speaker_1'),
		]
		expect(arbitrate(input, [seg('speaker_1', 29, 32)])).toEqual({ words: input, edits: [] })
	})

	it('unassigned words take no part in rule 1', () => {
		const input = [w('ticket', 30.0, 30.3, 'speaker_1'), w('ticket', 30.1, 30.4, 'unassigned', 0.99)]
		const { words, edits } = arbitrate(input, [])
		expect(of(words, 'ticket')).toHaveLength(2)
		expect(edits).toEqual([])
	})
})

describe('rule 2', () => {
	it('keeps a clean stutter', () => {
		const input = [w('you', 30.0, 30.2, 'speaker_1', 0.9), w('you', 30.25, 30.45, 'speaker_1', 0.9)]
		const { words, edits } = arbitrate(input, [])
		expect(of(words, 'you')).toHaveLength(2)
		expect(edits).toEqual([])
	})

	it('drops the lower-p copy of a phrase repeated with overlapping times', () => {
		const input = [
			w('look', 30.0, 30.3, 'speaker_1', 0.9),
			w('here', 30.2, 30.6, 'speaker_1', 0.9),
			w('look', 30.5, 30.8, 'speaker_1', 0.5),
			w('here', 30.7, 31.0, 'speaker_1', 0.5),
		]
		const { words, edits } = arbitrate(input, [])
		expect(words.map((x) => x.start)).toEqual([30.0, 30.2])
		expect(edits.map((e) => e.w)).toEqual(['look', 'here'])
		expect(edits[0].reason).toBe('decode-loop: time-overlapping copies')
	})

	it('drops the low-p copy across a confidence cliff', () => {
		const input = [w('maple', 30.0, 30.4, 'speaker_1', 0.98), w('maple', 30.5, 30.9, 'speaker_1', 0.2)]
		const { words, edits } = arbitrate(input, [])
		expect(words.map((x) => x.start)).toEqual([30.0])
		expect(edits[0].reason).toBe('decode-loop: confidence cliff')
	})

	it('drops a zero-length copy', () => {
		const input = [w('it', 30.0, 30.2, 'speaker_1', 0.9), w('it', 30.3, 30.3, 'speaker_1', 0.9)]
		const { words, edits } = arbitrate(input, [])
		expect(words.map((x) => x.start)).toEqual([30.0])
		expect(edits[0].reason).toBe('decode-loop: zero-duration copy')
	})

	it('drops the copy with an impossible gap inside it', () => {
		const input = [
			w('turn', 30.0, 30.2, 'speaker_1', 0.9),
			w('left', 30.3, 30.5, 'speaker_1', 0.9),
			w('turn', 31.0, 31.2, 'speaker_1', 0.9),
			w('left', 34.5, 34.7, 'speaker_1', 0.9),
		]
		const { edits } = arbitrate(input, [])
		expect(edits.map((e) => e.start)).toEqual([31.0, 34.5])
		expect(edits[0].reason).toBe('decode-loop: impossible internal gap')
	})

	it('keeps a repeat with a fingerprint inside the opening window', () => {
		const input = [w('maple', 2.0, 2.4, 'speaker_1', 0.98), w('maple', 2.5, 2.9, 'speaker_1', 0.2)]
		expect(arbitrate(input, []).edits).toEqual([])
	})

	it('runs on unassigned words too', () => {
		const input = [w('maple', 30.0, 30.4, 'unassigned', 0.98), w('maple', 30.5, 30.9, 'unassigned', 0.2)]
		expect(arbitrate(input, []).edits.map((e) => e.start)).toEqual([30.5])
	})
})

describe('overlap marking', () => {
	it('marks different words that overlap on different speakers inside an overlap region', () => {
		const input = [w('absolutely', 30.0, 30.4, 'speaker_1'), w('actually', 30.1, 30.5, 'speaker_3')]
		const { words, edits } = arbitrate(input, [], { overlaps: [{ start: 29.5, end: 31 }] })
		expect(edits).toEqual([])
		expect(words.map((x) => x.overlap)).toEqual([true, true])
		expect(input.some((x) => 'overlap' in x)).toBe(false)
	})

	it('leaves words outside every overlap region and same-speaker words unmarked', () => {
		const outside = [w('absolutely', 30.0, 30.4, 'speaker_1'), w('actually', 30.1, 30.5, 'speaker_2')]
		expect(arbitrate(outside, [], { overlaps: [{ start: 40, end: 41 }] }).words.some((x) => x.overlap)).toBe(false)
		const same = [w('absolutely', 30.0, 30.4, 'speaker_1'), w('actually', 30.1, 30.5, 'speaker_1')]
		expect(arbitrate(same, [], { overlaps: [{ start: 29, end: 31 }] }).words.some((x) => x.overlap)).toBe(false)
	})

	it('returns the words sorted by time', () => {
		const input = [w('two', 31.0, 31.3, 'speaker_2'), w('one', 30.0, 30.3, 'speaker_1')]
		expect(arbitrate(input, []).words.map((x) => x.w)).toEqual(['one', 'two'])
	})
})
