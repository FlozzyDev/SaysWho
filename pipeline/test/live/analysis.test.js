import { access, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { analyze } from '../../src/analysis.js'
import { openBank } from '../../src/bank.js'
import { defaultDataDir, ingest, keepRun, sha256 } from '../../src/data.js'
import { createEngine } from '../../src/engine.js'
import { run } from '../../src/run.js'
import { openStore } from '../../src/store.js'

const dataDir = defaultDataDir()
const engine = createEngine()
const LIVE = 'inbox/_live_analysis'
const CONFIG = { transcript: 'mixAssign' }
const VERDICTS = ['agrees', 'differs', 'suggestion', 'no name heard']

const mixed = (scenario) => join(dataDir, 'fixtures', scenario, 'mixed.wav')
const exists = (path) =>
	access(join(dataDir, path)).then(
		() => true,
		() => false,
	)
const words = (text) => text.split(/\s+/).filter(Boolean)

// Every path the test may create under the data root, parents first; whatever was already there is left alone.
let created = []
let tmp
let store
let bank

beforeAll(async () => {
	tmp = await mkdtemp(join(tmpdir(), 'analysis-live-'))
	store = openStore(join(tmp, 'analysis.db'))
	bank = openBank(store.db)
	const hashes = await Promise.all(['two', 'three'].map((s) => sha256(mixed(s))))
	created = []
	for (const path of new Set(['inbox', LIVE, 'audio', ...hashes.map((h) => `audio/${h}`)]))
		if (!(await exists(path))) created.push(path)
})

afterAll(async () => {
	store?.close()
	if (tmp) await rm(tmp, { recursive: true, force: true })
	for (const path of created) await rm(join(dataDir, path), { recursive: true, force: true })
})

async function processRun(scenario) {
	const file = await ingest(mixed(scenario), dataDir, `${LIVE}/${scenario}`)
	const out = await run(file, CONFIG, { engine, bank })
	return { out, runId: keepRun(store, bank, out, `${scenario}/mixed.wav`) }
}

async function timed(label, task, runId, input) {
	const record = await analyze(runId, task, { store, bank, engine, input })
	process.stdout.write(`${label}: ${record.seconds.toFixed(1)} s (${record.model})\n`)
	return record
}

describe('analysis on the live engine', () => {
	let runId
	let speakers

	it('summarises a run and leaves the run as it was', async () => {
		const done = await processRun('two')
		runId = done.runId
		speakers = done.out.speakers.map((s) => s.id)
		const before = structuredClone(store.run(runId))

		const record = await timed('summary', 'summary', runId)
		process.stdout.write(`\nSUMMARY\n${record.result.text}\n`)

		expect(words(record.result.text).length).toBeGreaterThanOrEqual(20)
		expect(record.model).toBeTruthy()
		expect(record.prompt.length).toBeGreaterThan(0)
		expect(JSON.stringify(record.prompt)).toContain('Transcript:')
		expect(store.run(runId)).toEqual(before)
	})

	it('gives one verdict per speaker', async () => {
		const record = await timed('speakers', 'speakers', runId)
		expect(record.result.speakers.map((s) => s.speaker)).toEqual(speakers)
		expect(record.result.verdicts).toHaveLength(speakers.length)
		for (const v of record.result.verdicts) expect(VERDICTS).toContain(v.verdict)
	})

	it('answers a question the transcript can answer and one it cannot', async () => {
		const inside = await timed('ask (in the recording)', 'ask', runId, 'What does the speaker say a hotel is?')
		const outside = await timed(
			'ask (not in the recording)',
			'ask',
			runId,
			'What did they say about the football match?',
		)
		process.stdout.write(
			`\nANSWER, in the recording\n${inside.result.text}\n\nANSWER, not in the recording\n${outside.result.text}\n`,
		)
		expect(inside.result.text.length).toBeGreaterThan(0)
		expect(outside.result.text.length).toBeGreaterThan(0)
	})

	it('brings the speech models back for the next recording', async () => {
		const { out } = await processRun('three')
		expect(out.speakers).toHaveLength(3)
		expect((await engine.health()).loaded).toBe('speech')
	})
})
