import { describe, expect, it } from 'vitest'
import { matchSpeakers, NEW_BELOW, SIM_FLOOR, SIM_MARGIN } from './match.js'

const hit = (entityId, sim) => ({ entityId, sim, samples: 3 })
const one = (hits, opts) => matchSpeakers([{ speaker: 'speaker_1', hits }], opts)[0]
const pick = (results) => results.map(({ speaker, status, entityId }) => [speaker, status, entityId])

describe('matchSpeakers thresholds', () => {
	it('uses the values measured on the test set', () => {
		expect([SIM_FLOOR, SIM_MARGIN, NEW_BELOW]).toEqual([0.6, 0.08, 0.35])
	})

	it('is known at the floor with a clear lead', () => {
		expect(one([hit(1, 0.6), hit(2, 0.5)])).toEqual({
			speaker: 'speaker_1',
			status: 'known',
			entityId: 1,
			sim: 0.6,
			margin: 0.1,
			runnerUp: 2,
		})
	})

	it('is unsure just below the floor, however clear the lead', () => {
		expect(one([hit(1, 0.5999), hit(2, 0.1)])).toMatchObject({ status: 'unsure', entityId: 1, margin: 0.4999 })
		expect(one([hit(1, 0.4)])).toMatchObject({ status: 'unsure', entityId: 1, margin: 0.4 })
	})

	it('is new just below the floor, with no entity', () => {
		expect(one([hit(1, 0.3499), hit(2, 0.1)])).toMatchObject({ status: 'new', entityId: null, sim: 0.3499 })
	})

	it('is known with a lead of exactly the margin', () => {
		expect(one([hit(1, 0.7), hit(2, 0.62)])).toMatchObject({ status: 'known', entityId: 1, margin: 0.08 })
	})

	it('is unsure just short of the margin, keeping the best entity', () => {
		expect(one([hit(1, 0.7), hit(2, 0.6201)])).toMatchObject({
			status: 'unsure',
			entityId: 1,
			margin: 0.0799,
			runnerUp: 2,
		})
	})

	it('is unsure when two entities tie', () => {
		expect(one([hit(1, 0.7), hit(2, 0.7)])).toMatchObject({ status: 'unsure', margin: 0 })
	})

	it('counts the runner-up as 0 with one hit', () => {
		expect(one([hit(4, 0.61)])).toEqual({
			speaker: 'speaker_1',
			status: 'known',
			entityId: 4,
			sim: 0.61,
			margin: 0.61,
			runnerUp: null,
		})
		expect(one([hit(4, 0.2)])).toMatchObject({ status: 'new', entityId: null })
	})

	it('is new with no hits or missing hits', () => {
		const blank = { status: 'new', entityId: null, sim: null, margin: null, runnerUp: null }
		expect(one([])).toEqual({ speaker: 'speaker_1', ...blank })
		expect(matchSpeakers([{ speaker: 'speaker_2' }])).toEqual([{ speaker: 'speaker_2', ...blank }])
	})

	it('keeps the best sim when an entity appears twice in the hits', () => {
		expect(one([hit(1, 0.8), hit(1, 0.6), hit(2, 0.5)])).toMatchObject({ entityId: 1, margin: 0.3, runnerUp: 2 })
	})
})

