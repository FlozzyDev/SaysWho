import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DIMENSIONS, openBank } from '../bank.js'
import { keepRun } from '../data.js'
import { SIM_FLOOR } from '../match.js'
import { openStore } from '../store.js'
import { embedSpeaker, identifySpeakers, SAVE_MIN_SECONDS, SAVE_MIN_SIM } from './identify.js'

const voice = (...values) => [...values, ...new Array(DIMENSIONS - values.length).fill(0)]
const ANN = voice(1, 0.2)
const BO = voice(0, 1)
const STRANGER = voice(0, 0, 0, 1)
const OTHER = voice(0, 0, 0, 0, 1)

// voices: [[vector, seconds], ...], one per speaker in order of first appearance.
function recording(sha, voices, { turns = [], overlaps = [] } = {}) {
	const speakers = voices.map((_, i) => ({ id: `speaker_${i + 1}` }))
	const tracks = Object.fromEntries(speakers.map((s) => [s.id, `audio/${sha}/tracks/${s.id}.wav`]))
	const byPath = Object.fromEntries(voices.map(([vector, seconds], i) => [tracks[speakers[i].id], { vector, seconds }]))
	const calls = []
	const engine = {
		calls,
		embed: async (path, exclude) => {
			calls.push({ path, exclude })
			return byPath[path]
		},
	}
	const run = {
		sha256: sha,
		config: { transcript: 'fusion' },
		report: { narrowband: false },
		kind: voices.length === 1 ? 'A' : 'B',
		duration: 60,
		speakers,
		tracks,
		overlaps,
		turns,
	}
	return { run, engine }
}

async function voicesOf(run, engine) {
	const out = []
	for (const { id } of run.speakers) out.push({ speaker: id, ...(await embedSpeaker(engine, run, id)) })
	return out
}

