import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { NOT_HELD } from './analysis/tasks.js'
import { analyze, OUTPUT_BREAK } from './analysis.js'
import { openBank, runLabels } from './bank.js'
import { openStore } from './store.js'

const word = (w, start, speaker) => ({ w, start, end: start + 0.3, p: 0.9, speaker })

const words = [
	word('Hello,', 0.2, 'speaker_1'),
	word("I'm", 0.6, 'speaker_1'),
	word('Nell.', 0.9, 'speaker_1'),
	word('Hi', 2.5, 'speaker_2'),
	word('Nell,', 2.8, 'speaker_2'),
	word('the', 3.1, 'speaker_2'),
	word('boat', 3.4, 'speaker_2'),
	word('leaks.', 3.7, 'speaker_2'),
]

const fakeRun = {
	sha256: 'c0ffee',
	config: { transcript: 'fusion' },
	report: {},
	kind: 'B',
	duration: 5,
	speakers: [{ id: 'speaker_1' }, { id: 'speaker_2' }],
	words,
}

const person = (speaker, entityId) => ({
	speaker,
	entityId,
	status: 'known',
	sim: null,
	margin: null,
	rule: null,
	trail: [],
})

function fakeEngine(text) {
	const calls = []
	return {
		calls,
		llm: async (messages, options) => {
			calls.push({ messages, options })
			return { text, model: 'tiny-model', prompt_tokens: 10, tokens: 5 }
		},
	}
}

