import { access, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { defaultDataDir, ingest, sha256 } from '../../src/data.js'
import { createEngine } from '../../src/engine.js'
import { run } from '../../src/run.js'

const dataDir = defaultDataDir()
const engine = createEngine()
const LIMIT = { fusion: 0.08, mixAssign: 0.12 }
const LIVE = 'inbox/_live'

const cases = [
	['solo', 'mixed.wav', 'A'],
	['two', 'mixed.wav', 'B'],
	['three', 'mixed.wav', 'B'],
	['four', 'mixed.wav', 'B'],
	['two', 'split.wav', 'C'],
].flatMap(([scenario, file, kind]) => Object.keys(LIMIT).map((method) => ({ scenario, file, kind, method })))

const fixture = ({ scenario, file }) => join(dataDir, 'fixtures', scenario, file)
const exists = (path) =>
	access(join(dataDir, path)).then(
		() => true,
		() => false,
	)
// A twenty-minute two-voice recording from pnpm testset:long; its case is skipped when that set is not built.
const LONG = 'testset/long/talk20/mixed.wav'
const longBuilt = await exists(LONG)

// Every path the test may create, parents first; whatever was already there is left alone.
let created = []
beforeAll(async () => {
	const files = [...cases.map(fixture), ...(longBuilt ? [join(dataDir, LONG)] : [])]
	const hashes = await Promise.all(files.map(sha256))
	const paths = ['inbox', LIVE, 'audio', ...hashes.map((h) => `audio/${h}`)]
	created = []
	for (const path of new Set(paths)) if (!(await exists(path))) created.push(path)
})

const table = []
afterAll(async () => {
	const columns = Object.keys(table[0] ?? {})
	const width = columns.map((k) => Math.max(k.length, ...table.map((row) => String(row[k]).length)))
	const line = (cells) => cells.map((cell, i) => String(cell).padEnd(width[i])).join('  ')
	// Written past Vitest's console capture so the table shows when every case passes.
	process.stdout.write(`\n${[line(columns), ...table.map((row) => line(columns.map((k) => row[k])))].join('\n')}\n`)
	for (const path of created) await rm(join(dataDir, path), { recursive: true, force: true })
})

async function truthWords(scenario) {
	const truth = JSON.parse(await readFile(join(dataDir, 'fixtures', scenario, 'truth.json'), 'utf8'))
	const words = truth.turns.flatMap((t) =>
		t.text
			.split(/\s+/)
			.filter(Boolean)
			.map((w) => ({ w, speaker: t.speaker })),
	)
	return { speakers: truth.speakers.length, words }
}

describe('the live engine on the fixtures', () => {
	it.each(cases)('$scenario/$file with $method', async (c) => {
		const started = Date.now()
		const inbox = await ingest(fixture(c), dataDir, `${LIVE}/${c.scenario}`)
		const out = await run(inbox, { transcript: c.method }, { engine })

		const truth = await truthWords(c.scenario)
		const hypothesis = out.words.map(({ w, speaker }) => ({ w, speaker }))
		const { cpwer } = await engine.cpwer(truth.words, hypothesis)
		table.push({
			case: `${c.scenario}/${c.file}`,
			method: c.method,
			kind: out.kind,
			speakers: `${out.speakers.length}/${truth.speakers}`,
			cpwer: Number(cpwer.toFixed(3)),
			passes: out.passes,
			seconds: Number(((Date.now() - started) / 1000).toFixed(1)),
			survivor: out.edits.filter((e) => e.stage === 'survivor').length,
		})

		expect(out.kind).toBe(c.kind)
		expect(out.speakers).toHaveLength(truth.speakers)
		expect(out.words.filter((w) => w.speaker === 'unassigned')).toEqual([])
		expect(cpwer).toBeLessThan(LIMIT[c.method])
	})
})

describe('the live engine on a long recording', () => {
	it.skipIf(!longBuilt)('talk20 by mixAssign finishes with 2 speakers', async () => {
		const inbox = await ingest(join(dataDir, LONG), dataDir, `${LIVE}/talk20`)
		const out = await run(inbox, { transcript: 'mixAssign' }, { engine })
		expect(out.report.duration).toBeGreaterThan(1000)
		expect(out.speakers).toHaveLength(2)
	})
})