describe('identifySpeakers', () => {
	let dir
	let store
	let bank
	beforeEach(async () => {
		dir = await mkdtemp(join(tmpdir(), 'identify-'))
		store = openStore(join(dir, 'pipeline.db'))
		bank = openBank(store.db)
	})
	afterEach(async () => {
		store.close()
		await rm(dir, { recursive: true, force: true })
	})

	const enrol = (name, vector) => {
		const id = bank.createEntity(name)
		bank.addSample(id, vector, { seconds: 20, origin: 'enrolled' })
		return id
	}

	async function processed(sha, voices, { hints, ...extra } = {}) {
		const { run, engine } = recording(sha, voices, extra)
		const out = await identifySpeakers(run, { bank, hints, voices: await voicesOf(run, engine) })
		const runId = keepRun(store, bank, { ...run, ...out }, `${sha}.wav`)
		return { ...out, runId, engine }
	}

	const samplesOf = (entityId) =>
		store.db.prepare('select * from voice_samples where entity_id = ? order by id').all(entityId)

	it('names a known voice and adds a sample to that person', async () => {
		const ann = enrol('Ann', ANN)
		const { people } = await processed('r1', [[voice(1, 0.1), 10]])
		expect(people).toEqual([
			expect.objectContaining({
				speaker: 'speaker_1',
				entityId: ann,
				label: 'Ann',
				status: 'known',
				rule: 'voice',
				saved: true,
				seconds: 10,
				candidate: null,
			}),
		])
		expect(people[0].sim).toBeGreaterThan(0.98)
		expect(bank.entity(ann).samples).toBe(2)
	})

	it('names a voice matched below SAVE_MIN_SIM but adds no sample to that person', async () => {
		const ann = enrol('Ann', ANN)
		const { people } = await processed('r1', [[voice(1, 1.2), 20]])
		expect(people[0]).toMatchObject({ entityId: ann, status: 'known', rule: 'voice', saved: false })
		expect(people[0].sim).toBeGreaterThan(SIM_FLOOR)
		expect(people[0].sim).toBeLessThan(SAVE_MIN_SIM)
		expect(bank.entity(ann).samples).toBe(1)
	})

	it('gives a new voice one unnamed entity and one sample stored with the run', async () => {
		const { people, runId } = await processed('r1', [[STRANGER, 10]])
		const [only] = bank.entities()
		expect(bank.entities()).toHaveLength(1)
		expect(only.name).toBeNull()
		expect(people[0]).toMatchObject({ entityId: only.id, label: `Unknown ${only.id}`, status: 'new', saved: true })
		expect(samplesOf(only.id)).toEqual([
			expect.objectContaining({ sha256: 'r1', run_id: runId, speaker: 'speaker_1', seconds: 10, origin: 'pipeline' }),
		])
	})

	it('matches the same stranger in a second recording without making a second entity', async () => {
		const first = await processed('r1', [[STRANGER, 10]])
		const second = await processed('r2', [[STRANGER, 12]])
		expect(second.people[0]).toMatchObject({
			entityId: first.people[0].entityId,
			label: first.people[0].label,
			status: 'known',
			rule: 'voice',
		})
		expect(bank.entities()).toHaveLength(1)
		expect(samplesOf(first.people[0].entityId).map((s) => s.sha256)).toEqual(['r1', 'r2'])
	})

	it('labels a voice with too little speech but saves nothing', async () => {
		const { people } = await processed('r1', [[STRANGER, SAVE_MIN_SECONDS - 0.1]])
		const [only] = bank.entities()
		expect(people[0]).toMatchObject({ entityId: only.id, label: `Unknown ${only.id}`, status: 'new', saved: false })
		expect(only.samples).toBe(0)
	})

	it('holds the recording out of its own search, so a second pass neither matches itself nor duplicates samples', async () => {
		const ann = enrol('Ann', ANN)
		const voices = [
			[voice(1, 0.1), 10],
			[STRANGER, 10],
			[OTHER, 3],
		]
		const first = await processed('r1', voices)
		const second = await processed('r1', voices)

		expect(second.people[0]).toMatchObject({ entityId: ann, status: 'known', rule: 'voice' })
		expect(second.people[0].sim).toBeCloseTo(first.people[0].sim, 6)
		expect(second.people[0].sim).toBeLessThan(0.999)
		for (const [i, rule] of [
			[1, 'same recording'],
			[2, 'earlier run'],
		]) {
			expect(second.people[i]).toMatchObject({
				entityId: first.people[i].entityId,
				label: first.people[i].label,
				status: 'known',
				rule,
				sim: null,
			})
		}
		expect(second.people.map((p) => p.saved)).toEqual([true, true, false])
		expect(bank.entities()).toHaveLength(3)
		expect(bank.entities().map((e) => e.samples)).toEqual([2, 1, 0])
		expect(samplesOf(first.people[1].entityId)[0].run_id).toBe(second.runId)
	})

	it('embeds each track without the overlaps that include its speaker, and none for kind A', async () => {
		const overlaps = [
			{ start: 1, end: 2, speakers: ['speaker_1', 'speaker_2'] },
			{ start: 5, end: 6, speakers: ['speaker_2', 'speaker_3'] },
		]
		const { engine } = await processed(
			'r1',
			[
				[ANN, 10],
				[BO, 10],
				[STRANGER, 10],
			],
			{ overlaps },
		)
		expect(engine.calls).toEqual([
			{ path: 'audio/r1/tracks/speaker_1.wav', exclude: [{ start: 1, end: 2 }] },
			{
				path: 'audio/r1/tracks/speaker_2.wav',
				exclude: [
					{ start: 1, end: 2 },
					{ start: 5, end: 6 },
				],
			},
			{ path: 'audio/r1/tracks/speaker_3.wav', exclude: [{ start: 5, end: 6 }] },
		])
		const solo = await processed('r2', [[ANN, 10]], { overlaps })
		expect(solo.engine.calls).toEqual([{ path: 'audio/r2/tracks/speaker_1.wav', exclude: [] }])
	})

	describe('a second run of the same recording', () => {
		it('adds no sample when it carries over a speaker an earlier run named without one', async () => {
			const ann = enrol('Ann', ANN)
			const first = await processed('r1', [[voice(1, 1.2), 20]])
			expect(first.people[0]).toMatchObject({ entityId: ann, status: 'known', saved: false })
			const second = await processed('r1', [[STRANGER, 20]])
			expect(second.people[0]).toMatchObject({ entityId: ann, status: 'known', rule: 'earlier run', saved: false })
			expect(bank.entity(ann).samples).toBe(1)
		})

		it('follows the voice, not the speaker id, when the speakers come out swapped', async () => {
			const first = await processed('r1', [
				[STRANGER, 10],
				[OTHER, 10],
			])
			const second = await processed('r1', [
				[OTHER, 10],
				[STRANGER, 10],
			])
			expect(second.people.map((p) => [p.entityId, p.rule])).toEqual([
				[first.people[1].entityId, 'same recording'],
				[first.people[0].entityId, 'same recording'],
			])
			expect(second.people[0].note).toBe('sim 1.00 to its sample from an earlier run')
			expect(bank.entities().map((e) => e.samples)).toEqual([1, 1])
		})

		it('does not go by speaker id when the speaker count changed', async () => {
			const first = await processed('r1', [
				[STRANGER, 10],
				[OTHER, 3],
			])
			const second = await processed('r1', [
				[STRANGER, 10],
				[voice(0, 0, 1), 3],
				[OTHER, 3],
			])
			expect(second.people[0].entityId).toBe(first.people[0].entityId)
			expect(second.people[1]).toMatchObject({ status: 'new', rule: null })
			expect(second.people[1].entityId).not.toBe(first.people[1].entityId)
			expect(second.people[2]).toMatchObject({ status: 'new' })
			expect(bank.entities()).toHaveLength(4)
		})

		it('does not give a short stranger by id an entity that has a sample from this recording', async () => {
			const first = await processed('r1', [
				[STRANGER, 10],
				[OTHER, 10],
			])
			const second = await processed('r1', [
				[STRANGER, 10],
				[voice(0, 0, 1), 3],
			])
			expect(second.people[1]).toMatchObject({ status: 'new' })
			expect(second.people[1].entityId).not.toBe(first.people[1].entityId)
		})

		it('finds an entity merged since through the moved sample', async () => {
			const ann = enrol('Ann', ANN)
			const first = await processed('r1', [[STRANGER, 10]])
			bank.merge(first.people[0].entityId, ann)
			const second = await processed('r1', [[STRANGER, 10]])
			expect(second.people[0]).toMatchObject({ entityId: ann, label: 'Ann', rule: 'same recording' })
			expect(bank.entities()).toHaveLength(1)
			expect(bank.entity(ann).samples).toBe(2)
		})

		it('gives a new entity when the earlier one was deleted', async () => {
			const first = await processed('r1', [[STRANGER, 3]])
			bank.deleteEntity(first.people[0].entityId)
			const second = await processed('r1', [[STRANGER, 3]])
			expect(second.people[0]).toMatchObject({ status: 'new', rule: null })
			expect(bank.entities()).toHaveLength(1)
		})
	})

	describe('hints', () => {
		it('limits the choice to the people named, found by name in any case', async () => {
			const ann = enrol('Ann', ANN)
			enrol('Bo', BO)
			enrol('Cy', voice(1, 0.12))
			const { people } = await processed('r1', [[voice(1, 0.13), 10]], { hints: { people: ['ann', 'Bo'] } })
			expect(people[0]).toMatchObject({ entityId: ann, label: 'Ann', status: 'known' })
			expect(bank.entities()).toHaveLength(3)
		})

		it('holds a voice match among the hinted people to SAVE_MIN_SIM', async () => {
			const ann = enrol('Ann', ANN)
			enrol('Bo', voice(0, 0, 1))
			const { people } = await processed('r1', [[voice(1, 1.2), 20]], { hints: { people: ['Ann', 'Bo'] } })
			expect(people[0]).toMatchObject({ entityId: ann, status: 'known', rule: 'voice', saved: false })
			expect(bank.entity(ann).samples).toBe(1)
		})

		it('gives the first speaker to the hinted person, who gains a sample though they had none', async () => {
			const { people } = await processed(
				'r1',
				[
					[STRANGER, 10],
					[OTHER, 10],
				],
				{ hints: { people: ['Dee Park'], first: 'Dee Park' } },
			)
			const dee = bank.byName('Dee Park')
			expect(people[0]).toMatchObject({ entityId: dee.id, label: 'Dee Park', rule: 'first_speaker', saved: true })
			expect(people[1]).toMatchObject({ status: 'new' })
			expect(dee.samples).toBe(1)
		})

		it('deletes the entities it made for hinted names that no speaker got', async () => {
			const ann = enrol('Ann', ANN)
			const { people } = await processed('r1', [[voice(1, 0.1), 10]], {
				hints: { people: ['Ann', 'Zed Typo', 'Bo Chen'], first: 'Ann' },
			})
			expect(people[0].entityId).toBe(ann)
			expect(bank.entities().map((e) => e.name)).toEqual(['Ann'])
		})

		it('gives the last hinted person left to the last speaker left', async () => {
			const ann = enrol('Ann', ANN)
			const { people } = await processed(
				'r1',
				[
					[STRANGER, 10],
					[voice(1, 0.1), 10],
				],
				{ hints: { people: ['Ann', 'Dee'] } },
			)
			const dee = bank.byName('Dee')
			expect(people.map((p) => [p.entityId, p.rule])).toEqual([
				[dee.id, 'last one left'],
				[ann, 'voice'],
			])
			expect(dee.samples).toBe(1)
		})
	})

	it('gives an unsure speaker a new entity, keeps the candidate and saves nothing', async () => {
		const ann = enrol('Ann', voice(1, 0))
		const bo = enrol('Bo', voice(1, 0.1))
		const { people } = await processed('r1', [[voice(1, 0.05), 20]])
		const fresh = bank.entities().find((e) => e.id !== ann && e.id !== bo)
		expect(people[0]).toMatchObject({ entityId: fresh.id, status: 'unsure', saved: false })
		expect([ann, bo]).toContain(people[0].candidate)
		expect(bank.entities().map((e) => e.samples)).toEqual([1, 1, 0])
	})

	it('stores a heard name as an open suggestion and never applies it', async () => {
		const turns = [{ speaker: 'speaker_1', start: 0.5, end: 2, text: 'Hi, this is Gus from upstairs' }]
		const { people, suggestions, runId } = await processed('r1', [[STRANGER, 10]], { turns })
		expect(suggestions).toEqual([
			{
				speaker: 'speaker_1',
				entityId: people[0].entityId,
				name: 'Gus',
				source: 'self_intro',
				evidence: 'Hi, this is Gus from upstairs',
			},
		])
		expect(store.db.prepare('select run_id, name, source, state from suggestions').all()).toEqual([
			{ run_id: runId, name: 'Gus', source: 'self_intro', state: 'open' },
		])
		expect(bank.entity(people[0].entityId).name).toBeNull()
		expect(people[0].label).toBe(`Unknown ${people[0].entityId}`)
	})

	it('saves the run, its speakers and its samples all or nothing', async () => {
		const { run, engine } = recording('r1', [[STRANGER, 10]])
		const out = await identifySpeakers(run, { bank, voices: await voicesOf(run, engine) })
		const bad = { ...run, ...out, people: [{ ...out.people[0], status: 'maybe' }] }
		expect(() => keepRun(store, bank, bad, 'r1.wav')).toThrow(/CHECK/)
		expect(store.runs('r1')).toEqual([])
		expect(bank.earlierSpeakers('r1')).toEqual([])
		expect(bank.entity(out.people[0].entityId).samples).toBe(0)

		const runId = keepRun(store, bank, { ...run, ...out }, 'r1.wav')
		expect(bank.runSpeakers(runId)).toEqual([
			{
				speaker: 'speaker_1',
				entityId: out.people[0].entityId,
				label: out.people[0].label,
				status: 'new',
				sim: null,
				margin: null,
				rule: null,
				trail: out.people[0].trail,
			},
		])
		expect(store.run(runId).result.samples).toBeUndefined()
	})
})
