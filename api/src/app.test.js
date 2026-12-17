import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openBank } from 'pipeline/bank'
import { keepRun, openStoreIn } from 'pipeline/data'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from './app.js'

const SHA = 'c0ffee'
const OTHER = 'beef'
const MIX = Buffer.from(Array.from({ length: 256 }, (_, i) => i))
const TRACK = Buffer.from('second speaker only')

const madeUpRun = (people, extra = {}) => ({
	sha256: SHA,
	config: { transcript: 'fusion' },
	report: { duration: 4, narrowband: false, files: { mix: `audio/${SHA}/mix.wav`, channels: [] } },
	kind: 'B',
	duration: 4,
	speakers: [{ id: 'speaker_1' }, { id: 'speaker_2' }],
	timeline: [{ speaker: 'speaker_1', start: 0, end: 1 }],
	overlaps: [],
	dropped: [],
	tracks: {
		speaker_1: `audio/${SHA}/tracks/speaker_1.wav`,
		speaker_2: `audio/${SHA}/tracks/speaker_2.wav`,
		speaker_3: '../outside.wav',
	},
	words: [
		{ w: 'kettle', start: 0, end: 0.4, p: 0.9, speaker: 'speaker_1' },
		{ w: 'mm', start: 2, end: 2.2, p: 0.5, speaker: 'unassigned' },
	],
	turns: [
		{ speaker: 'speaker_1', label: 'Stale One', start: 0, end: 1 },
		{ speaker: 'speaker_2', label: 'Stale Two', start: 1, end: 2 },
		{ speaker: 'unassigned', label: 'Stale', start: 2, end: 3 },
	],
	people: people.map((p) => ({ status: 'known', sim: 0.8, margin: 0.2, rule: 'match', trail: [], ...p })),
	suggestions: [],
	edits: [{ stage: 'lex', action: 'drop', w: 'uh', start: 1, speaker: 'speaker_1', reason: 'filler' }],
	passes: 3,
	timings: { probe: 0.1 },
	...extra,
})

