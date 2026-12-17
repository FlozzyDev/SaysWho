import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openBank } from 'pipeline/bank'
import { openStoreIn } from 'pipeline/data'
import { openGoldens } from 'pipeline/golden'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from './app.js'

const SHA = 'c0ffee'
const OTHER = 'beef01'

const word = (w, start, speaker) => ({ w, start, end: start + 0.4, p: 0.9, speaker })

const madeUpRun = (sha, method, people, words) => ({
	sha256: sha,
	config: { transcript: method },
	report: { duration: 4, files: {} },
	kind: 'B',
	duration: 4,
	speakers: people.map((p) => ({ id: p.speaker })),
	tracks: {},
	words,
	turns: [],
	people: people.map((p) => ({ status: 'known', sim: 0.8, margin: 0.2, rule: 'match', trail: [], ...p })),
	samples: [],
})

const SAID = [word('good', 0, 'speaker_1'), word('morning', 0.5, 'speaker_1'), word('hello', 1, 'speaker_2')]

describe('golden, score and scoreboard routes', () => {
	let dir
	let store
	let bank
	let app
	let engine
	let ada
	let runA
	let runB
	let runOther

	beforeEach(async () => {
		dir = await mkdtemp(join(tmpdir(), 'goldens-'))
		store = await openStoreIn(join(dir, 'db'))
		bank = openBank(store.db)
		ada = bank.createEntity('Ada')
		const people = [
			{ speaker: 'speaker_1', entityId: ada },
			{ speaker: 'speaker_2', entityId: null },
		]
		const save = (sha, method, words, name) => {
			const made = madeUpRun(sha, method, people, words)
			const id = store.saveRun(made, name)
			bank.saveSpeakers(id, sha, made.people)
			return id
		}
		runA = save(SHA, 'fusion', SAID, 'meeting.wav')
		runB = save(SHA, 'plain', SAID.slice(0, 2), 'meeting.wav')
		runOther = save(OTHER, 'fusion', SAID, 'call.wav')
		const calls = { wer: 0, cpwer: 0 }
		engine = {
			calls,
			health: async () => ({}),
			wer: async (reference, hypothesis) => {
				calls.wer++
				return {
					wer: 0.25,
					hits: 3,
					substitutions: 1,
					deletions: 0,
					insertions: 0,
					reference_length: reference.length,
					alignment: reference.map((_, i) =>
						i < hypothesis.length ? { type: 'same', ref: i, hyp: i } : { type: 'missed', ref: i, hyp: null },
					),
					skipped: { reference: [], hypothesis: [] },
				}
			},
			cpwer: async () => {
				calls.cpwer++
				return { cpwer: 0.5, assignment: {} }
			},
		}
		app = createApp({ dataDir: dir, store, bank, engine })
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
	const golden = `/api/recordings/${SHA}/golden`
	const create = (runId = runA) => send('POST', golden, { runId })
	const edit = (base, op, args = {}) => send('POST', `${golden}/edits`, { base, op, ...args })

	it('has no golden record until one is made, and makes a draft from a run', async () => {
		expect((await send('GET', golden)).status).toBe(404)
		const { status, body } = await create()
		expect(status).toBe(201)
		expect(body).toMatchObject({ fromRunId: runA, origin: 'review', complete: false })
		expect(body.doc.words.map((x) => x.w)).toEqual(['good', 'morning', 'hello'])
		expect(body.doc.speakers).toEqual([
			{ speaker: 'speaker_1', entityId: ada, name: 'Ada', label: 'Ada' },
			{ speaker: 'speaker_2', entityId: null, name: null, label: 'Speaker 2' },
		])
		expect((await send('GET', golden)).body.id).toBe(body.id)
	})

	it('refuses a second draft, a run of another recording, a missing run and a missing recording', async () => {
		expect((await create(runOther)).status).toBe(404)
		expect((await create(999)).status).toBe(404)
		expect((await send('POST', golden, {})).status).toBe(400)
		expect((await send('POST', '/api/recordings/nope/golden', { runId: runA })).status).toBe(404)
		await create()
		expect((await create(runB)).status).toBe(409)
	})

	it('applies each edit as a new version', async () => {
		let v = (await create()).body
		const step = async (op, args) => {
			const res = await edit(v.id, op, args)
			expect(res.status).toBe(200)
			expect(res.body.id).toBeGreaterThan(v.id)
			v = res.body
			return v
		}
		expect((await step('retext', { from: 1, to: 2, text: 'evening' })).doc.words.map((x) => x.w)).toEqual([
			'good',
			'evening',
			'hello',
		])
		expect(
			(await step('respeak', { from: 2, to: 3, speaker: 'speaker_3' })).doc.speakers.map((s) => s.speaker),
		).toEqual(['speaker_1', 'speaker_2', 'speaker_3'])
		expect((await step('setIgnore', { from: 0, to: 1, on: true })).doc.words[0].ignore).toBe(true)
		expect((await step('addSpeaker')).doc.speakers).toHaveLength(4)
		expect((await step('mergeSpeakers', { from: 'speaker_4', into: 'speaker_2' })).doc.speakers).toHaveLength(3)
		const named = await step('setIdentity', { speaker: 'speaker_2', entityId: null, name: 'Guest' })
		expect(named.doc.speakers[1]).toMatchObject({ name: 'Guest', label: 'Guest' })
		expect((await step('setNote', { note: 'noisy' })).doc.note).toBe('noisy')
		const done = await step('setComplete', { complete: true })
		expect(done.complete).toBe(true)
		expect((await send('GET', `${golden}/history`)).body).toHaveLength(9)
	})

	it('refuses a stale base with 409 and the latest version', async () => {
		const first = (await create()).body
		const second = (await edit(first.id, 'setNote', { note: 'a' })).body
		const stale = await edit(first.id, 'setNote', { note: 'b' })
		expect(stale.status).toBe(409)
		expect(stale.body.latest.id).toBe(second.id)
		expect(stale.body.latest.doc.note).toBe('a')
		expect((await edit(undefined, 'setNote', { note: 'b' })).status).toBe(409)
	})

	it('locks a golden record that came with the test data', async () => {
		const doc = {
			words: [{ w: 'good', start: 0, end: 0.4, speaker: 'speaker_1' }],
			speakers: [{ speaker: 'speaker_1', entityId: null, name: null }],
			note: '',
			complete: true,
		}
		const id = openGoldens(store.db).save(SHA, doc, { origin: 'imported' })
		expect((await create()).status).toBe(409)
		const { status, body } = await edit(id, 'setNote', { note: 'mine' })
		expect(status).toBe(409)
		expect(body.error).toMatch(/cannot be changed/)
		expect((await edit(id, 'restore', { version: id })).status).toBe(409)
		expect((await send('GET', golden)).body).toMatchObject({ id, origin: 'imported' })
		const linked = await edit(id, 'setIdentity', { speaker: 'speaker_1', entityId: ada })
		expect(linked.status).toBe(200)
		expect(linked.body).toMatchObject({ origin: 'imported', complete: true })
		expect(linked.body.doc.speakers[0]).toMatchObject({ entityId: ada })
		expect(linked.body.doc.words).toEqual(doc.words)
		expect((await edit(linked.body.id, 'setNote', { note: 'mine' })).status).toBe(409)
	})

	it('imports a transcript the user already has as a locked golden record', async () => {
		const truth = {
			speakers: [{ id: 'speaker_1', source: 'Ada' }],
			turns: [{ speaker: 'speaker_1', start: 0, end: 1, text: 'good morning' }],
		}
		const refused = await send('POST', golden, { runId: runA, truth: { hello: 1 } })
		expect(refused.status).toBe(400)
		expect(refused.body.error).toMatch(/transcript not used/)
		expect((await send('GET', golden)).status).toBe(404)
		const { status, body } = await send('POST', golden, { runId: runA, truth })
		expect(status).toBe(201)
		expect(body).toMatchObject({ origin: 'imported', complete: true })
		expect(body.doc.words.map((x) => x.w)).toEqual(['good', 'morning'])
		expect(body.doc.speakers).toEqual([{ speaker: 'speaker_1', entityId: ada, name: 'Ada', label: 'Ada' }])
		expect((await edit(body.id, 'retext', { from: 0, to: 1, text: 'bad' })).status).toBe(409)
	})

	it('refuses bad edits with 400 and saves nothing', async () => {
		const v = (await create()).body
		const bads = [
			['retext', { from: 0, to: 9, text: 'x' }],
			['retext', { from: 0.5, to: 1, text: 'x' }],
			['retext', { from: 0, to: 1, text: 5 }],
			['respeak', { from: 0, to: 1, speaker: 'bob' }],
			['setIgnore', { from: 0, to: 1, on: 'yes' }],
			['mergeSpeakers', { from: 'speaker_1', into: 'speaker_1' }],
			['mergeSpeakers', { from: 'speaker_1', into: 'speaker_7' }],
			['setIdentity', { speaker: 'speaker_1', entityId: 999 }],
			['setIdentity', { speaker: 'speaker_1', name: 7 }],
			['setNote', { note: null }],
			['setComplete', { complete: 'true' }],
			['fly', {}],
		]
		for (const [op, args] of bads) {
			const res = await edit(v.id, op, args)
			expect([op, res.status]).toEqual([op, 400])
			expect(res.body.error).toEqual(expect.any(String))
		}
		expect((await send('GET', `${golden}/history`)).body).toHaveLength(1)
		expect((await edit(v.id, 'setNote', { note: 'ok' })).status).toBe(200)
	})

	it('refuses an edit when there is no record', async () => {
		expect((await edit(1, 'setNote', { note: 'x' })).status).toBe(404)
	})

	it('lists history newest first without docs, and reads one version of this recording only', async () => {
		const first = (await create()).body
		const second = (await edit(first.id, 'setComplete', { complete: true })).body
		const history = (await send('GET', `${golden}/history`)).body
		expect(history.map((h) => [h.id, h.complete, h.origin])).toEqual([
			[second.id, true, 'review'],
			[first.id, false, 'review'],
		])
		expect(history[0].doc).toBeUndefined()
		expect((await send('GET', `${golden}/versions/${first.id}`)).body.complete).toBe(false)
		expect((await send('GET', `${golden}/versions/999`)).status).toBe(404)
		expect((await send('GET', `${golden}/versions/x`)).status).toBe(404)
		await send('POST', `/api/recordings/${OTHER}/golden`, { runId: runOther })
		const other = (await send('GET', `/api/recordings/${OTHER}/golden`)).body
		expect((await send('GET', `${golden}/versions/${other.id}`)).status).toBe(404)
	})

	it('follows a rename, and falls back to the name once the person is deleted', async () => {
		await create()
		bank.rename(ada, 'Hopper')
		expect((await send('GET', golden)).body.doc.speakers[0].label).toBe('Hopper')
		bank.deleteEntity(ada)
		expect((await send('GET', golden)).body.doc.speakers[0].label).toBe('Ada')
	})

	it('marks recordings that have a golden record in the list', async () => {
		await create()
		const list = (await send('GET', '/api/recordings')).body
		expect(list.map((r) => [r.sha256, r.golden])).toEqual([
			[SHA, { complete: false }],
			[OTHER, null],
		])
	})

	it('scores a run against the latest golden and caches by run and version', async () => {
		expect((await send('GET', `/api/runs/${runA}/score`)).status).toBe(404)
		expect((await send('GET', '/api/runs/999/score')).status).toBe(404)
		const v = (await create()).body
		const first = await send('GET', `/api/runs/${runA}/score`)
		expect(first.status).toBe(200)
		expect(first.body).toMatchObject({
			goldenVersion: v.id,
			words: { wer: 0.25 },
			speakers: { cpwer: 0.5 },
			count: { golden: 2, run: 2, right: true },
			identity: { right: 1, total: 1 },
		})
		expect(await send('GET', `/api/runs/${runA}/score`)).toEqual(first)
		expect(engine.calls).toMatchObject({ wer: 1, cpwer: 1 })
		const next = (await edit(v.id, 'setNote', { note: 'n' })).body
		const again = await send('GET', `/api/runs/${runA}/score`)
		expect(again.body.goldenVersion).toBe(next.id)
		expect(engine.calls.wer).toBe(2)
	})

	it("adds the model's names from the newest speakers analysis, and none without one", async () => {
		await create()
		expect((await send('GET', `/api/runs/${runA}/score`)).body).not.toHaveProperty('names')
		const { id } = store.addAnalysis({
			runId: runA,
			task: 'speakers',
			model: 'm',
			prompt: [],
			output: '',
			result: {
				speakers: [
					{ speaker: 'speaker_1', name: 'Ada', evidence: null },
					{ speaker: 'speaker_2', name: 'Lena', evidence: null },
				],
			},
			seconds: 1,
		})
		const { body } = await send('GET', `/api/runs/${runA}/score`)
		expect(body.names).toMatchObject({ analysisId: id, right: 1, wrong: 0, silent: 0 })
		expect(body.names.speakers).toEqual([
			{ speaker: 'speaker_1', expected: 'Ada', run: 'speaker_1', name: 'Ada', result: 'right' },
		])
		expect(body.identity).toMatchObject({ right: 1, total: 1 })
	})

	it('scores identity against the live people', async () => {
		await create()
		expect((await send('GET', `/api/runs/${runA}/score`)).body.identity).toMatchObject({ right: 1, wrong: 0 })
		const grace = bank.createEntity('Grace')
		bank.merge(ada, grace)
		const after = (await send('GET', `/api/runs/${runA}/score`)).body.identity
		expect(after.total).toBe(1)
		expect(engine.calls.wer).toBe(2)
	})

	it('builds the scoreboard: newest run per method, averages over complete goldens only', async () => {
		const a = (await create()).body
		await edit(a.id, 'setComplete', { complete: true })
		await send('POST', `/api/recordings/${OTHER}/golden`, { runId: runOther })
		const { status, body } = await send('GET', '/api/scores')
		expect(status).toBe(200)
		expect(body.recordings.map((r) => [r.name, r.kind, r.duration, r.complete, Object.keys(r.methods)])).toEqual([
			['meeting.wav', 'B', 4, true, ['plain', 'fusion']],
			['call.wav', 'B', 4, false, ['fusion']],
		])
		expect(body.recordings[0].methods.fusion).toEqual({
			runId: runA,
			wer: 0.25,
			cpwer: 0.5,
			countRight: true,
			identityRight: 1,
			identityTotal: 1,
		})
		expect(body.recordings[0].methods.plain.runId).toBe(runB)
		expect(body.averages.fusion).toEqual({
			recordings: 1,
			wer: 0.25,
			cpwer: 0.5,
			countRight: 1,
			identityRight: 1,
			identityTotal: 1,
		})
		expect(Object.keys(body.averages).sort()).toEqual(['fusion', 'plain'])
		const calls = engine.calls.wer
		await send('GET', '/api/scores')
		expect(engine.calls.wer).toBe(calls)
	})

	it('sends null rates for a method with nothing to score and leaves it out of the averages', async () => {
		const a = (await create()).body
		await edit(a.id, 'setComplete', { complete: true })
		await edit(a.id + 1, 'setIgnore', { from: 0, to: 3, on: true })
		const { body } = await send('GET', '/api/scores')
		expect(body.recordings[0].methods.fusion).toMatchObject({ wer: null, cpwer: null })
		expect(body.averages).toEqual({})
		expect((await send('GET', `/api/runs/${runA}/score`)).body.words.wer).toBeNull()
	})

	it('answers 502 when the engine fails, and marks only that cell in the scoreboard', async () => {
		const a = (await create()).body
		await edit(a.id, 'setComplete', { complete: true })
		const wer = engine.wer
		engine.wer = async (reference, hypothesis) => {
			if (reference.length === 3 && hypothesis.length === 2) throw new Error('down')
			return wer(reference, hypothesis)
		}
		const res = await send('GET', `/api/runs/${runB}/score`)
		expect(res).toEqual({ status: 502, body: { error: 'the engine could not score this run' } })
		const { status, body } = await send('GET', '/api/scores')
		expect(status).toBe(200)
		expect(body.recordings[0].methods.plain).toEqual({ runId: runB, error: true })
		expect(body.recordings[0].methods.fusion.wer).toBe(0.25)
		expect(body.averages.plain).toBeUndefined()
	})

	it('restores an earlier version as a new one', async () => {
		const first = (await create()).body
		const second = (await edit(first.id, 'setNote', { note: 'changed' })).body
		expect((await edit(second.id, 'restore', { version: second.id })).body.error).toBe('Nothing to restore.')
		expect((await edit(second.id, 'restore', { version: 999 })).body.error).toBe('No such version.')
		expect((await edit(second.id, 'restore', {})).status).toBe(400)
		await send('POST', `/api/recordings/${OTHER}/golden`, { runId: runOther })
		const foreign = (await send('GET', `/api/recordings/${OTHER}/golden`)).body
		expect((await edit(second.id, 'restore', { version: foreign.id })).status).toBe(400)
		const back = await edit(second.id, 'restore', { version: first.id })
		expect(back.status).toBe(200)
		expect(back.body.id).toBeGreaterThan(second.id)
		expect(back.body.doc.note).toBe('')
		expect((await send('GET', `${golden}/history`)).body).toHaveLength(3)
	})

	it('answers an unexpected failure while saving an edit with 500', async () => {
		const v = (await create()).body
		store.db.exec("create trigger boom before insert on golden_versions begin select raise(abort, 'boom'); end")
		const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
		const res = await edit(v.id, 'setNote', { note: 'x' })
		quiet.mockRestore()
		expect(res).toEqual({ status: 500, body: { error: 'internal error' } })
	})

	it('answers a bug in scoring with 500, not 502', async () => {
		await create()
		engine.wer = async () => ({})
		const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
		const res = await send('GET', `/api/runs/${runA}/score`)
		quiet.mockRestore()
		expect(res.status).toBe(500)
	})

	it('shares one computation between concurrent requests and retries after a failure', async () => {
		await create()
		const [a, b] = await Promise.all([send('GET', `/api/runs/${runA}/score`), send('GET', `/api/runs/${runA}/score`)])
		expect(a).toEqual(b)
		expect(engine.calls.wer).toBe(1)
		const wer = engine.wer
		engine.wer = async () => {
			throw new Error('down')
		}
		const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
		expect((await send('GET', `/api/runs/${runB}/score`)).status).toBe(502)
		engine.wer = wer
		expect((await send('GET', `/api/runs/${runB}/score`)).status).toBe(200)
		quiet.mockRestore()
	})
})
