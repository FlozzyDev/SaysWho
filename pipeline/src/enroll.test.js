import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DIMENSIONS, openBank } from './bank.js'
import { CONSISTENT, enroll, SAME_VOICE } from './enroll.js'
import { openStore } from './store.js'

const voice = (...values) => [...values, ...new Array(DIMENSIONS - values.length).fill(0)]

// `parts` are the speakers the diarizer finds, each with its speech seconds and the vector of its part alone.
function fakeEngine({
	sha = 'aaa',
	seconds = 12,
	vector = voice(1),
	narrowband = false,
	parts = [{ seconds: 6, vector }],
} = {}) {
	const speakers = parts.map((p, i) => ({ id: `speaker_${i + 1}`, seconds: p.seconds }))
	const timeline = parts.map((p, i) => ({ speaker: `speaker_${i + 1}`, start: i * 10, end: i * 10 + p.seconds }))
	const embedded = []
	return {
		embedded,
		probe: async () => ({ sha256: sha, layout: 'mix', narrowband, files: { mix: `audio/${sha}/mix.wav` } }),
		diarize: async () => ({ timeline, overlaps: [], dropped: [], duration: parts.length * 10, speakers }),
		split: async () => ({ tracks: {} }),
		embed: async (path, exclude) => {
			expect(path).toBe(`audio/${sha}/mix.wav`)
			embedded.push(exclude ?? null)
			if (!exclude) return { vector, seconds }
			const i = timeline.findIndex((seg) => !exclude.some((x) => x.start === seg.start && x.end === seg.end))
			return { vector: parts[i].vector, seconds: parts[i].seconds }
		},
	}
}

const apart = (sim) => voice(sim, Math.sqrt(1 - sim ** 2))

describe('enroll', () => {
	let dir
	let store
	let bank
	beforeEach(async () => {
		dir = await mkdtemp(join(tmpdir(), 'enroll-'))
		store = openStore(join(dir, 'pipeline.db'))
		bank = openBank(store.db)
	})
	afterEach(async () => {
		store.close()
		await rm(dir, { recursive: true, force: true })
	})

	it('refuses a sample with two different voices and stores nothing', async () => {
		const parts = [
			{ seconds: 6, vector: voice(1) },
			{ seconds: 6, vector: voice(0, 1) },
		]
		await expect(enroll('inbox/a.wav', 'Ann', { engine: fakeEngine({ parts }), bank })).rejects.toThrow(
			'the sample has 2 voices; enrolment needs one',
		)
		expect(bank.entities()).toEqual([])
	})

	it('enrols from the whole mix when the diarizer splits one voice', async () => {
		const parts = [
			{ seconds: 6, vector: voice(1) },
			{ seconds: 6, vector: apart(SAME_VOICE + 0.01) },
		]
		const engine = fakeEngine({ parts, vector: voice(0.5, 0.5), seconds: 12 })
		const result = await enroll('inbox/a.wav', 'Ann', { engine, bank })
		expect(engine.embedded).toEqual([[{ start: 10, end: 16 }], [{ start: 0, end: 6 }], null])
		expect(result).toMatchObject({ seconds: 12, sim: null })
		expect(bank.entity(result.entityId)).toMatchObject({ name: 'Ann', samples: 1 })
		expect(bank.similarity(result.entityId, voice(0.5, 0.5))).toBeCloseTo(1, 5)
	})

	it('refuses three parts when one pair is below the line', async () => {
		const parts = [
			{ seconds: 6, vector: voice(1) },
			{ seconds: 6, vector: apart(0.9) },
			{ seconds: 6, vector: apart(SAME_VOICE - 0.01) },
		]
		await expect(enroll('inbox/a.wav', 'Ann', { engine: fakeEngine({ parts }), bank })).rejects.toThrow(
			'the sample has 3 voices; enrolment needs one',
		)
		expect(bank.entities()).toEqual([])
	})

	it('leaves a part under a second out of the comparison', async () => {
		const parts = [
			{ seconds: 6, vector: voice(1) },
			{ seconds: 6, vector: apart(0.8) },
			{ seconds: 0.5, vector: voice(0, 0, 1) },
		]
		const engine = fakeEngine({ parts })
		const result = await enroll('inbox/a.wav', 'Ann', { engine, bank })
		expect(engine.embedded).toHaveLength(3)
		expect(bank.entity(result.entityId).samples).toBe(1)
	})

	it('refuses too little speech and says how much was found', async () => {
		await expect(enroll('inbox/a.wav', 'Ann', { engine: fakeEngine({ seconds: 5.25 }), bank })).rejects.toThrow(
			'only 5.3 s of speech found; enrolment needs at least 8 s',
		)
		expect(bank.entities()).toEqual([])
	})

	it('trusts a first sample and records how it was made', async () => {
		const result = await enroll('inbox/a.wav', 'Ann', { engine: fakeEngine({ narrowband: true }), bank })
		expect(result).toMatchObject({ seconds: 12, sim: null })
		expect(bank.entity(result.entityId)).toMatchObject({ name: 'Ann', samples: 1 })
		const row = store.db.prepare('select * from voice_samples where id = ?').get(result.sampleId)
		expect(row).toMatchObject({
			sha256: 'aaa',
			seconds: 12,
			narrowband: 1,
			origin: 'enrolled',
			entity_id: result.entityId,
		})
	})

	it('adds a consistent second sample to the same person, ignoring case', async () => {
		const first = await enroll('inbox/a.wav', 'Ann', { engine: fakeEngine(), bank })
		const second = await enroll('inbox/b.wav', 'ANN', {
			engine: fakeEngine({ sha: 'bbb', vector: voice(0.8, 0.6) }),
			bank,
		})
		expect(second.entityId).toBe(first.entityId)
		expect(second.sim).toBeCloseTo(0.8, 5)
		expect(bank.entities()).toHaveLength(1)
		expect(bank.entity(first.entityId).samples).toBe(2)
	})

	it('refuses a sample that does not sound like the stored ones', async () => {
		await enroll('inbox/a.wav', 'Ann', { engine: fakeEngine(), bank })
		const far = voice(CONSISTENT - 0.1, Math.sqrt(1 - (CONSISTENT - 0.1) ** 2))
		await expect(
			enroll('inbox/b.wav', 'Ann', { engine: fakeEngine({ sha: 'bbb', vector: far }), bank }),
		).rejects.toThrow('does not sound like the samples already stored for Ann')
		expect(bank.entities()[0].samples).toBe(1)
	})

	it('compares against the named person only, not a closer stranger', async () => {
		await enroll('inbox/a.wav', 'Ann', { engine: fakeEngine(), bank })
		await enroll('inbox/b.wav', 'Bob', { engine: fakeEngine({ sha: 'bbb', vector: voice(0, 1) }), bank })
		await expect(
			enroll('inbox/c.wav', 'Ann', { engine: fakeEngine({ sha: 'ccc', vector: voice(0.1, 0.995) }), bank }),
		).rejects.toThrow('does not sound like')
	})

	it('replaces the sample when the same file is enrolled twice', async () => {
		const first = await enroll('inbox/a.wav', 'Ann', { engine: fakeEngine(), bank })
		const again = await enroll('inbox/a.wav', 'Ann', { engine: fakeEngine(), bank })
		expect(again.entityId).toBe(first.entityId)
		expect(again.sim).toBeNull()
		expect(bank.entity(first.entityId).samples).toBe(1)
	})
})
