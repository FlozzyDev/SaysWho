import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openStore } from './store.js'

const fakeRun = (extra = {}) => ({
	sha256: 'a1b2',
	config: { transcript: 'fusion', maxSpeakers: 3 },
	report: { container: 'wav', channels: 1, duration: 12.5, reason: 'One "quoted" channel.' },
	kind: 'B',
	duration: 12.5,
	words: [{ w: 'kettle', start: 0.5, end: 0.9, p: 0.98, speaker: 'speaker_1' }],
	edits: [],
	...extra,
})

describe('store', () => {
	let dir
	let file
	beforeEach(async () => {
		dir = await mkdtemp(join(tmpdir(), 'store-'))
		file = join(dir, 'pipeline.db')
	})
	afterEach(() => rm(dir, { recursive: true, force: true }))

	it('keeps one recording and two runs when the same recording is saved twice', () => {
		const store = openStore(file)
		const first = store.saveRun(fakeRun(), 'memo.wav')
		const second = store.saveRun(fakeRun({ config: { transcript: 'mixAssign' } }), 'renamed.wav')
		expect(second).toBeGreaterThan(first)
		const all = store.recordings()
		expect(all).toHaveLength(1)
		expect(all[0]).toMatchObject({ sha256: 'a1b2', name: 'memo.wav', duration: 12.5, kind: 'B', run_count: 2 })
		store.close()
	})

	it('runs in WAL mode with a busy timeout', () => {
		const store = openStore(file)
		expect(store.db.pragma('journal_mode', { simple: true })).toBe('wal')
		expect(store.db.pragma('busy_timeout', { simple: true })).toBe(5000)
		store.close()
	})

	it('summarises the newest run of each recording', () => {
		const store = openStore(file)
		expect(store.saveRun(fakeRun({ speakers: [{ id: 'speaker_1' }] }), 'memo.wav')).toBe(1)
		expect(store.recordings()[0].latest).toEqual({
			runId: 1,
			method: 'fusion',
			createdAt: expect.any(String),
			speakers: 1,
		})
		const second = store.saveRun(
			fakeRun({ config: { transcript: 'mixAssign' }, speakers: [{ id: 'speaker_1' }, { id: 'speaker_2' }] }),
			'memo.wav',
		)
		const [only] = store.recordings()
		expect(only.latest).toMatchObject({ runId: second, method: 'mixAssign', speakers: 2 })
		expect(only.run_count).toBe(2)
		expect(only).not.toHaveProperty('latest_id')
		store.close()
	})

	it('returns runs newest first', () => {
		const store = openStore(file)
		const a = store.saveRun(fakeRun(), 'memo.wav')
		const b = store.saveRun(fakeRun(), 'memo.wav')
		expect(store.runs('a1b2').map((r) => r.id)).toEqual([b, a])
		expect(store.runs('missing')).toEqual([])
		store.close()
	})

	it('gives back the run that went in, with its columns', () => {
		const store = openStore(file)
		const run = fakeRun()
		const id = store.saveRun(run, 'memo.wav')
		const got = store.run(id)
		expect(got.result).toEqual(run)
		expect(got).toMatchObject({
			id,
			sha256: 'a1b2',
			method: 'fusion',
			config: { transcript: 'fusion', maxSpeakers: 3 },
		})
		expect(store.run(id + 1)).toBeUndefined()
		store.close()
	})

	it('round-trips the recording report', () => {
		const store = openStore(file)
		store.saveRun(fakeRun(), 'memo.wav')
		expect(store.recording('a1b2').report).toEqual(fakeRun().report)
		expect(store.recording('missing')).toBeUndefined()
		store.close()
	})

	it('round-trips an analysis with every field', () => {
		const store = openStore(file, { now: () => '2026-01-02T03:04:05.000Z' })
		const runId = store.saveRun(fakeRun(), 'memo.wav')
		const prompt = [{ role: 'user', content: 'Who spoke first?' }]
		const saved = store.addAnalysis({
			runId,
			task: 'ask',
			input: 'Who spoke first?',
			model: 'tiny-model',
			prompt,
			output: '{"answer":"speaker_1"}',
			result: { answer: 'speaker_1' },
			seconds: 1.25,
		})
		const expected = {
			id: saved.id,
			runId,
			task: 'ask',
			input: 'Who spoke first?',
			model: 'tiny-model',
			prompt,
			output: '{"answer":"speaker_1"}',
			result: { answer: 'speaker_1' },
			seconds: 1.25,
			createdAt: '2026-01-02T03:04:05.000Z',
		}
		expect(saved).toEqual(expected)
		expect(store.analysis(saved.id)).toEqual(expected)
		expect(store.analysis(saved.id + 1)).toBeUndefined()
		store.close()
	})

	it('keeps a null result and a null input as null', () => {
		const store = openStore(file)
		const runId = store.saveRun(fakeRun(), 'memo.wav')
		const saved = store.addAnalysis({
			runId,
			task: 'summary',
			model: 'm',
			prompt: [],
			output: 'not json',
			result: null,
			seconds: 0.5,
		})
		expect(saved.result).toBeNull()
		expect(saved.input).toBeNull()
		expect(store.analysis(saved.id).result).toBeNull()
		store.close()
	})

	it('lists analyses oldest first and only for their own run', () => {
		const store = openStore(file)
		const one = store.saveRun(fakeRun(), 'memo.wav')
		const two = store.saveRun(fakeRun(), 'memo.wav')
		const add = (runId, task) =>
			store.addAnalysis({ runId, task, model: 'm', prompt: [], output: 'o', result: {}, seconds: 1 }).id
		const a = add(one, 'summary')
		const b = add(two, 'topics')
		const c = add(one, 'ask')
		expect(store.analyses(one).map((r) => r.id)).toEqual([a, c])
		expect(store.analyses(two).map((r) => r.id)).toEqual([b])
		expect(store.analyses(999)).toEqual([])
		store.close()
	})

	it('keeps the data when the file is reopened', () => {
		const store = openStore(file)
		const id = store.saveRun(fakeRun(), 'memo.wav')
		store.close()
		const again = openStore(file)
		expect(again.recordings()).toHaveLength(1)
		expect(again.run(id).result.words[0].w).toBe('kettle')
		const next = again.saveRun(fakeRun(), 'memo.wav')
		expect(next).toBeGreaterThan(id)
		again.close()
	})
})