describe('analyze', () => {
	let dir
	let store
	let bank
	let runId
	let clockAt
	const now = () => {
		clockAt += 1500
		return clockAt
	}
	beforeEach(async () => {
		dir = await mkdtemp(join(tmpdir(), 'analysis-'))
		store = openStore(join(dir, 'pipeline.db'))
		bank = openBank(store.db)
		runId = store.saveRun(fakeRun, 'boat.wav')
		const nell = bank.createEntity('Nell Hart')
		const other = bank.createEntity('Ruth Bay')
		bank.saveSpeakers(runId, 'c0ffee', [person('speaker_1', nell), person('speaker_2', other)])
		clockAt = 0
	})
	afterEach(async () => {
		store.close()
		await rm(dir, { recursive: true, force: true })
	})

	it('stores a summary with the model, prompt, raw answer and time taken', async () => {
		const engine = fakeEngine(' A leaking boat. ')
		const record = await analyze(runId, 'summary', { store, bank, engine, now })
		expect(engine.calls).toHaveLength(1)
		expect(engine.calls[0].options).toEqual({ maxTokens: 400 })
		const user = engine.calls[0].messages[1].content
		expect(user).toContain("[0:00] Nell Hart: Hello, I'm Nell.")
		expect(user).toContain('[0:02] Ruth Bay: Hi Nell, the boat leaks.')
		expect(record).toMatchObject({
			runId,
			task: 'summary',
			input: null,
			model: 'tiny-model',
			prompt: engine.calls[0].messages,
			output: ' A leaking boat. ',
			result: { text: 'A leaking boat.' },
			seconds: 1.5,
		})
		expect(store.analyses(runId)).toEqual([record])
	})

	it('builds live labels, falling back to the speaker for anyone the bank does not name', () => {
		const stranger = bank.createEntity()
		bank.saveSpeakers(runId + 1, 'c0ffee', [person('speaker_3', stranger)])
		bank.rename(bank.byName('Nell Hart').id, 'Nell Harte')
		expect(runLabels(bank, runId, ['speaker_1', 'speaker_2', 'speaker_3', 'unassigned'])).toEqual({
			speaker_1: 'Nell Harte',
			speaker_2: 'Ruth Bay',
			speaker_3: 'Speaker 3',
			unassigned: 'Unassigned',
		})
		expect(runLabels(bank, runId + 1, ['speaker_3'])).toEqual({ speaker_3: `Unknown ${stranger}` })
	})

	it('shows the live labels after a rename', async () => {
		bank.rename(bank.byName('Ruth Bay').id, 'Ruth Bayes')
		const engine = fakeEngine('ok')
		await analyze(runId, 'summary', { store, bank, engine, now })
		expect(engine.calls[0].messages[1].content).toContain('Ruth Bayes: Hi Nell')
	})

	it('stores the trimmed question for ask', async () => {
		const engine = fakeEngine('It leaks [0:02].')
		const record = await analyze(runId, 'ask', { store, bank, engine, now, input: '  What is wrong?  ' })
		expect(record.input).toBe('What is wrong?')
		expect(engine.calls[0].messages[1].content).toMatch(/Question: What is wrong\?$/)
		expect(record.result).toEqual({ text: 'It leaks [0:02].' })
	})

	it('shows the speakers task only neutral labels and stores the verdicts', async () => {
		const engine = fakeEngine(
			'{"speakers": [{"speaker": "Speaker 1", "name": "Nell", "evidence": "I\'m Nell."}, {"speaker": "Speaker 2", "name": "Ruth", "evidence": "x"}]}',
		)
		const record = await analyze(runId, 'speakers', { store, bank, engine, now })
		const sent = engine.calls[0].messages.map((m) => m.content).join('\n')
		expect(sent).toContain("[0:00] Speaker 1: Hello, I'm Nell.")
		expect(sent).not.toMatch(/Hart|Ruth|Bay/)
		expect(record.result).toEqual({
			speakers: [
				{ speaker: 'speaker_1', name: 'Nell', evidence: "I'm Nell." },
				{ speaker: 'speaker_2', name: null, evidence: null },
			],
			verdicts: [
				{ speaker: 'speaker_1', name: 'Nell', known: 'Nell Hart', verdict: 'agrees' },
				{ speaker: 'speaker_2', name: null, known: 'Ruth Bay', verdict: 'no name heard' },
			],
		})
	})

	it('stores an answer it cannot read with a null result', async () => {
		const record = await analyze(runId, 'speakers', { store, bank, engine: fakeEngine('no idea'), now })
		expect(record.result).toBeNull()
		expect(record.output).toBe('no idea')
		expect(store.analysis(record.id).result).toBeNull()
	})

	it('refuses a missing run, a missing input and an unwanted one, without calling the model', async () => {
		const engine = fakeEngine('x')
		await expect(analyze(999, 'summary', { store, bank, engine, now })).rejects.toThrow('there is no run 999')
		await expect(analyze(runId, 'ask', { store, bank, engine, now })).rejects.toThrow('needs an input')
		await expect(analyze(runId, 'ask', { store, bank, engine, now, input: '  ' })).rejects.toThrow('needs an input')
		await expect(analyze(runId, 'summary', { store, bank, engine, now, input: 'why?' })).rejects.toThrow(
			'takes no input',
		)
		await expect(analyze(runId, 'mood', { store, bank, engine, now })).rejects.toThrow('unknown analysis "mood"')
		expect(engine.calls).toEqual([])
		expect(store.analyses(runId)).toEqual([])
	})

	it('leaves the run and the bank as they were', async () => {
		const run = store.run(runId)
		const people = bank.runSpeakers(runId)
		const entities = bank.entities()
		await analyze(runId, 'speakers', {
			store,
			bank,
			engine: fakeEngine('[{"speaker": "Speaker 2", "name": "Nell", "evidence": "x"}]'),
			now,
		})
		expect(store.run(runId)).toEqual(run)
		expect(bank.runSpeakers(runId)).toEqual(people)
		expect(bank.entities()).toEqual(entities)
	})
})

