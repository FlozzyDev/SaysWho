import { access, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { openBank } from '../../src/bank.js'
import { defaultDataDir, ingest, keepRun, sha256 } from '../../src/data.js'
import { createEngine } from '../../src/engine.js'
import { enroll } from '../../src/enroll.js'
import { run } from '../../src/run.js'
import { openStore } from '../../src/store.js'

const dataDir = defaultDataDir()
const engine = createEngine()
const LIVE = 'inbox/_live_identity'
const CONFIG = { transcript: 'mixAssign' }

const ENROLLED = { 121: 'Mara Quill', 61: 'Osric Penn', 260: 'Liesl Dunmore', 1221: 'Tobin Hale', 672: 'Wren Calloway' }
const DISTRACTORS = ['1221', '672']
const WITHHELD = '237'
const SCENARIOS = ['two', 'three', 'four']

const enrolClip = (id) => join(dataDir, 'fixtures', 'enroll', `${id}.wav`)
const mixed = (scenario) => join(dataDir, 'fixtures', scenario, 'mixed.wav')
const exists = (path) =>
	access(join(dataDir, path)).then(
		() => true,
		() => false,
	)

// Every path the test may create under the data root, parents first; whatever was already there is left alone.
let created = []
let tmp
const stores = []
async function freshBank() {
	const store = openStore(join(tmp, `identity-${stores.length}.db`))
	stores.push(store)
	return { store, bank: openBank(store.db) }
}

beforeAll(async () => {
	tmp = await mkdtemp(join(tmpdir(), 'identity-live-'))
	const sources = [...Object.keys(ENROLLED).map(enrolClip), ...SCENARIOS.map(mixed)]
	const hashes = await Promise.all(sources.map(sha256))
	const paths = ['inbox', LIVE, 'audio', ...hashes.map((h) => `audio/${h}`)]
	created = []
	for (const path of new Set(paths)) if (!(await exists(path))) created.push(path)
})

const table = []
afterAll(async () => {
	const columns = Object.keys(table[0] ?? {})
	const width = columns.map((k) => Math.max(k.length, ...table.map((row) => String(row[k]).length)))
	const line = (cells) => cells.map((cell, i) => String(cell).padEnd(width[i])).join('  ')
	process.stdout.write(`\n${[line(columns), ...table.map((row) => line(columns.map((k) => row[k])))].join('\n')}\n`)
	for (const store of stores) store.close()
	if (tmp) await rm(tmp, { recursive: true, force: true })
	for (const path of created) await rm(join(dataDir, path), { recursive: true, force: true })
})

async function truthOf(scenario) {
	const truth = JSON.parse(await readFile(join(dataDir, 'fixtures', scenario, 'truth.json'), 'utf8'))
	const source = new Map(truth.speakers.map((s) => [s.id, s.source]))
	return { turns: truth.turns.map((t) => ({ ...t, source: source.get(t.speaker) })), sources: [...source.values()] }
}

// The truth speaker whose turns hold most of a pipeline speaker's words, by word midpoint.
function truthSource(words, speaker, turns) {
	const counts = new Map()
	for (const w of words.filter((x) => x.speaker === speaker)) {
		const mid = (w.start + w.end) / 2
		const turn = turns.find((t) => mid >= t.start && mid <= t.end)
		if (turn) counts.set(turn.source, (counts.get(turn.source) ?? 0) + 1)
	}
	return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}

const round = (x) => (x == null ? '-' : Number(x.toFixed(3)))

// Processes one scenario, saves the run and returns each speaker with the truth id it maps to. `wrong` is the best
// similarity to any entity other than `expected(source)`, searched the way the identity stage searches.
async function processScenario(scenario, { store, bank, config = CONFIG, expected = () => null }) {
	const file = await ingest(mixed(scenario), dataDir, `${LIVE}/${scenario}`)
	const out = await run(file, config, { engine, bank })
	const truth = await truthOf(scenario)
	const rows = out.people.map((p) => {
		const source = truthSource(out.words, p.speaker, truth.turns)
		const sample = out.samples.find((s) => s.meta.speaker === p.speaker)
		const right = expected(source)
		const wrong = sample
			? (bank.search(sample.vector, { exclude: out.sha256 }).find((h) => h.entityId !== right)?.sim ?? null)
			: null
		return { ...p, source, wrong }
	})
	keepRun(store, bank, out, `${scenario}/mixed.wav`)
	for (const r of rows) {
		table.push({
			recording: scenario,
			speaker: r.speaker,
			truth: r.source,
			label: r.label,
			status: r.status,
			sim: round(r.sim),
			margin: round(r.margin),
			wrong: round(r.wrong),
			rule: r.rule ?? '-',
		})
	}
	expect(rows.map((r) => r.source).sort()).toEqual([...truth.sources].sort())
	return { out, rows, truth }
}

describe('the bank on the live engine', () => {
	const ids = {}
	let unknown = null
	let entitiesAfterThree = null
	let ctx

	it('enrols five voices and withholds one', async () => {
		ctx = await freshBank()
		for (const [source, name] of Object.entries(ENROLLED)) {
			const file = await ingest(enrolClip(source), dataDir, `${LIVE}/enroll`)
			ids[source] = (await enroll(file, name, { engine, bank: ctx.bank })).entityId
		}
		expect(ctx.bank.entities().map((e) => e.name)).toEqual(Object.values(ENROLLED))
	})

	const expected = (source) => ids[source] ?? (source === WITHHELD ? unknown : null)

	function checkCommon(rows) {
		const distractorIds = DISTRACTORS.map((s) => ids[s])
		for (const r of rows) {
			expect(distractorIds, `${r.speaker} was given a distractor`).not.toContain(r.entityId)
			if (r.source in ENROLLED) {
				expect({ speaker: r.speaker, status: r.status, label: r.label }).toEqual({
					speaker: r.speaker,
					status: 'known',
					label: ENROLLED[r.source],
				})
				expect(r.entityId).toBe(ids[r.source])
			}
		}
	}

	it('two: both enrolled speakers are named', async () => {
		const { rows } = await processScenario('two', { ...ctx, expected })
		checkCommon(rows)
	})

	it('three: the withheld speaker becomes a new unnamed entity', async () => {
		const before = new Set(ctx.bank.entities().map((e) => e.id))
		const { rows } = await processScenario('three', { ...ctx, expected })
		checkCommon(rows)
		const stranger = rows.find((r) => r.source === WITHHELD)
		expect(stranger.status).toBe('new')
		expect(before.has(stranger.entityId)).toBe(false)
		expect(ctx.bank.entity(stranger.entityId).name).toBeNull()
		expect(ctx.bank.entity(stranger.entityId).samples).toBe(1)
		unknown = stranger.entityId
		entitiesAfterThree = ctx.bank.entities().length
	})

	it('four: the withheld speaker is recognised as the same unknown', async () => {
		expect(unknown).not.toBeNull()
		const { rows } = await processScenario('four', { ...ctx, expected })
		checkCommon(rows)
		const stranger = rows.find((r) => r.source === WITHHELD)
		expect(stranger.status).toBe('known')
		expect(stranger.entityId).toBe(unknown)
		expect(ctx.bank.entities()).toHaveLength(entitiesAfterThree)
	})
})

describe('hints on an empty bank', () => {
	it('two: the first speaker by the hint, the other as the last one left', async () => {
		const ctx = await freshBank()
		const truth = await truthOf('two')
		const firstSource = truth.turns[0].source
		const names = Object.fromEntries(truth.sources.map((s, i) => [s, ['Ines Farrow', 'Jory Blake'][i]]))
		const config = { ...CONFIG, people: Object.values(names), first: names[firstSource] }
		const { rows } = await processScenario('two', { ...ctx, config })

		for (const r of rows) {
			expect({ speaker: r.speaker, status: r.status, label: r.label, rule: r.rule }).toEqual({
				speaker: r.speaker,
				status: 'known',
				label: names[r.source],
				rule: r.source === firstSource ? 'first_speaker' : 'last one left',
			})
			expect(ctx.bank.entity(r.entityId).samples).toBe(1)
		}
	})
})
