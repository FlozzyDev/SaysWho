import { describe, expect, it } from 'vitest'
import { enrolPlan, expectedKind, parse, problems, TURN_HEAD, turnHeadLoss } from './testset.js'

describe('parse', () => {
	it('runs every set by default and one when named', () => {
		expect(parse([])).toEqual({ sets: ['phone', 'ami', 'long'], fresh: false })
		expect(parse(['--set', 'long'])).toEqual({ sets: ['long'], fresh: false })
		expect(parse(['--set', 'ami', '--fresh'])).toEqual({ sets: ['ami'], fresh: true })
		expect(() => parse(['--set', 'radio'])).toThrow(/usage/)
	})
})

describe('enrolPlan', () => {
	it('withholds the last speaker of each enrolment list, once even when two recordings share it', () => {
		const group = { K1: 'm1/enroll_K1.wav', K2: 'm1/enroll_K2.wav', K3: 'm1/enroll_K3.wav' }
		const plan = enrolPlan([
			{ enrollment: { 50: 'c1/enroll_50.wav', 7: 'c1/enroll_7.wav' } },
			{ enrollment: group },
			{ enrollment: group },
			{ enrollment: {} },
		])
		expect(plan.enrol.map((e) => e.source)).toEqual(['7', 'K1', 'K2'])
		expect(plan.enrol[1]).toEqual({ source: 'K1', clip: 'm1/enroll_K1.wav' })
		expect(plan.withheld).toEqual(['50', 'K3'])
	})
})

describe('expectedKind', () => {
	it('is split for the two-channel file and mixed otherwise', () => {
		expect(expectedKind('split.wav')).toBe('C')
		expect(expectedKind('mixed.wav')).toBe('B')
		expect(expectedKind('audio.wav')).toBe('B')
	})
})

const g = (speaker) => ({ golden: { w: 'x', start: 0, speaker } })
const cell = (type, gs, rs) => ({
	type,
	...(gs && { golden: { w: 'x', start: 0, speaker: gs } }),
	...(rs && { run: { w: 'x', start: 0, speaker: rs } }),
})

describe('turnHeadLoss', () => {
	it('counts deletions in the first words of each golden turn apart from the rest, skipping extra run words', () => {
		const diff = [
			{ ...g('speaker_1'), type: 'missed' },
			{ ...g('speaker_1'), type: 'same' },
			{ type: 'extra', run: { w: 'y', start: 0, speaker: 'speaker_1' } },
			{ ...g('speaker_1'), type: 'same' },
			{ ...g('speaker_1'), type: 'missed' },
			{ ...g('speaker_2'), type: 'missed' },
			{ ...g('speaker_2'), type: 'missed' },
		]
		expect(TURN_HEAD).toBe(3)
		expect(turnHeadLoss(diff)).toEqual({ head: { missed: 3, total: 5 }, rest: { missed: 1, total: 1 } })
	})
})

const score = ({ run = 2, golden = 2, pairs, unmatchedRun = [], unmatchedGolden = [], identity = [], diff = [] }) => ({
	count: { run, golden, right: run === golden },
	mapping: { pairs, unmatchedRun, unmatchedGolden },
	identity: { speakers: identity },
	diff,
})

const who = {
	speaker_1: { source: '50', enrolled: true, withheld: false },
	speaker_2: { source: '7', enrolled: false, withheld: true },
}

describe('problems', () => {
	it('says nothing when kind, count and identity are right', () => {
		const s = score({
			pairs: [
				{ run: 'speaker_1', golden: 'speaker_1' },
				{ run: 'speaker_2', golden: 'speaker_2' },
			],
			identity: [{ speaker: 'speaker_1', result: 'right', run: 'speaker_1' }],
		})
		const people = [
			{ speaker: 'speaker_1', entityId: 1, name: '50' },
			{ speaker: 'speaker_2', entityId: 9, name: null },
		]
		expect(problems({ score: s, kind: 'B', expected: 'B', who, people })).toEqual([])
	})

	it('names a split voice by whose words the extra speaker holds, and the withheld speaker given a name', () => {
		const diff = [
			cell('same', 'speaker_1', 'speaker_1'),
			cell('same', 'speaker_1', 'speaker_3'),
			cell('wrong', 'speaker_1', 'speaker_3'),
			cell('same', 'speaker_2', 'speaker_3'),
			cell('extra', null, 'speaker_3'),
			cell('same', 'speaker_2', 'speaker_2'),
		]
		const s = score({
			run: 3,
			pairs: [
				{ run: 'speaker_1', golden: 'speaker_1' },
				{ run: 'speaker_2', golden: 'speaker_2' },
			],
			unmatchedRun: ['speaker_3'],
			identity: [{ speaker: 'speaker_1', result: 'missed', run: 'speaker_1' }],
			diff,
		})
		const people = [
			{ speaker: 'speaker_1', entityId: 4, name: null },
			{ speaker: 'speaker_2', entityId: 1, name: '50' },
		]
		expect(problems({ score: s, kind: 'C', expected: 'B', who, people })).toEqual([
			'kind C, expected B',
			'3 speakers for 2 (1 too many)',
			"extra speaker_3 (4 words, mostly speaker_1's): split",
			'withheld 7 named 50',
			'enrolled 50 left unknown',
		])
	})

	it('names a merged truth speaker by the run speaker that took its words, and a wrong name', () => {
		const diff = [
			cell('same', 'speaker_1', 'speaker_1'),
			cell('same', 'speaker_2', 'speaker_1'),
			cell('missed', 'speaker_2'),
		]
		const s = score({
			run: 1,
			pairs: [{ run: 'speaker_1', golden: 'speaker_1' }],
			unmatchedGolden: ['speaker_2'],
			identity: [{ speaker: 'speaker_1', result: 'wrong', run: 'speaker_1' }],
			diff,
		})
		const people = [{ speaker: 'speaker_1', entityId: 3, name: 'K2' }]
		expect(problems({ score: s, kind: 'B', expected: 'B', who, people })).toEqual([
			'1 speakers for 2 (1 too few)',
			"truth speaker_2 (2 words) has no speaker, its words mostly speaker_1's: merged",
			'enrolled 50 named K2',
		])
	})
})
