import { describe, expect, it } from 'vitest'
import { SAME_RECORDING_SIM } from './components/identify.js'
import { mergeSpeakers, sameVoices } from './sameVoice.js'

// A unit vector at the given cosine to [1, 0].
const at = (sim) => [sim, Math.sqrt(1 - sim * sim)]

describe('sameVoices', () => {
	it('joins a later speaker to an earlier one at SAME_RECORDING_SIM or more', () => {
		expect(
			sameVoices([
				{ speaker: 'speaker_1', vector: [1, 0] },
				{ speaker: 'speaker_2', vector: at(SAME_RECORDING_SIM) },
			]),
		).toEqual([{ from: 'speaker_2', into: 'speaker_1', sim: SAME_RECORDING_SIM }])
	})

	it('keeps speakers just under the constant apart', () => {
		expect(
			sameVoices([
				{ speaker: 'speaker_1', vector: [1, 0] },
				{ speaker: 'speaker_2', vector: at(SAME_RECORDING_SIM - 0.001) },
			]),
		).toEqual([])
	})

	it('joins the most alike kept speaker, never one already merged', () => {
		expect(
			sameVoices([
				{ speaker: 'speaker_1', vector: [1, 0] },
				{ speaker: 'speaker_2', vector: [0, 1] },
				{ speaker: 'speaker_3', vector: at(0.95) },
				{ speaker: 'speaker_4', vector: [0.05, 1] },
			]),
		).toEqual([
			{ from: 'speaker_3', into: 'speaker_1', sim: 0.95 },
			{ from: 'speaker_4', into: 'speaker_2', sim: 1 },
		])
	})
})

describe('mergeSpeakers', () => {
	const found = {
		kind: 'B',
		speakers: [
			{ id: 'speaker_1', seconds: 10, share: 0.5 },
			{ id: 'speaker_2', seconds: 6, share: 0.3 },
			{ id: 'speaker_3', seconds: 4, share: 0.2 },
		],
		timeline: [
			{ speaker: 'speaker_1', start: 0, end: 5 },
			{ speaker: 'speaker_2', start: 4, end: 8 },
			{ speaker: 'speaker_3', start: 7, end: 9 },
		],
		overlaps: [
			{ start: 4, end: 5, speakers: ['speaker_1', 'speaker_2'] },
			{ start: 7, end: 8, speakers: ['speaker_2', 'speaker_3'] },
		],
		tracks: { speaker_1: 't1.wav', speaker_2: 't2.wav', speaker_3: 't3.wav' },
		mix: 'mix.wav',
	}
	const words = [
		{ w: 'hello', start: 0.5, end: 0.9, speaker: 'speaker_1' },
		{ w: 'there', start: 4.2, end: 4.6, speaker: 'speaker_2' },
		{ w: 'again', start: 7.5, end: 7.9, speaker: 'speaker_3' },
		{ w: 'um', start: 9.5, end: 9.6, speaker: 'unassigned' },
	]
	const merges = [{ from: 'speaker_2', into: 'speaker_1', sim: 0.93 }]

	it('changes nothing without merges', () => {
		expect(mergeSpeakers(found, words, [])).toEqual({ found, words, edits: [], voices: [] })
	})

	it('folds the merged speaker in and renumbers the rest by first appearance', () => {
		const out = mergeSpeakers(found, words, merges)
		expect(out.found.speakers).toEqual([
			{ id: 'speaker_1', seconds: 16, share: 0.8 },
			{ id: 'speaker_2', seconds: 4, share: 0.2 },
		])
		expect(out.found.timeline.map((s) => s.speaker)).toEqual(['speaker_1', 'speaker_1', 'speaker_2'])
		expect(out.found.overlaps).toEqual([{ start: 7, end: 8, speakers: ['speaker_1', 'speaker_2'] }])
		expect(out.found.tracks).toEqual({ speaker_1: 't1.wav', speaker_2: 't3.wav' })
		expect(out.found.mix).toBe('mix.wav')
		expect(out.words.map((w) => w.speaker)).toEqual(['speaker_1', 'speaker_1', 'speaker_2', 'unassigned'])
	})

	it('records one relabel edit per moved word, not for renumbered ones', () => {
		expect(mergeSpeakers(found, words, merges).edits).toEqual([
			{
				stage: 'merge',
				action: 'relabel',
				w: 'there',
				start: 4.2,
				speaker: 'speaker_1',
				reason: 'speaker_2 has the voice of speaker_1 (sim 0.93)',
			},
		])
	})

	it('clears overlap marks the merge made false and keeps those still inside an overlap', () => {
		const marked = [
			{ w: 'so', start: 4.3, end: 4.5, speaker: 'speaker_1', overlap: true },
			{ w: 'well', start: 4.4, end: 4.7, speaker: 'speaker_2', overlap: true },
			{ w: 'yes', start: 7.2, end: 7.4, speaker: 'speaker_2', overlap: true },
			{ w: 'no', start: 7.5, end: 7.7, speaker: 'speaker_3', overlap: true },
		]
		const out = mergeSpeakers(found, marked, merges).words
		expect(out.map((w) => [w.w, w.speaker, w.overlap ?? false])).toEqual([
			['so', 'speaker_1', false],
			['well', 'speaker_1', false],
			['yes', 'speaker_1', true],
			['no', 'speaker_2', true],
		])
	})

	it('drops a moved word the speaker it joins already has, keeping one copy', () => {
		const heardTwice = [
			{ w: 'Kettle,', start: 4.3, end: 4.7, speaker: 'speaker_1' },
			{ w: 'kettle', start: 4.5, end: 4.9, speaker: 'speaker_2' },
			{ w: 'kettle', start: 5.2, end: 5.6, speaker: 'speaker_2' },
			{ w: 'boiled', start: 5.7, end: 6.0, speaker: 'speaker_2' },
		]
		const out = mergeSpeakers(found, heardTwice, merges)
		expect(out.words.map((w) => [w.w, w.start, w.speaker])).toEqual([
			['Kettle,', 4.3, 'speaker_1'],
			['kettle', 5.2, 'speaker_1'],
			['boiled', 5.7, 'speaker_1'],
		])
		expect(out.edits.map((e) => [e.action, e.w, e.start])).toEqual([
			['drop', 'kettle', 4.5],
			['relabel', 'kettle', 5.2],
			['relabel', 'boiled', 5.7],
		])
		expect(out.edits[0].reason).toBe('speaker_2 has the voice of speaker_1 (sim 0.93), and speaker_1 has this word')
	})

	it('returns the voices under the new names, without the merged speaker', () => {
		const voices = ['speaker_1', 'speaker_2', 'speaker_3'].map((speaker, i) => ({ speaker, vector: [i], seconds: 5 }))
		expect(mergeSpeakers(found, words, merges, voices).voices).toEqual([
			{ speaker: 'speaker_1', vector: [0], seconds: 5 },
			{ speaker: 'speaker_2', vector: [2], seconds: 5 },
		])
	})

	it('does not change its input', () => {
		const copy = structuredClone({ found, words })
		mergeSpeakers(found, words, merges)
		expect({ found, words }).toEqual(copy)
	})
})
