import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { openBank, peopleOf } from './bank.js'
import { ingest, keepRun } from './data.js'
import { enroll } from './enroll.js'
import { openGoldens } from './golden.js'
import { truthToGolden } from './importTruth.js'
import { run } from './run.js'
import { scoreRun } from './score.js'
import { openStore } from './store.js'
import { reportLines, WINDOW_S, windowErrors } from './testsetReport.js'

export const SETS = ['phone', 'ami', 'long']
export const METHODS = ['fusion', 'mixAssign']
// Golden words at the start of each turn checked for being lost, against the rest of the turn.
export const TURN_HEAD = 3
export const DB_FILE = 'testset.db'
export const INBOX = 'inbox/testset'

const USAGE = 'usage: testset [--set phone|ami|long|all] [--fresh]'
// Recordings whose enrolment clips were cut from speech inside them: nothing else of those voices is on
// disk, so naming them proves little. Their identity is printed but left out of the totals.
export const OWN_CLIPS = ['long/meeting10']

export function parse(argv) {
	const { values } = parseArgs({
		args: argv,
		options: { set: { type: 'string', default: 'all' }, fresh: { type: 'boolean', default: false } },
	})
	if (values.set !== 'all' && !SETS.includes(values.set)) throw new Error(USAGE)
	return { sets: values.set === 'all' ? SETS : [values.set], fresh: values.fresh }
}

// Each distinct enrolment list (a phone call's two clips, a meeting group's four) has its last speaker withheld,
// so every list tests one unknown voice. Clips are given relative to the set's folder.
export function enrolPlan(truths) {
	const enrol = []
	const withheld = []
	const seen = new Set()
	for (const truth of truths) {
		const entries = Object.entries(truth.enrollment ?? {})
		const key = JSON.stringify(entries)
		if (!entries.length || seen.has(key)) continue
		seen.add(key)
		entries.forEach(([source, clip], i) => {
			if (enrol.some((e) => e.source === source) || withheld.includes(source)) return
			if (i === entries.length - 1) withheld.push(source)
			else enrol.push({ source, clip })
		})
	}
	return { enrol, withheld }
}

// The engine's kind for a test file: the two-channel phone file is split, everything else one mix.
export const expectedKind = (file) => (file === 'split.wav' ? 'C' : 'B')

// The diff's golden cells, each with whether it is one of the first TURN_HEAD words of its golden turn. The diff is
// in golden order, so a change of golden speaker starts a turn.
export function markHeads(diff) {
	let speaker = null
	let at = 0
	return diff
		.filter((cell) => cell.golden)
		.map((cell) => {
			at = cell.golden.speaker === speaker ? at + 1 : 0
			speaker = cell.golden.speaker
			return { cell, head: at < TURN_HEAD }
		})
}

// Golden words lost (deleted) in the first TURN_HEAD words of each golden turn, and in the rest.
export function turnHeadLoss(diff) {
	const head = { missed: 0, total: 0 }
	const rest = { missed: 0, total: 0 }
	for (const { cell, head: isHead } of markHeads(diff)) {
		const bucket = isHead ? head : rest
		bucket.total++
		if (cell.type === 'missed') bucket.missed++
	}
	return { head, rest }
}

const countBy = (items, key) => {
	const out = new Map()
	for (const x of items) out.set(key(x), (out.get(key(x)) ?? 0) + 1)
	return out
}

const most = (counts) => [...counts].sort((a, b) => b[1] - a[1])[0]

