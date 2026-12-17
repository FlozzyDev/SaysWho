import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { openBank } from './bank.js'
import { analyzeMain, parseAnalyze, savedLine } from './cli.js'
import { openStoreIn } from './data.js'

describe('parseAnalyze', () => {
	it('defaults to the summary of the latest run', () => {
		expect(parseAnalyze(['a.wav'])).toEqual({ target: 'a.wav', task: 'summary' })
	})

	it('reads a run, a task and a question', () => {
		expect(parseAnalyze(['a.wav', '--run', '7', '--task', 'speakers'])).toEqual({
			target: 'a.wav',
			runId: 7,
			task: 'speakers',
		})
		expect(parseAnalyze(['a.wav', '--ask', 'Who won?'])).toEqual({ target: 'a.wav', task: 'ask', input: 'Who won?' })
	})

	it.each([
		[[], 'usage: analyze'],
		[['a.wav', '--ask', 'why?', '--task', 'summary'], 'usage: analyze'],
		[['a.wav', '--run', 'latest'], '--run must be a run id'],
		[['a.wav', '--loud'], "Unknown option '--loud'"],
	])('refuses %j', (argv, message) => {
		expect(() => parseAnalyze(argv)).toThrow(message)
	})
})

describe('analyzeMain', () => {
	const sha = `d4${'0'.repeat(62)}`
	const other = `d5${'0'.repeat(62)}`
	const words = [
		{ w: "I'm", start: 0, end: 0.3, speaker: 'speaker_1' },
		{ w: 'Ivo.', start: 0.4, end: 0.7, speaker: 'speaker_1' },
		{ w: 'Hello', start: 2, end: 2.3, speaker: 'speaker_2' },
	]
	const saveRun = (store, hash = sha, extra = {}) =>
		store.saveRun(
			{
				sha256: hash,
				duration: 3,
				kind: 'B',
				report: {},
				config: { transcript: 'fusion' },
				words,
				speakers: [{ id: 'speaker_1' }, { id: 'speaker_2' }],
				...extra,
			},
			'a.wav',
		)

	async function withData(argv, text, check) {
		const root = await mkdtemp(join(tmpdir(), 'analyze-main-'))
		const out = { log: [], error: [] }
		const spies = ['log', 'error'].map((k) => vi.spyOn(console, k).mockImplementation((line) => out[k].push(line)))
		const calls = []
		const engine = {
			llm: async (messages) => {
				calls.push(messages)
				return { text, model: 'tiny-model' }
			},
		}
		try {
			let store = await openStoreIn(join(root, 'data'))
			saveRun(store)
			const latest = saveRun(store)
			saveRun(store, other, { speakers: undefined, words: [] })
			const bank = openBank(store.db)
			const id = bank.createEntity('Pia Moss')
			bank.saveSpeakers(latest, sha, [
				{ speaker: 'speaker_2', entityId: id, status: 'known', sim: null, margin: null, rule: null, trail: [] },
			])
			store.close()
			const code = await analyzeMain(argv, { cwd: root, env: { DATA_DIR: 'data' }, engine })
			store = await openStoreIn(join(root, 'data'))
			const saved = [1, 2, 3].flatMap((runId) => store.analyses(runId))
			store.close()
			await check(code, out, { calls, saved })
		} finally {
			for (const spy of spies) spy.mockRestore()
			await rm(root, { recursive: true, force: true })
		}
	}

	it('prints the summary of the latest run and saves it', async () => {
		await withData([sha.slice(0, 8)], 'A short hello.', (code, out, { calls, saved }) => {
			expect(code).toBe(0)
			expect(out.log).toEqual(['A short hello.'])
			expect(calls[0][1].content).toContain('[0:02] Pia Moss: Hello')
			expect(saved).toMatchObject([{ id: 1, runId: 2, task: 'summary' }])
			expect(out.error[0]).toMatch(/^run 2, tiny-model, \d+\.\d s, saved as analysis 1$/)
		})
	})

	it('prints one line per speaker with name, verdict and evidence', async () => {
		const answer = '[{"speaker": "Speaker 1", "name": "Ivo", "evidence": "I\'m Ivo."}]'
		await withData([sha, '--task', 'speakers', '--run', '1'], answer, (code, out, { saved }) => {
			expect(code).toBe(0)
			expect(out.log).toEqual([
				"Speaker 1 (Speaker 1)  Ivo  suggestion  'I'm Ivo.'\nSpeaker 2 (Speaker 2)  -  no name heard",
			])
			expect(saved[0].runId).toBe(1)
		})
	})

	it('answers a question', async () => {
		await withData([sha, '--ask', 'Who greets?'], 'Speaker 2 [0:02].', (code, out, { calls, saved }) => {
			expect(code).toBe(0)
			expect(out.log).toEqual(['Speaker 2 [0:02].'])
			expect(calls[0][1].content).toMatch(/Question: Who greets\?$/)
			expect(saved[0]).toMatchObject({ task: 'ask', input: 'Who greets?' })
		})
	})

	it('prints the raw answer when it cannot be read', async () => {
		await withData([sha, '--task', 'speakers'], 'no idea', (code, out, { saved }) => {
			expect(code).toBe(0)
			expect(out.log).toEqual(['the answer could not be read; the model said:\nno idea'])
			expect(saved[0].result).toBeNull()
		})
	})

	it('prints the analysis of a run with no speakers', async () => {
		await withData([other, '--task', 'speakers'], '{"speakers": []}', (code, out, { saved }) => {
			expect(code).toBe(0)
			expect(out.log).toEqual([''])
			expect(saved).toMatchObject([{ runId: 3, result: { speakers: [], verdicts: [] } }])
		})
	})

	it('refuses a run of another recording and an unknown task', async () => {
		await withData([sha, '--run', '3'], 'x', (code, out, { calls }) => {
			expect(code).toBe(1)
			expect(out.error).toEqual([`error: run 3 is not a run of ${sha}`])
			expect(calls).toEqual([])
		})
		await withData([sha, '--task', 'mood'], 'x', (code, out) => {
			expect(code).toBe(1)
			expect(out.error[0]).toMatch(/^error: unknown analysis "mood"/)
		})
	})
})

describe('savedLine', () => {
	const record = { id: 4, runId: 2, model: 'tiny-model', seconds: 12.34 }
	it('names the parts only when there were more than one', () => {
		expect(savedLine({ ...record, result: { text: 'x', parts: 3 } })).toBe(
			'run 2, tiny-model, in 3 parts, 12.3 s, saved as analysis 4',
		)
		expect(savedLine({ ...record, result: { text: 'x' } })).toBe('run 2, tiny-model, 12.3 s, saved as analysis 4')
		expect(savedLine({ ...record, result: null })).toBe('run 2, tiny-model, 12.3 s, saved as analysis 4')
	})
})
