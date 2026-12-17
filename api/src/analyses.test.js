import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openBank } from 'pipeline/bank'
import { openStoreIn } from 'pipeline/data'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from './app.js'

const word = (w, start, speaker) => ({ w, start, end: start + 0.4, p: 0.9, speaker })

describe('analysis routes', () => {
	let dir
	let store
	let bank
	let app
	let ada
	let runId
	let replies
	let active
	let overlapped

	beforeEach(async () => {
		dir = await mkdtemp(join(tmpdir(), 'analyses-'))
		store = await openStoreIn(join(dir, 'db'))
		bank = openBank(store.db)
		ada = bank.createEntity('Ada')
		const people = [
			{ speaker: 'speaker_1', entityId: ada },
			{ speaker: 'speaker_2', entityId: null },
		]
		const made = {
			sha256: 'c0ffee',
			config: { transcript: 'fusion' },
			report: { duration: 4, files: {} },
			kind: 'B',
			duration: 4,
			speakers: people.map((p) => ({ id: p.speaker })),
			tracks: {},
			words: [word('hello', 0, 'speaker_1'), word('there', 0.5, 'speaker_1'), word('hi', 1, 'speaker_2')],
			turns: [],
			people: people.map((p) => ({ status: 'known', sim: 0.8, margin: 0.2, rule: 'match', trail: [], ...p })),
			samples: [],
		}
		runId = store.saveRun(made, 'meeting.wav')
		bank.saveSpeakers(runId, 'c0ffee', made.people)
		replies = ['A short chat.']
		active = 0
		overlapped = false
		const engine = {
			health: async () => ({}),
			llm: async () => {
				active++
				overlapped ||= active > 1
				await new Promise((r) => setTimeout(r, 5))
				active--
				return { text: replies.shift() ?? 'A short chat.', model: 'fake-llm' }
			},
		}
		app = createApp({ dataDir: dir, store, bank, engine })
	})

	afterEach(async () => {
		store.close()
		await rm(dir, { recursive: true, force: true })
	})

	const post = (body, id = runId) =>
		app.request(`/api/runs/${id}/analyses`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: typeof body === 'string' ? body : JSON.stringify(body),
		})
	const get = async (path) => (await app.request(path)).json()
	const finished = (jobId) =>
		vi.waitFor(async () => {
			const job = await get(`/api/jobs/${jobId}`)
			expect(['done', 'error']).toContain(job.state)
			return job
		})

	it('runs an analysis through the queue and lists it', async () => {
		const res = await post({ task: 'summary' })
		expect(res.status).toBe(202)
		const { jobId } = await res.json()
		const job = await finished(jobId)
		expect(job.state).toBe('done')
		const list = await get(`/api/runs/${runId}/analyses`)
		expect(job.result).toEqual({ runId, analysisId: list[0].id })
		expect(list).toHaveLength(1)
		expect(list[0]).toMatchObject({
			task: 'summary',
			title: 'Summary',
			input: null,
			model: 'fake-llm',
			result: { text: 'A short chat.' },
		})
		expect(list[0]).not.toHaveProperty('output')
		expect(list[0].prompt.at(-1).content).toContain('Ada: hello there')
	})

	it('keeps the raw output when the answer could not be read', async () => {
		replies = ['no json here']
		const { jobId } = await (await post({ task: 'speakers' })).json()
		await finished(jobId)
		const [a] = await get(`/api/runs/${runId}/analyses`)
		expect(a.result).toBeNull()
		expect(a.output).toBe('no json here')
	})

	it('passes a question through and lists newest first', async () => {
		replies = ['first', 'It was hello.']
		const one = await (await post({ task: 'summary' })).json()
		const two = await (await post({ task: 'ask', input: ' What was said? ' })).json()
		await finished(one.jobId)
		await finished(two.jobId)
		const list = await get(`/api/runs/${runId}/analyses`)
		expect(list.map((a) => a.task)).toEqual(['ask', 'summary'])
		expect(list[0]).toMatchObject({ input: 'What was said?', result: { text: 'It was hello.' } })
	})

	it('refuses what it cannot run', async () => {
		const refused = async (body, id) => {
			const res = await post(body, id)
			return res.status
		}
		expect(await refused({ task: 'nope' })).toBe(400)
		expect(await refused({ task: 'toString' })).toBe(400)
		expect(await refused('not json')).toBe(400)
		expect(await refused({ task: 'ask' })).toBe(400)
		expect(await refused({ task: 'ask', input: '   ' })).toBe(400)
		expect(await refused({ task: 'ask', input: 'x'.repeat(501) })).toBe(400)
		expect(await refused({ task: 'summary', input: 'why' })).toBe(400)
		expect(await refused({ task: 'summary' }, 999)).toBe(404)
		expect((await app.request('/api/runs/999/analyses')).status).toBe(404)
		expect((await app.request('/api/jobs')).status).toBe(200)
		expect(await get('/api/jobs')).toEqual([])
		const longest = await post({ task: 'ask', input: 'x'.repeat(500) })
		expect(longest.status).toBe(202)
		await finished((await longest.json()).jobId)
	})

	it('shows a renamed person under the new label in a stored speakers result', async () => {
		replies = ['{"speakers":[{"speaker":"Speaker 1","name":"Ada","evidence":"hello there"}]}']
		const { jobId } = await (await post({ task: 'speakers' })).json()
		await finished(jobId)
		const before = (await get(`/api/runs/${runId}/analyses`))[0]
		expect(before.result.speakers.map((s) => s.label)).toEqual(['Ada', 'Speaker 2'])
		bank.rename(ada, 'Grace')
		const after = (await get(`/api/runs/${runId}/analyses`))[0]
		expect(after.result.speakers.map((s) => s.label)).toEqual(['Grace', 'Speaker 2'])
		expect(after.result.speakers[0].speaker).toBe('speaker_1')
	})

	it('runs two requests one after the other', async () => {
		const a = await (await post({ task: 'summary' })).json()
		const b = await (await post({ task: 'summary' })).json()
		expect((await finished(a.jobId)).state).toBe('done')
		expect((await finished(b.jobId)).state).toBe('done')
		expect(overlapped).toBe(false)
		expect(await get(`/api/runs/${runId}/analyses`)).toHaveLength(2)
	})
})
