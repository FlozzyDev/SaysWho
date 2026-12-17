import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openBank } from 'pipeline/bank'
import { openStoreIn } from 'pipeline/data'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from './app.js'

const SHA = 'c0ffee'

const madeUpRun = (people) => ({
	sha256: SHA,
	config: { transcript: 'fusion' },
	report: { duration: 4, files: {} },
	kind: 'B',
	duration: 4,
	speakers: [{ id: 'speaker_1' }, { id: 'speaker_2' }],
	tracks: {},
	words: [],
	turns: [
		{ speaker: 'speaker_1', start: 0, end: 1 },
		{ speaker: 'speaker_2', start: 1, end: 2 },
	],
	people: people.map((p) => ({ status: 'known', sim: 0.8, margin: 0.2, rule: 'match', trail: [], ...p })),
	samples: [],
})

describe('people routes', () => {
	let dir
	let store
	let bank
	let app
	let ada
	let grace
	let run

	beforeEach(async () => {
		dir = await mkdtemp(join(tmpdir(), 'people-'))
		store = await openStoreIn(join(dir, 'db'))
		bank = openBank(store.db)
		ada = bank.createEntity('Ada')
		grace = bank.createEntity('Grace')
		const people = [
			{ speaker: 'speaker_1', entityId: ada },
			{ speaker: 'speaker_2', entityId: grace },
		]
		const made = madeUpRun(people)
		run = store.saveRun(made, 'meeting.wav')
		bank.saveSpeakers(run, SHA, made.people)
		bank.addSample(ada, new Float32Array(192).fill(0.1), {
			sha256: SHA,
			runId: run,
			speaker: 'speaker_1',
			seconds: 5,
			origin: 'pipeline',
		})
		app = createApp({ dataDir: dir, store, bank, engine: { health: async () => ({}) } })
	})

	afterEach(async () => {
		store.close()
		await rm(dir, { recursive: true, force: true })
	})

	const send = async (method, path, json) => {
		const res = await app.request(path, {
			method,
			headers: { 'content-type': 'application/json' },
			body: json === undefined ? undefined : JSON.stringify(json),
		})
		return { status: res.status, body: await res.json() }
	}
	const labels = async () => (await send('GET', `/api/recordings/${SHA}`)).body.run.people.map((p) => p.label)

	it('lists people with their label, sample count and recordings', async () => {
		const { status, body } = await send('GET', '/api/people')
		expect(status).toBe(200)
		expect(body.map((p) => [p.id, p.label, p.samples])).toEqual([
			[ada, 'Ada', 1],
			[grace, 'Grace', 0],
		])
		expect(body[0].recordings).toEqual([{ sha256: SHA, name: 'meeting.wav', runId: run, speaker: 'speaker_1' }])
		expect(body[0].createdAt).toEqual(expect.any(String))
	})

	it('renames a person and the recording shows the new label', async () => {
		const { status, body } = await send('PATCH', `/api/people/${ada}`, { name: ' Hopper ' })
		expect(status).toBe(200)
		expect(body.label).toBe('Hopper')
		expect(await labels()).toEqual(['Hopper', 'Grace'])
	})

	it('refuses an empty name, a taken name, and an unknown person', async () => {
		expect((await send('PATCH', `/api/people/${ada}`, { name: '  ' })).status).toBe(400)
		expect((await send('PATCH', `/api/people/${ada}`, {})).status).toBe(400)
		const taken = await send('PATCH', `/api/people/${ada}`, { name: 'grace' })
		expect(taken.status).toBe(409)
		expect(taken.body.error).toContain('merge')
		expect((await send('PATCH', '/api/people/999', { name: 'X' })).status).toBe(404)
		expect(bank.entity(ada).name).toBe('Ada')
	})

	it('allows renaming a person to their own name in another case', async () => {
		expect((await send('PATCH', `/api/people/${ada}`, { name: 'ADA' })).status).toBe(200)
		expect(bank.entity(ada).name).toBe('ADA')
	})

	it('merges a person into another: appearances and samples move, the label survives', async () => {
		const { status, body } = await send('POST', `/api/people/${ada}/merge`, { into: grace })
		expect(status).toBe(200)
		expect(body.id).toBe(grace)
		expect(body.samples).toBe(1)
		expect(body.recordings.map((r) => r.speaker)).toEqual(['speaker_1'])
		expect((await send('GET', '/api/people')).body.map((p) => p.id)).toEqual([grace])
		expect(await labels()).toEqual(['Grace', 'Grace'])
	})

	it('refuses to merge into themselves, a missing person, or without a target', async () => {
		expect((await send('POST', `/api/people/${ada}/merge`, { into: ada })).status).toBe(400)
		expect((await send('POST', `/api/people/${ada}/merge`, { into: 999 })).status).toBe(404)
		expect((await send('POST', `/api/people/${ada}/merge`, {})).status).toBe(400)
		expect((await send('POST', '/api/people/999/merge', { into: ada })).status).toBe(404)
		expect(bank.entities()).toHaveLength(2)
	})

	it('deletes a person and the recording falls back to Speaker N', async () => {
		expect(await send('DELETE', `/api/people/${ada}`)).toEqual({ status: 200, body: { ok: true } })
		expect(await labels()).toEqual(['Speaker 1', 'Grace'])
		expect((await send('DELETE', `/api/people/${ada}`)).status).toBe(404)
		expect((await send('DELETE', '/api/people/x')).status).toBe(404)
	})
	it('refuses every write with 409 while a recording is being processed, and allows them after', async () => {
		let release
		const held = new Promise((resolve) => {
			release = resolve
		})
		const probe = async () => {
			await held
			throw new Error('the file is not audio')
		}
		app = createApp({ dataDir: dir, store, bank, engine: { probe } })
		expect((await app.request('/api/uploads?filename=a.wav', { method: 'POST', body: 'bytes' })).status).toBe(202)
		const busy = { status: 409, body: { error: 'a recording is being processed; try again in a moment' } }
		expect(await send('PATCH', `/api/people/${ada}`, { name: 'Hopper' })).toEqual(busy)
		expect(await send('POST', `/api/people/${ada}/merge`, { into: grace })).toEqual(busy)
		expect(await send('DELETE', `/api/people/${grace}`)).toEqual(busy)
		expect((await send('GET', '/api/people')).status).toBe(200)
		expect(bank.entities().map((e) => e.name)).toEqual(['Ada', 'Grace'])
		release()
		await vi.waitFor(async () => expect((await send('GET', '/api/jobs/1')).body.state).toBe('error'))
		expect((await send('PATCH', `/api/people/${ada}`, { name: 'Hopper' })).status).toBe(200)
	})
})