describe('matchSpeakers one entity per recording', () => {
	it('gives a shared entity to the higher sim; the other is unsure with its next hit as candidate', () => {
		const results = matchSpeakers([
			{ speaker: 'speaker_1', hits: [hit(1, 0.75), hit(2, 0.65)] },
			{ speaker: 'speaker_2', hits: [hit(1, 0.9), hit(3, 0.2)] },
		])
		expect(pick(results)).toEqual([
			['speaker_1', 'unsure', 2],
			['speaker_2', 'known', 1],
		])
		expect(results[0]).toMatchObject({ sim: 0.65, margin: -0.1, runnerUp: 1 })
	})

	it('keeps a speaker whose first choice went to someone else unsure, however far its second leads the rest', () => {
		const [loser, winner] = matchSpeakers([
			{ speaker: 'speaker_1', hits: [hit(1, 0.95), hit(2, 0.9), hit(3, 0.1)] },
			{ speaker: 'speaker_2', hits: [hit(1, 0.99)] },
		])
		expect(winner).toMatchObject({ status: 'known', entityId: 1 })
		expect(loser).toEqual({ speaker: 'speaker_1', status: 'unsure', entityId: 2, sim: 0.9, margin: -0.05, runnerUp: 1 })
	})

	it('drops the loser to new when the next hit is below the floor or there is none', () => {
		expect(
			pick(
				matchSpeakers([
					{ speaker: 'speaker_1', hits: [hit(1, 0.9)] },
					{ speaker: 'speaker_2', hits: [hit(1, 0.8), hit(5, 0.2)] },
					{ speaker: 'speaker_3', hits: [hit(1, 0.7)] },
				]),
			),
		).toEqual([
			['speaker_1', 'known', 1],
			['speaker_2', 'new', null],
			['speaker_3', 'new', null],
		])
	})

	it('judges the loser again against the entities still free', () => {
		const [, second] = matchSpeakers([
			{ speaker: 'speaker_1', hits: [hit(1, 0.9), hit(2, 0.1)] },
			{ speaker: 'speaker_2', hits: [hit(1, 0.8), hit(2, 0.6), hit(3, 0.58)] },
		])
		expect(second).toMatchObject({ status: 'unsure', entityId: 2, sim: 0.6, margin: -0.2, runnerUp: 1 })
	})

	it('an unsure speaker does not push a known speaker off its entity', () => {
		expect(
			pick(
				matchSpeakers([
					{ speaker: 'speaker_1', hits: [hit(1, 0.7), hit(2, 0.69)] },
					{ speaker: 'speaker_2', hits: [hit(1, 0.6), hit(3, 0.5)] },
				]),
			),
		).toEqual([
			['speaker_1', 'unsure', 2],
			['speaker_2', 'known', 1],
		])
	})

	it('a rival held by another speaker still counts against the lead, whatever that speaker scores', () => {
		for (const other of [0.88, 0.91]) {
			const [a, b] = matchSpeakers([
				{ speaker: 'speaker_1', hits: [hit(1, 0.9), hit(2, 0.87)] },
				{ speaker: 'speaker_2', hits: [hit(2, other)] },
			])
			expect(a).toEqual({ speaker: 'speaker_1', status: 'unsure', entityId: 1, sim: 0.9, margin: 0.03, runnerUp: 2 })
			expect(b).toMatchObject({ status: 'known', entityId: 2, sim: other })
		}
	})

	it('lets two unsure speakers name the same candidate', () => {
		const results = matchSpeakers([
			{ speaker: 'speaker_1', hits: [hit(1, 0.7), hit(2, 0.68)] },
			{ speaker: 'speaker_2', hits: [hit(1, 0.6), hit(2, 0.58)] },
		])
		expect(pick(results)).toEqual([
			['speaker_1', 'unsure', 1],
			['speaker_2', 'unsure', 1],
		])
		expect(results.map((r) => r.runnerUp)).toEqual([2, 2])
	})

	it('does not settle a chain of close rivals: only its end, with no rival, is known', () => {
		expect(
			pick(
				matchSpeakers([
					{ speaker: 'speaker_1', hits: [hit('a', 0.9), hit('b', 0.88)] },
					{ speaker: 'speaker_2', hits: [hit('b', 0.89), hit('c', 0.87)] },
					{ speaker: 'speaker_3', hits: [hit('c', 0.8)] },
				]),
			),
		).toEqual([
			['speaker_1', 'unsure', 'a'],
			['speaker_2', 'unsure', 'b'],
			['speaker_3', 'known', 'c'],
		])
	})

	it('leaves a chain of four unsure but for its end, each naming its held rival', () => {
		const results = matchSpeakers([
			{ speaker: 'speaker_1', hits: [hit('a', 0.9), hit('b', 0.88)] },
			{ speaker: 'speaker_2', hits: [hit('b', 0.89), hit('c', 0.87)] },
			{ speaker: 'speaker_3', hits: [hit('c', 0.8), hit('d', 0.78)] },
			{ speaker: 'speaker_4', hits: [hit('d', 0.7)] },
		])
		expect(pick(results)).toEqual([
			['speaker_1', 'unsure', 'a'],
			['speaker_2', 'unsure', 'b'],
			['speaker_3', 'unsure', 'c'],
			['speaker_4', 'known', 'd'],
		])
		expect(results.map((r) => r.runnerUp)).toEqual(['b', 'c', 'd', null])
	})

	it('leaves the end of a broken chain unsure', () => {
		expect(
			pick(
				matchSpeakers([
					{ speaker: 'speaker_1', hits: [hit('a', 0.9), hit('b', 0.88)] },
					{ speaker: 'speaker_2', hits: [hit('b', 0.89), hit('c', 0.87)] },
					{ speaker: 'speaker_3', hits: [hit('c', 0.8), hit('d', 0.78)] },
				]),
			),
		).toEqual([
			['speaker_1', 'unsure', 'a'],
			['speaker_2', 'unsure', 'b'],
			['speaker_3', 'unsure', 'c'],
		])
	})

	it('a new speaker does not hold the entity it fell short on', () => {
		expect(
			pick(
				matchSpeakers([
					{ speaker: 'speaker_1', hits: [hit(1, 0.3)] },
					{ speaker: 'speaker_2', hits: [hit(1, 0.29)] },
				]),
			),
		).toEqual([
			['speaker_1', 'new', null],
			['speaker_2', 'new', null],
		])
	})

	it('settles three speakers with crossing preferences', () => {
		expect(
			pick(
				matchSpeakers([
					{ speaker: 'speaker_1', hits: [hit('a', 0.8), hit('b', 0.7), hit('c', 0.3)] },
					{ speaker: 'speaker_2', hits: [hit('a', 0.85), hit('b', 0.6)] },
					{ speaker: 'speaker_3', hits: [hit('b', 0.75), hit('a', 0.4), hit('c', 0.5)] },
				]),
			),
		).toEqual([
			['speaker_1', 'new', null],
			['speaker_2', 'known', 'a'],
			['speaker_3', 'known', 'b'],
		])
	})

	it('settles four speakers with crossing preferences', () => {
		const results = matchSpeakers([
			{ speaker: 'speaker_1', hits: [hit('d', 0.9), hit('a', 0.8)] },
			{ speaker: 'speaker_2', hits: [hit('d', 0.95), hit('c', 0.5)] },
			{ speaker: 'speaker_3', hits: [hit('a', 0.85), hit('b', 0.6), hit('c', 0.55)] },
			{ speaker: 'speaker_4', hits: [hit('b', 0.6), hit('c', 0.7)] },
		])
		expect(pick(results)).toEqual([
			['speaker_1', 'new', null],
			['speaker_2', 'known', 'd'],
			['speaker_3', 'known', 'a'],
			['speaker_4', 'known', 'c'],
		])
	})
})