// Where an unmatched speaker's words went: for a run speaker, whose golden words it holds; for a golden speaker,
// which run speaker took its words. From the diff's paired cells.
function mostlyOf(diff, from, to, speaker) {
	const cells = diff.filter((c) => c.golden && c.run && c[from].speaker === speaker)
	const top = most(countBy(cells, (c) => c[to].speaker))
	return top ? `${top[0]}'s` : 'nobody'
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

// who: golden speaker -> {source, enrolled, withheld}
export function problems({ score, kind, expected, who, people }) {
	const out = []
	if (kind !== expected) out.push(`kind ${kind}, expected ${expected}`)
	const { run: found, golden: wanted } = score.count
	if (found !== wanted)
		out.push(`${found} speakers for ${wanted} (${Math.abs(found - wanted)} too ${found > wanted ? 'many' : 'few'})`)
	const runWords = countBy(
		score.diff.filter((c) => c.run),
		(c) => c.run.speaker,
	)
	const goldenWords = countBy(
		score.diff.filter((c) => c.golden),
		(c) => c.golden.speaker,
	)
	for (const s of score.mapping.unmatchedRun) {
		out.push(
			`extra ${s} (${plural(runWords.get(s) ?? 0, 'word')}, mostly ${mostlyOf(score.diff, 'run', 'golden', s)}): split`,
		)
	}
	for (const s of score.mapping.unmatchedGolden) {
		const into = mostlyOf(score.diff, 'golden', 'run', s)
		out.push(`truth ${s} (${plural(goldenWords.get(s) ?? 0, 'word')}) has no speaker, its words mostly ${into}: merged`)
	}
	const personOf = new Map(people.map((p) => [p.speaker, p]))
	for (const { golden, run } of score.mapping.pairs) {
		const w = who[golden]
		const p = personOf.get(run)
		if (!w || !p) continue
		if (!w.enrolled && p.name != null) out.push(`${w.withheld ? 'withheld' : 'unenrolled'} ${w.source} named ${p.name}`)
	}
	for (const s of score.identity.speakers) {
		if (s.result === 'missed') out.push(`enrolled ${who[s.speaker].source} left unknown`)
		if (s.result === 'wrong') out.push(`enrolled ${who[s.speaker].source} named ${personOf.get(s.run)?.name}`)
	}
	return out
}

export async function recordingsOf(setDir) {
	const dirs = (await readdir(setDir, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name)
	const out = []
	for (const dir of dirs.sort()) {
		const truth = JSON.parse(await readFile(join(setDir, dir, 'truth.json'), 'utf8'))
		const files = (await readdir(join(setDir, dir))).filter((f) => f.endsWith('.wav') && !f.startsWith('enroll_'))
		out.push({ dir, truth, files: files.sort() })
	}
	return out
}

const present = (path) =>
	readdir(path).then(
		() => true,
		() => false,
	)

async function enrolSet(set, setDir, truths, { dataDir, engine, bank, log }) {
	const plan = enrolPlan(truths)
	const entities = {}
	for (const { source, clip } of plan.enrol) {
		const name = source
		const existing = bank.byName(name)
		if (existing) {
			entities[source] = { entityId: existing.id, name }
			log(`  ${name}: already enrolled`)
			continue
		}
		try {
			const file = await ingest(join(setDir, clip), dataDir, `${INBOX}/${set}/${clip.split('/')[0]}`)
			const { entityId, seconds } = await enroll(file, name, { engine, bank })
			entities[source] = { entityId, name }
			log(`  enrolled ${name} (${seconds.toFixed(1)} s)`)
		} catch (e) {
			log(`  not enrolled ${name}: ${e.message}`)
		}
	}
	log(`  withheld ${plan.withheld.join(', ') || 'nobody'}`)
	return { entities, withheld: plan.withheld }
}

async function processFile(recording, file, method, ctx) {
	const { set, setDir, dataDir, engine, store, bank, goldens, now } = ctx
	const name = `${set}/${recording.dir}/${file.replace(/\.wav$/, '')}`
	const relative = await ingest(join(setDir, recording.dir, file), dataDir, `${INBOX}/${set}/${recording.dir}`)
	const started = now()
	const r = await run(relative, { transcript: method }, { engine, bank })
	const seconds = (now() - started) / 1000
	const runId = keepRun(store, bank, r, `${name}.wav`)
	const doc = truthToGolden(recording.truth, { entities: ctx.entities })
	const latest = goldens.latest(r.sha256)
	if (!latest || JSON.stringify(latest.doc) !== JSON.stringify(doc)) goldens.save(r.sha256, doc, { origin: 'imported' })
	const people = peopleOf(bank, runId)
	const score = await scoreRun(r, doc, { engine, people })
	const who = Object.fromEntries(
		recording.truth.speakers.map((s) => [
			s.id,
			{ source: s.source, enrolled: Object.hasOwn(ctx.entities, s.source), withheld: ctx.withheld.includes(s.source) },
		]),
	)
	const expected = expectedKind(file)
	return {
		set,
		recording: name,
		method,
		kind: r.kind,
		expectedKind: expected,
		speakers: score.count.run,
		expectedSpeakers: score.count.golden,
		wer: score.words.wer,
		cpwer: score.speakers.cpwer,
		identity: score.identity,
		ownClips: OWN_CLIPS.includes(`${set}/${recording.dir}`),
		...turnHeadLoss(score.diff),
		seconds,
		length: r.report.duration,
		windows: r.report.duration > WINDOW_S ? windowErrors(score.diff) : null,
		mapping: score.mapping,
		people: r.people,
		who,
		problems: problems({ score, kind: r.kind, expected, who, people }),
	}
}

export async function testsetMain(argv, { dataDir, engine, now = Date.now, commit = 'unknown', log = console.log }) {
	try {
		const { sets, fresh } = parse(argv)
		const dbFile = join(dataDir, DB_FILE)
		if (fresh) {
			for (const f of [dbFile, `${dbFile}-wal`, `${dbFile}-shm`]) await rm(f, { force: true })
			await rm(join(dataDir, INBOX), { recursive: true, force: true })
		}
		const store = openStore(dbFile)
		const notes = []
		const note = (line) => {
			notes.push(line)
			log(line)
		}
		const rows = []
		try {
			const bank = openBank(store.db)
			const goldens = openGoldens(store.db)
			for (const set of sets) {
				const setDir = join(dataDir, 'testset', set)
				if (!(await present(setDir))) {
					note(`${set}: missing (no data/testset/${set})`)
					continue
				}
				const recordings = await recordingsOf(setDir)
				note(`${set}: ${plural(recordings.length, 'recording')}`)
				const { entities, withheld } = await enrolSet(
					set,
					setDir,
					recordings.map((r) => r.truth),
					{ dataDir, engine, bank, log: note },
				)
				const ctx = { set, setDir, dataDir, engine, store, bank, goldens, now, entities, withheld }
				for (const recording of recordings) {
					for (const file of recording.files) {
						for (const method of METHODS) {
							const name = `${set}/${recording.dir}/${file.replace(/\.wav$/, '')}`
							log(`  ${name} ${method}`)
							try {
								rows.push(await processFile(recording, file, method, ctx))
							} catch (e) {
								rows.push({ set, recording: name, method, error: e.message })
							}
						}
					}
				}
			}
		} finally {
			store.close()
		}
		const lines = reportLines(rows, notes)
		log(`\n${lines.slice(notes.length + 1).join('\n')}`)
		const date = new Date(now()).toISOString().slice(0, 10)
		const md = [`# Test set report`, '', `${date}, commit ${commit}`, '', '```', ...lines, '```', ''].join('\n')
		await mkdir(join(dataDir, 'testset'), { recursive: true })
		await writeFile(join(dataDir, 'testset', 'report.md'), md)
		return rows.some((r) => r.error) ? 1 : 0
	} catch (e) {
		console.error(`error: ${e.message}`)
		return 1
	}
}
