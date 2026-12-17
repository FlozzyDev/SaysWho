import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { scoreMain } from './cli.js'
import { openStoreIn } from './data.js'
import { openGoldens } from './golden.js'

const sha = `b3${'0'.repeat(62)}`
const words = [
	{ w: 'hello', start: 0, end: 0.4, speaker: 'speaker_1' },
	{ w: 'there', start: 0.5, end: 0.7, speaker: 'speaker_1' },
]
const engine = {
	wer: async (reference) => ({
		wer: 0,
		hits: reference.length,
		substitutions: 0,
		deletions: 0,
		insertions: 0,
		reference_length: reference.length,
		alignment: reference.map((_, i) => ({ type: 'same', ref: i, hyp: i })),
		skipped: { reference: [], hypothesis: [] },
	}),
	cpwer: async () => ({ cpwer: 0, assignment: {} }),
}

const saveRun = (store, transcript) =>
	store.saveRun(
		{ sha256: sha, duration: 1, kind: 'A', report: {}, config: { transcript }, words, speakers: [] },
		'a.wav',
	)

const addAnalysis = (store, runId, task, name) =>
	store.addAnalysis({
		runId,
		task,
		model: 'm',
		prompt: [],
		output: '',
		result: { speakers: [{ speaker: 'speaker_1', name, evidence: null }] },
		seconds: 1,
	})

it("score prints the model's names from the newest speakers analysis, only for a run that has one", async () => {
	const root = await mkdtemp(join(tmpdir(), 'score-names-'))
	const log = []
	const spy = vi.spyOn(console, 'log').mockImplementation((line) => log.push(line))
	try {
		const store = await openStoreIn(join(root, 'data'))
		const first = saveRun(store, 'fusion')
		saveRun(store, 'mixAssign')
		const goldens = openGoldens(store.db)
		const draft = goldens.draftFrom(store.run(first).result, [])
		goldens.save(sha, { ...draft, speakers: [{ speaker: 'speaker_1', entityId: null, name: 'Margaret' }] })
		addAnalysis(store, first, 'speakers', 'Lena')
		const newest = addAnalysis(store, first, 'speakers', 'Maggie').id
		addAnalysis(store, first, 'summary', null)
		store.close()

		expect(await scoreMain([sha], { cwd: root, env: { DATA_DIR: 'data' }, engine })).toBe(0)
		expect(log).toHaveLength(2)
		expect(log[0]).not.toMatch(/model names/)
		expect(log[1].split('\n')[1]).toBe(`  model names (analysis ${newest})  1 right, 0 wrong, 0 silent`)
	} finally {
		spy.mockRestore()
		await rm(root, { recursive: true, force: true })
	}
})