describe('matchSpeakers options and stability', () => {
	it('allowed hides a better hit from someone outside the list', () => {
		expect(one([hit(9, 0.9), hit(2, 0.7), hit(3, 0.5)], { allowed: [2, 3] })).toEqual({
			speaker: 'speaker_1',
			status: 'known',
			entityId: 2,
			sim: 0.7,
			margin: 0.2,
			runnerUp: 3,
		})
		expect(one([hit(9, 0.9)], { allowed: [2] })).toMatchObject({ status: 'new', sim: null })
	})

	it('settles an exact tie by speaker order, the same way every time', () => {
		const speakers = [
			{ speaker: 'speaker_1', hits: [hit(1, 0.7), hit(2, 0.6)] },
			{ speaker: 'speaker_2', hits: [hit(1, 0.7), hit(3, 0.6)] },
		]
		const first = matchSpeakers(speakers)
		expect(pick(first)).toEqual([
			['speaker_1', 'known', 1],
			['speaker_2', 'unsure', 3],
		])
		expect(matchSpeakers(speakers)).toEqual(first)
	})

	it('does not change its input', () => {
		const speakers = [
			{ speaker: 'speaker_1', hits: [hit(2, 0.5), hit(1, 0.6), hit(1, 0.4)] },
			{ speaker: 'speaker_2', hits: [hit(1, 0.9)] },
		]
		const copy = structuredClone(speakers)
		matchSpeakers(speakers, { allowed: [1, 2] })
		expect(speakers).toEqual(copy)
	})
})