describe('api', () => {
	let dir
	let store
	let bank
	let app
	let first
	let second
	let ada
	let unnamed
	let other
	let engine

	beforeEach(async () => {
		dir = await mkdtemp(join(tmpdir(), 'api-'))
		await mkdir(join(dir, 'audio', SHA, 'tracks'), { recursive: true })
		await writeFile(join(dir, 'audio', SHA, 'mix.wav'), MIX)
		await writeFile(join(dir, 'audio', SHA, 'tracks', 'speaker_2.wav'), TRACK)
		await writeFile(join(dir, 'outside.wav'), TRACK)
		store = await openStoreIn(join(dir, 'db'))
		bank = openBank(store.db)
		ada = bank.createEntity('Ada')
		unnamed = bank.createEntity()
		first = keepRun(store, bank, madeUpRun([{ speaker: 'speaker_1', entityId: ada, label: 'Stale One' }]), 'a.wav')
		// Saved by hand so the stored result still carries samples, which the API must drop.
		const run = madeUpRun(
			[
				{ speaker: 'speaker_1', entityId: ada, label: 'Stale One' },
				{ speaker: 'speaker_2', entityId: unnamed, label: 'Stale Two' },
			],
			{ config: { transcript: 'mixAssign' }, samples: [{ entityId: ada }] },
		)
		second = store.saveRun(run, 'a.wav')
		bank.saveSpeakers(second, SHA, run.people)
		other = keepRun(store, bank, madeUpRun([], { sha256: OTHER }), 'b.wav')
		engine = { health: vi.fn(async () => ({ ok: true, cuda: false })) }
		app = createApp({ dataDir: dir, store, bank, engine })
	})

	afterEach(async () => {
		store.close()
		await rm(dir, { recursive: true, force: true })
	})

	const get = async (path, headers) => {
		const res = await app.request(path, { headers })
		return { status: res.status, body: await res.json() }
	}

	it('reports the engine health, or null when the engine cannot be reached', async () => {
		expect(await get('/api/health')).toEqual({ status: 200, body: { ok: true, engine: { ok: true, cuda: false } } })
		engine.health.mockRejectedValue(new Error('cannot reach the engine'))
		expect((await get('/api/health')).body).toEqual({ ok: true, engine: null })
	})

	it('lists recordings with the latest run and its live labels', async () => {
		const { body } = await get('/api/recordings')
		expect(body.map((r) => r.sha256)).toEqual([SHA, OTHER])
		expect(Object.keys(body[0]).sort()).toEqual(
			['createdAt', 'duration', 'golden', 'kind', 'latest', 'name', 'narrowband', 'runCount', 'sha256'].sort(),
		)
		expect(body[0]).toMatchObject({ sha256: SHA, name: 'a.wav', runCount: 2, kind: 'B', duration: 4 })
		expect(body[0].latest).toMatchObject({ runId: second, method: 'mixAssign', speakers: 2 })
		expect(body[0].latest.labels).toEqual({ speaker_1: 'Ada', speaker_2: `Unknown ${unnamed}` })
		expect(body[1].latest.labels).toEqual({ speaker_1: 'Speaker 1', speaker_2: 'Speaker 2' })
	})

	it('gives a recording with its runs and the newest run, samples removed', async () => {
		const { status, body } = await get(`/api/recordings/${SHA}`)
		expect(status).toBe(200)
		expect(body.recording).toMatchObject({ sha256: SHA, name: 'a.wav', kind: 'B', report: { duration: 4 } })
		expect(body.recording.report).not.toHaveProperty('files')
		expect(body.runs.map((r) => [r.id, r.method, r.speakers])).toEqual([
			[second, 'mixAssign', 2],
			[first, 'fusion', 2],
		])
		expect(body.run.id).toBe(second)
		expect(Object.keys(body.run).sort()).toEqual(
			[
				'id',
				'method',
				'createdAt',
				'sha256',
				'kind',
				'duration',
				'speakers',
				'timeline',
				'overlaps',
				'dropped',
				'turns',
				'people',
				'suggestions',
				'timings',
				'tracks',
				'unassigned',
			].sort(),
		)
		expect(body.run.tracks).toEqual(['speaker_1', 'speaker_2', 'speaker_3'])
		expect(body.run.unassigned).toBe(1)
		expect(body.run.turns.map((t) => t.label)).toEqual(['Ada', `Unknown ${unnamed}`, 'Unassigned'])
	})

	it('picks an older run with ?run= and refuses one that is not this recording', async () => {
		const { body } = await get(`/api/recordings/${SHA}?run=${first}`)
		expect(body.run.id).toBe(first)
		expect(body.run.turns.map((t) => t.label)).toEqual(['Ada', 'Speaker 2', 'Unassigned'])
		expect((await get(`/api/recordings/${SHA}?run=999`)).status).toBe(404)
		expect(await get(`/api/recordings/${SHA}?run=${other}`)).toEqual({ status: 404, body: { error: 'no such run' } })
		expect(await get(`/api/recordings/${SHA}?run=x`)).toEqual({
			status: 400,
			body: { error: 'run must be a whole number' },
		})
	})

	it('rebuilds labels from the bank after a rename instead of trusting the stored run', async () => {
		bank.rename(ada, 'Grace')
		const { body } = await get(`/api/runs/${second}`)
		expect(body.turns[0].label).toBe('Grace')
		expect(body.people.map((p) => p.label)).toEqual(['Grace', `Unknown ${unnamed}`])
		expect((await get('/api/recordings')).body[0].latest.labels.speaker_1).toBe('Grace')
	})

	it('names the candidate and the voted-for entities live, and null once they are gone', async () => {
		const voted = { signal: 'voice', weight: 40, fired: true, entityId: ada, evidence: 'known: sim 0.8' }
		const silent = { signal: 'self_intro', weight: 85, fired: false, entityId: null, evidence: null }
		const id = keepRun(
			store,
			bank,
			madeUpRun([
				{ speaker: 'speaker_1', entityId: unnamed, status: 'unsure', candidate: ada, trail: [voted, silent] },
			]),
			'a.wav',
		)
		bank.rename(ada, 'Grace')
		let person = (await get(`/api/runs/${id}`)).body.people[0]
		expect(person.candidateLabel).toBe('Grace')
		expect(person.trail).toEqual([{ ...voted, label: 'Grace' }, silent])
		bank.deleteEntity(ada)
		person = (await get(`/api/runs/${id}`)).body.people[0]
		expect(person.candidateLabel).toBeNull()
		expect(person.trail[0].label).toBeNull()
		expect((await get(`/api/runs/${second}`)).body.people[0]).not.toHaveProperty('candidateLabel')
	})

	it('follows a merge: the merged speaker takes the surviving entity and its name', async () => {
		bank.merge(unnamed, ada)
		const { body } = await get(`/api/runs/${second}`)
		expect(body.people.map((p) => [p.speaker, p.entityId, p.label])).toEqual([
			['speaker_1', ada, 'Ada'],
			['speaker_2', ada, 'Ada'],
		])
		expect(body.turns.map((t) => t.label)).toEqual(['Ada', 'Ada', 'Unassigned'])
	})

	it('follows a delete: the speaker has no entity and falls back to Speaker N', async () => {
		bank.deleteEntity(ada)
		const { body } = await get(`/api/runs/${second}`)
		expect(body.people.map((p) => [p.speaker, p.entityId, p.label])).toEqual([
			['speaker_1', null, 'Speaker 1'],
			['speaker_2', unnamed, `Unknown ${unnamed}`],
		])
		expect((await get('/api/recordings')).body[0].latest.labels.speaker_1).toBe('Speaker 1')
	})

	it('labels a run saved with no people Speaker N, and unassigned words Unassigned', async () => {
		const { body } = await get(`/api/runs/${other}`)
		expect(body.people).toEqual([])
		expect(body.turns.map((t) => t.label)).toEqual(['Speaker 1', 'Speaker 2', 'Unassigned'])
	})

	it('never sends a file path, a files key or voice samples', async () => {
		const paths = [
			'/api/health',
			'/api/recordings',
			`/api/recordings/${SHA}`,
			`/api/runs/${second}`,
			`/api/runs/${other}`,
		]
		for (const path of paths) {
			const text = await (await app.request(path)).text()
			expect(text, path).not.toContain(dir.replaceAll('\\', '\\\\'))
			expect(text, path).not.toContain(dir)
			expect(text, path).not.toContain('audio/')
			expect(text, path).not.toContain('outside.wav')
			expect(text, path).not.toContain('"files"')
			expect(text, path).not.toContain('"samples"')
			expect(text, path).not.toContain('"edits"')
		}
	})

	it('gives one run in the same shape, and 404 or 400 for a bad id', async () => {
		const { body } = await get(`/api/runs/${first}`)
		expect(body).toMatchObject({ id: first, method: 'fusion', sha256: SHA })
		expect(body).not.toHaveProperty('samples')
		expect(await get('/api/runs/999')).toEqual({ status: 404, body: { error: 'no such run' } })
		expect((await get('/api/runs/1.5')).status).toBe(400)
	})

	it('answers 404 for an unknown recording or route', async () => {
		expect(await get('/api/recordings/nope')).toEqual({ status: 404, body: { error: 'no such recording' } })
		expect((await get('/api/recordings/nope/audio')).status).toBe(404)
		expect(await get('/api/nothing')).toEqual({ status: 404, body: { error: 'not found' } })
	})

	it('serves the whole mix with its type and range support', async () => {
		const res = await app.request(`/api/recordings/${SHA}/audio`)
		expect(res.status).toBe(200)
		expect(res.headers.get('content-type')).toBe('audio/wav')
		expect(res.headers.get('accept-ranges')).toBe('bytes')
		expect(Buffer.from(await res.arrayBuffer())).toEqual(MIX)
	})

	it('serves exactly the bytes a range asks for', async () => {
		const res = await app.request(`/api/recordings/${SHA}/audio`, { headers: { range: 'bytes=10-19' } })
		expect(res.status).toBe(206)
		expect(res.headers.get('content-range')).toBe('bytes 10-19/256')
		expect(res.headers.get('content-length')).toBe('10')
		expect(Buffer.from(await res.arrayBuffer())).toEqual(MIX.subarray(10, 20))
	})

	it('answers 416 for a range it cannot serve', async () => {
		const res = await app.request(`/api/recordings/${SHA}/audio`, { headers: { range: 'bytes=300-' } })
		expect(res.status).toBe(416)
		expect(res.headers.get('content-range')).toBe('bytes */256')
	})

	it('sends the whole file for a range header it does not support', async () => {
		const res = await app.request(`/api/recordings/${SHA}/audio`, { headers: { range: 'bytes=0-1,4-5' } })
		expect(res.status).toBe(200)
		expect(res.headers.has('content-range')).toBe(false)
		expect(Buffer.from(await res.arrayBuffer())).toEqual(MIX)
	})

	it('serves a speaker track by key, with ranges', async () => {
		const res = await app.request(`/api/runs/${second}/tracks/speaker_2`, { headers: { range: 'bytes=-4' } })
		expect(res.status).toBe(206)
		expect(await res.text()).toBe('only')
	})

	it('answers 404 for a missing track, a missing file and a path that leaves the data root', async () => {
		expect((await get(`/api/runs/${second}/tracks/speaker_9`)).status).toBe(404)
		expect((await get(`/api/runs/${second}/tracks/speaker_1`)).status).toBe(404)
		expect((await get(`/api/runs/${second}/tracks/speaker_3`)).status).toBe(404)
		expect((await get(`/api/runs/${second}/tracks/constructor`)).status).toBe(404)
	})

	it('hides a failure behind a logged 500', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {})
		const broken = createApp({
			dataDir: dir,
			store: {
				...store,
				recordings: () => {
					throw new Error('disk')
				},
			},
			bank,
			engine,
		})
		const res = await broken.request('/api/recordings')
		expect(res.status).toBe(500)
		expect(await res.json()).toEqual({ error: 'internal error' })
		expect(error).toHaveBeenCalled()
		error.mockRestore()
	})
})