describe('analyze in parts', () => {
	let dir
	let store
	let bank
	let runId
	let clockAt
	const now = () => {
		clockAt += 1000
		return clockAt
	}
	// 800 turns of about 90 characters: three parts of at most PART_BUDGET.
	const filler = 'we talked about the garden and the river and the weather again today'.split(' ')
	const longWords = Array.from({ length: 800 }, (_, t) => {
		const speaker = t % 2 ? 'speaker_2' : 'speaker_1'
		const said = t === 400 ? ["I'm", 'Nell.', ...filler] : filler
		return said.map((w, i) => word(w, t * 10 + i * 0.4, speaker))
	}).flat()

	function scripted(answer) {
		const calls = []
		return {
			calls,
			llm: async (messages, options) => {
				calls.push({ messages, options })
				return { text: answer(messages, calls.length), model: 'tiny-model' }
			},
		}
	}
	const partOf = (messages) => messages.map((m) => m.content).join('\n')

	beforeEach(async () => {
		dir = await mkdtemp(join(tmpdir(), 'analysis-parts-'))
		store = openStore(join(dir, 'pipeline.db'))
		bank = openBank(store.db)
		runId = store.saveRun({ ...fakeRun, duration: 5000, words: longWords }, 'long.wav')
		bank.saveSpeakers(runId, 'c0ffee', [person('speaker_1', bank.createEntity('Nell Hart'))])
		clockAt = 0
	})
	afterEach(async () => {
		store.close()
		await rm(dir, { recursive: true, force: true })
	})

	it('summarises each part in order, then the summaries, and stores every call', async () => {
		const engine = scripted((_, n) => `summary ${n}`)
		const record = await analyze(runId, 'summary', { store, bank, engine, now })
		expect(engine.calls).toHaveLength(4)
		const sent = engine.calls.map((c) => partOf(c.messages))
		expect(sent.slice(0, 3).map((t) => t.match(/part \d of 3/)[0])).toEqual([
			'part 1 of 3',
			'part 2 of 3',
			'part 3 of 3',
		])
		const shown = sent.slice(0, 3).flatMap((t) => t.match(/^\[\d+:\d\d\] .*$/gm))
		expect(shown).toHaveLength(800)
		expect(shown[0]).toMatch(/^\[0:00\] Nell Hart: we talked/)
		expect(sent[3]).toContain('summary 1\n\nsummary 2\n\nsummary 3')
		expect(record).toMatchObject({
			task: 'summary',
			model: 'tiny-model',
			prompt: engine.calls.map((c) => c.messages),
			output: ['summary 1', 'summary 2', 'summary 3', 'summary 4'].join(OUTPUT_BREAK),
			result: { text: 'summary 4', parts: 3 },
			seconds: 1,
		})
		expect(store.analyses(runId)).toEqual([record])
	})

	it('answers a question from the parts that hold it, by one more call', async () => {
		const engine = scripted((_, n) => (n === 2 ? `Not there.\n${NOT_HELD}` : `Answer ${n} [0:00].`))
		const record = await analyze(runId, 'ask', { store, bank, engine, now, input: 'Who talks?' })
		expect(engine.calls).toHaveLength(4)
		expect(partOf(engine.calls[3].messages)).toContain('Answer 1 [0:00].\n\nAnswer 3 [0:00].')
		expect(record.result).toEqual({ text: 'Answer 4 [0:00].', parts: 3 })
		expect(record.prompt).toHaveLength(4)
	})

	it('says the transcript does not hold the answer when every part sets it aside, with no extra call', async () => {
		const engine = scripted(() => NOT_HELD)
		const record = await analyze(runId, 'ask', { store, bank, engine, now, input: 'Who won?' })
		expect(engine.calls).toHaveLength(3)
		expect(record.result).toEqual({ text: 'The transcript does not hold the answer.', parts: 3 })
		expect(record.output).toBe([NOT_HELD, NOT_HELD, NOT_HELD].join(OUTPUT_BREAK))
	})

	it('takes each speaker name from the first part that gives one the guard accepts', async () => {
		const engine = scripted((_, n) =>
			JSON.stringify({
				speakers: [
					// Parts 1 and 3 give names their own part does not hold; only part 2's passes the guard.
					{ speaker: 'Speaker 1', name: ['Zed', 'Nell', 'Nella'][n - 1], evidence: `part ${n}` },
					{ speaker: 'Speaker 2', name: null, evidence: null },
				],
			}),
		)
		const record = await analyze(runId, 'speakers', { store, bank, engine, now })
		expect(engine.calls).toHaveLength(3)
		expect(engine.calls.map((c) => partOf(c.messages).includes("I'm Nell."))).toEqual([false, true, false])
		expect(engine.calls.map((c) => partOf(c.messages)).join('\n')).not.toContain('Nell Hart')
		expect(record.result).toEqual({
			speakers: [
				{ speaker: 'speaker_1', name: 'Nell', evidence: 'part 2' },
				{ speaker: 'speaker_2', name: null, evidence: null },
			],
			parts: 3,
			verdicts: [
				{ speaker: 'speaker_1', name: 'Nell', known: 'Nell Hart', verdict: 'agrees' },
				{ speaker: 'speaker_2', name: null, known: null, verdict: 'no name heard' },
			],
		})
	})
})
