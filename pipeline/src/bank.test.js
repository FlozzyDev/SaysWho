import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import * as sqliteVec from 'sqlite-vec'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DIMENSIONS, label, MAX_SAMPLES, openBank, peopleOf } from './bank.js'
import { openStore } from './store.js'

const voice = (...values) => [...values, ...new Array(DIMENSIONS - values.length).fill(0)]
const meta = (extra = {}) => ({ seconds: 10, origin: 'pipeline', ...extra })

describe('sqlite-vec under better-sqlite3', () => {
	it('needs BigInt for integer columns and finds the nearest vector', () => {
		const db = new Database(':memory:')
		sqliteVec.load(db)
		db.exec('create virtual table v using vec0 (id integer primary key, embedding float[2] distance_metric=cosine)')
		const insert = db.prepare('insert into v (id, embedding) values (?, ?)')
		expect(() => insert.run(1, new Float32Array([1, 0]))).toThrow(/integers/)
		insert.run(1n, new Float32Array([1, 0]))
		insert.run(2n, new Float32Array([0, 1]))
		const hit = db
			.prepare('select id, distance from v where embedding match ? and k = 1')
			.get(new Float32Array([0.8, 0.6]))
		expect(hit.id).toBe(1)
		expect(hit.distance).toBeCloseTo(0.2, 5)
		db.close()
	})
})

describe('bank', () => {
	let dir
	let file
	let store
	let bank
	beforeEach(async () => {
		dir = await mkdtemp(join(tmpdir(), 'bank-'))
		file = join(dir, 'pipeline.db')
		store = openStore(file)
		bank = openBank(store.db)
	})
	afterEach(async () => {
		store.close()
		await rm(dir, { recursive: true, force: true })
	})

	const shas = (entityId) =>
		store.db.prepare('select sha256 from voice_samples where entity_id = ? order by id').pluck().all(entityId)
	const vectorCount = () => store.db.prepare('select count(*) from voice_vectors').pluck().get()

	it('creates entities and labels the unnamed ones by id', () => {
		const ada = bank.createEntity('Ada')
		const stranger = bank.createEntity()
		expect(bank.entity(ada)).toMatchObject({ id: ada, name: 'Ada', samples: 0 })
		expect(label(bank.entity(ada))).toBe('Ada')
		expect(label(bank.entity(stranger))).toBe(`Unknown ${stranger}`)
		expect(bank.entity(999)).toBeUndefined()
	})

	it('counts samples per entity', () => {
		const ada = bank.createEntity('Ada')
		const ben = bank.createEntity('Ben')
		bank.addSample(ada, voice(1), meta({ sha256: 'r1' }))
		bank.addSample(ada, voice(1), meta({ sha256: 'r2' }))
		bank.addSample(ben, voice(0, 1), meta({ sha256: 'r1' }))
		expect(bank.entities().map((e) => [e.name, e.samples])).toEqual([
			['Ada', 2],
			['Ben', 1],
		])
	})

	it('orders hits best first with sim = 1 - cosine distance', () => {
		const ada = bank.createEntity('Ada')
		const ben = bank.createEntity('Ben')
		const cal = bank.createEntity()
		bank.addSample(ada, voice(0.6, 0.8), meta())
		bank.addSample(ben, voice(1), meta())
		bank.addSample(cal, voice(0, 0, 1), meta())
		const hits = bank.search(voice(1))
		expect(hits.map((h) => h.entityId)).toEqual([ben, ada, cal])
		expect(hits[0]).toMatchObject({ name: 'Ben', samples: 1 })
		expect(hits[0].sim).toBeCloseTo(1, 5)
		expect(hits[1].sim).toBeCloseTo(0.6, 5)
		expect(hits[2].sim).toBeCloseTo(0, 5)
		expect(hits[2].name).toBeNull()
	})

	it('keeps only the best similarity for each entity', () => {
		const ada = bank.createEntity('Ada')
		const ben = bank.createEntity('Ben')
		bank.addSample(ada, voice(0, 1), meta({ sha256: 'r1' }))
		bank.addSample(ada, voice(0.8, 0.6), meta({ sha256: 'r2' }))
		bank.addSample(ada, voice(0.6, 0.8), meta({ sha256: 'r3' }))
		bank.addSample(ben, voice(Math.SQRT1_2, Math.SQRT1_2), meta({ sha256: 'r1' }))
		const hits = bank.search(voice(1))
		expect(hits).toHaveLength(2)
		expect(hits[0]).toMatchObject({ entityId: ada, samples: 3 })
		expect(hits[0].sim).toBeCloseTo(0.8, 5)
		expect(hits[1].entityId).toBe(ben)
		expect(hits[1].sim).toBeCloseTo(Math.SQRT1_2, 5)
	})

	it('leaves out samples from the recording under test', () => {
		const ada = bank.createEntity('Ada')
		const ben = bank.createEntity('Ben')
		bank.addSample(ada, voice(1), meta({ sha256: 'held' }))
		bank.addSample(ada, voice(0.6, 0.8), meta({ sha256: 'other' }))
		bank.addSample(ben, voice(1), meta({ sha256: 'held' }))
		const hits = bank.search(voice(1), { exclude: 'held' })
		expect(hits).toHaveLength(1)
		expect(hits[0]).toMatchObject({ entityId: ada, samples: 2 })
		expect(hits[0].sim).toBeCloseTo(0.6, 5)
	})

	it('filters the held-out recording before taking the nearest k', () => {
		const near = [1, 2, 3, 4].map((n) => bank.createEntity(`Near ${n}`))
		for (const id of near) bank.addSample(id, voice(1, 0.01 * id), meta({ sha256: 'held' }))
		const far = bank.createEntity('Far')
		bank.addSample(far, voice(0.6, 0.8), meta({ sha256: 'other' }))
		const hits = bank.search(voice(1), { exclude: 'held', k: 3 })
		expect(hits.map((h) => h.entityId)).toEqual([far])
		expect(hits[0].sim).toBeCloseTo(0.6, 5)
	})

	it('replaces the sample from the same recording but keeps every enrolled clip', () => {
		const ada = bank.createEntity('Ada')
		bank.addSample(ada, voice(0, 1), meta({ sha256: 'r1' }))
		const second = bank.addSample(ada, voice(1), meta({ sha256: 'r1', speaker: 'speaker_2' }))
		bank.addSample(ada, voice(0, 0, 1), meta({ origin: 'enrolled' }))
		bank.addSample(ada, voice(0, 0, 0, 1), meta({ origin: 'enrolled' }))
		expect(shas(ada)).toEqual(['r1', '', ''])
		expect(store.db.prepare('select id, speaker from voice_samples where sha256 = ?').get('r1')).toEqual({
			id: second,
			speaker: 'speaker_2',
		})
		expect(bank.search(voice(0, 1))[0].sim).toBeCloseTo(0, 5)
		expect(vectorCount()).toBe(3)
	})

	it('drops the oldest pipeline sample past the cap, then confirmed, then enrolled', () => {
		const ada = bank.createEntity('Ada')
		const add = (origin, n) => bank.addSample(ada, voice(1), meta({ origin, sha256: `${origin}${n}` }))
		add('enrolled', 1)
		add('confirmed', 1)
		for (let n = 1; n <= MAX_SAMPLES - 2; n++) add('pipeline', n)
		expect(bank.entity(ada).samples).toBe(MAX_SAMPLES)

		add('confirmed', 2)
		expect(bank.entity(ada).samples).toBe(MAX_SAMPLES)
		expect(shas(ada)).not.toContain('pipeline1')
		expect(shas(ada)).toContain('pipeline2')

		for (let n = 3; n < MAX_SAMPLES; n++) add('confirmed', n)
		expect(shas(ada).filter((s) => s.startsWith('pipeline'))).toEqual([])

		add('enrolled', 2)
		expect(shas(ada)).not.toContain('confirmed1')
		expect(shas(ada)).toContain('enrolled1')
		expect(bank.entity(ada).samples).toBe(MAX_SAMPLES)
		expect(vectorCount()).toBe(MAX_SAMPLES)
	})

	it('merges one entity into another, keeping one sample per recording', () => {
		const ada = bank.createEntity('Ada')
		const stranger = bank.createEntity()
		bank.addSample(ada, voice(1), meta({ sha256: 'r1' }))
		bank.addSample(stranger, voice(0, 1), meta({ sha256: 'r2' }))
		bank.addSample(stranger, voice(0, 0, 1), meta({ sha256: 'r1' }))
		bank.merge(stranger, ada)
		expect(bank.entity(stranger)).toBeUndefined()
		expect(shas(ada)).toEqual(['r2', 'r1'])
		expect(bank.search(voice(0, 0, 1))).toEqual([{ entityId: ada, name: 'Ada', sim: expect.closeTo(1, 5), samples: 2 }])
		expect(vectorCount()).toBe(2)
	})

	it('applies the cap after a merge', () => {
		const ada = bank.createEntity('Ada')
		const stranger = bank.createEntity()
		for (let n = 1; n <= MAX_SAMPLES; n++) bank.addSample(ada, voice(1), meta({ sha256: `a${n}` }))
		bank.addSample(stranger, voice(0, 1), meta({ sha256: 'b1', origin: 'confirmed' }))
		bank.merge(stranger, ada)
		expect(bank.entity(ada).samples).toBe(MAX_SAMPLES)
		expect(shas(ada)).not.toContain('a1')
		expect(shas(ada)).toContain('b1')
	})

	it('deletes an entity with all its samples and vectors', () => {
		const ada = bank.createEntity('Ada')
		const ben = bank.createEntity('Ben')
		bank.addSample(ada, voice(1), meta({ sha256: 'r1' }))
		bank.addSample(ada, voice(0, 1), meta({ sha256: 'r2' }))
		bank.addSample(ben, voice(0, 0, 1), meta({ sha256: 'r1' }))
		bank.deleteEntity(ada)
		expect(bank.entity(ada)).toBeUndefined()
		expect(shas(ada)).toEqual([])
		expect(vectorCount()).toBe(1)
		expect(bank.search(voice(1)).map((h) => h.entityId)).toEqual([ben])
	})

	it('renames an entity', () => {
		const stranger = bank.createEntity()
		bank.rename(stranger, 'Cora')
		expect(label(bank.entity(stranger))).toBe('Cora')
	})

	it('keeps everything when the file is opened again', () => {
		const ada = bank.createEntity('Ada')
		bank.addSample(ada, voice(1), meta({ sha256: 'r1', runId: 4, speaker: 'speaker_1', narrowband: true }))
		store.close()
		store = openStore(file)
		bank = openBank(store.db)
		expect(bank.entities()).toEqual([expect.objectContaining({ id: ada, name: 'Ada', samples: 1 })])
		expect(bank.search(voice(1))[0]).toMatchObject({ entityId: ada, samples: 1 })
		expect(store.db.prepare('select run_id, speaker, seconds, narrowband, origin from voice_samples').get()).toEqual({
			run_id: 4,
			speaker: 'speaker_1',
			seconds: 10,
			narrowband: 1,
			origin: 'pipeline',
		})
	})

	it('refuses a vector of the wrong length', () => {
		const ada = bank.createEntity('Ada')
		expect(() => bank.addSample(ada, [1, 0, 0], meta())).toThrow('a voice vector has 192 values, got 3')
		expect(() => bank.search(new Array(193).fill(0))).toThrow('a voice vector has 192 values, got 193')
		expect(bank.entity(ada).samples).toBe(0)
	})

	describe('similarity', () => {
		it('is the best match among the entity samples', () => {
			const ada = bank.createEntity('Ada')
			bank.addSample(ada, voice(0, 1), meta({ sha256: 'a' }))
			bank.addSample(ada, voice(0.6, 0.8), meta({ sha256: 'b' }))
			expect(bank.similarity(ada, voice(1))).toBeCloseTo(0.6, 5)
		})

		it('is null when the entity has no samples', () => {
			const ada = bank.createEntity('Ada')
			bank.addSample(bank.createEntity('Bo'), voice(1), meta())
			expect(bank.similarity(ada, voice(1))).toBeNull()
		})

		it('leaves out the given recording', () => {
			const ada = bank.createEntity('Ada')
			bank.addSample(ada, voice(1), meta({ sha256: 'a' }))
			bank.addSample(ada, voice(0.6, 0.8), meta({ sha256: 'b' }))
			expect(bank.similarity(ada, voice(1), { exclude: 'a' })).toBeCloseTo(0.6, 5)
			expect(bank.similarity(ada, voice(1), { exclude: 'b' })).toBeCloseTo(1, 5)
			const solo = bank.createEntity('Solo')
			bank.addSample(solo, voice(1), meta({ sha256: 'a' }))
			expect(bank.similarity(solo, voice(1), { exclude: 'a' })).toBeNull()
		})

		it('is not pushed out by many nearer samples of other entities', () => {
			const ada = bank.createEntity('Ada')
			bank.addSample(ada, voice(0, 1), meta({ sha256: 'ada' }))
			for (let i = 0; i < 60; i++) {
				bank.addSample(bank.createEntity(`Other ${i}`), voice(1, i / 1000), meta({ sha256: `o${i}` }))
			}
			expect(bank.similarity(ada, voice(1))).toBeCloseTo(0, 5)
		})
	})

	describe('run speakers', () => {
		const person = (speaker, entityId, extra = {}) => ({
			speaker,
			entityId,
			status: 'new',
			sim: null,
			margin: null,
			rule: null,
			trail: [],
			...extra,
		})
		const suggestionEntities = () => store.db.prepare('select entity_id from suggestions order by id').pluck().all()

		it('keeps who spoke in each run and gives back the newest run of a recording', () => {
			const ada = bank.createEntity('Ada')
			const stranger = bank.createEntity()
			bank.saveSpeakers(1, 'r1', [person('speaker_1', stranger)])
			bank.saveSpeakers(2, 'r1', [person('speaker_1', ada, { status: 'known', sim: 0.9, rule: 'voice' })])
			bank.saveSpeakers(3, 'r2', [person('speaker_1', stranger)])
			expect(bank.earlierSpeakers('r1')).toEqual([
				{
					speaker: 'speaker_1',
					entityId: ada,
					label: 'Ada',
					status: 'known',
					sim: 0.9,
					margin: null,
					rule: 'voice',
					trail: [],
				},
			])
			expect(bank.earlierSpeakers('none')).toEqual([])
		})

		it('moves run speakers and suggestions to the entity merged into', () => {
			const ada = bank.createEntity('Ada')
			const stranger = bank.createEntity()
			const suggestion = { speaker: 'speaker_2', entityId: stranger, name: 'Gus', source: 'self_intro', evidence: 'x' }
			bank.saveSpeakers(1, 'r1', [person('speaker_1', ada), person('speaker_2', stranger)], [suggestion])
			bank.merge(stranger, ada)
			expect(bank.runSpeakers(1).map((p) => [p.entityId, p.label])).toEqual([
				[ada, 'Ada'],
				[ada, 'Ada'],
			])
			expect(suggestionEntities()).toEqual([ada])
		})

		it("gives a run's people with the entity name, null when unnamed or gone", () => {
			const ada = bank.createEntity('Ada')
			const stranger = bank.createEntity()
			bank.saveSpeakers(1, 'r1', [person('speaker_1', ada), person('speaker_2', stranger), person('speaker_3', null)])
			expect(peopleOf(bank, 1)).toEqual([
				{ speaker: 'speaker_1', entityId: ada, name: 'Ada' },
				{ speaker: 'speaker_2', entityId: stranger, name: null },
				{ speaker: 'speaker_3', entityId: null, name: null },
			])
		})

		it('keeps the rows of a deleted entity without it, labelled by speaker', () => {
			const stranger = bank.createEntity()
			const suggestion = { speaker: 'speaker_2', entityId: stranger, name: 'Gus', source: 'self_intro', evidence: 'x' }
			bank.saveSpeakers(1, 'r1', [person('speaker_2', stranger)], [suggestion])
			bank.deleteEntity(stranger)
			expect(bank.runSpeakers(1)).toMatchObject([{ speaker: 'speaker_2', entityId: null, label: 'Speaker 2' }])
			expect(suggestionEntities()).toEqual([null])
		})

		it('finds the entities with a sample from one recording, and counts them', () => {
			const ada = bank.createEntity('Ada')
			const bo = bank.createEntity('Bo')
			bank.addSample(ada, voice(1), meta({ sha256: 'r1' }))
			bank.addSample(bo, voice(1, 0.1), meta({ sha256: 'r2' }))
			expect(bank.searchRecording(voice(1, 0.1), 'r1')).toEqual([{ entityId: ada, sim: expect.closeTo(0.995, 3) }])
			expect(bank.samplesFrom(ada, 'r1')).toBe(1)
			expect(bank.samplesFrom(bo, 'r1')).toBe(0)
		})

		describe('appearances and labels', () => {
			const person = (speaker, entityId) => ({
				speaker,
				entityId,
				status: 'known',
				sim: null,
				margin: null,
				rule: null,
				trail: [],
			})

			it('lists the newest run of each recording where a person appears, newest first', () => {
				const ada = bank.createEntity('Ada')
				const bo = bank.createEntity('Bo')
				bank.saveSpeakers(1, 'r1', [person('speaker_1', ada)])
				bank.saveSpeakers(2, 'r1', [person('speaker_2', ada), person('speaker_1', bo)])
				bank.saveSpeakers(3, 'r2', [person('speaker_1', bo)])
				bank.saveSpeakers(4, 'r3', [person('speaker_1', ada)])
				expect(bank.appearances(ada)).toEqual([
					{ sha256: 'r3', runId: 4, speaker: 'speaker_1' },
					{ sha256: 'r1', runId: 2, speaker: 'speaker_2' },
				])
				expect(bank.appearances(bo).map((a) => a.sha256)).toEqual(['r2', 'r1'])
				expect(bank.appearances(999)).toEqual([])
			})

			it('follows a merge', () => {
				const ada = bank.createEntity('Ada')
				const unknown = bank.createEntity()
				bank.saveSpeakers(1, 'r1', [person('speaker_1', ada)])
				bank.saveSpeakers(2, 'r2', [person('speaker_1', unknown)])
				bank.merge(unknown, ada)
				expect(bank.appearances(ada).map((a) => [a.sha256, a.runId])).toEqual([
					['r2', 2],
					['r1', 1],
				])
				expect(bank.appearances(unknown)).toEqual([])
			})

			it('builds labels from live names', () => {
				const ada = bank.createEntity('Ada')
				const bo = bank.createEntity('Bo')
				bank.saveSpeakers(1, 'r1', [person('speaker_1', ada), person('speaker_2', bo)])
				expect(bank.labels(1)).toEqual({ speaker_1: 'Ada', speaker_2: 'Bo' })
				bank.rename(ada, 'Adele')
				expect(bank.labels(1)).toEqual({ speaker_1: 'Adele', speaker_2: 'Bo' })
				bank.deleteEntity(bo)
				expect(bank.labels(1)).toEqual({ speaker_1: 'Adele', speaker_2: 'Speaker 2' })
				expect(bank.labels(99)).toEqual({})
			})
		})
	})
})
