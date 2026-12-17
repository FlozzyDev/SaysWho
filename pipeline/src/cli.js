import { readFile } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { analyze } from './analysis.js'
import { label as entityLabel, neutralLabel as label, openBank, peopleOf, runLabels } from './bank.js'
import { dataDirFor, ingest, keepRun, openStoreIn, sha256 } from './data.js'
import { createEngine } from './engine.js'
import { enroll } from './enroll.js'
import { openGoldens } from './golden.js'
import { runOptions } from './hints.js'
import { importBeside } from './importTruth.js'
import { run } from './run.js'
import { newestSpeakersAnalysis, scoreRun } from './score.js'
import { clock } from './words.js'

const USAGE =
	'usage: process <file> [--method fusion|mixAssign] [--speakers N] [--max-speakers N] [--force split|mixed]\n' +
	'               [--people "Ann Lee, Bo Chen"] [--first "Ann Lee"] [--no-identity] [--json]\n' +
	'       process --list'

export function parse(argv) {
	const { values, positionals } = parseArgs({
		args: argv,
		allowPositionals: true,
		options: {
			method: { type: 'string', default: 'fusion' },
			speakers: { type: 'string' },
			'max-speakers': { type: 'string' },
			force: { type: 'string' },
			people: { type: 'string' },
			first: { type: 'string' },
			'no-identity': { type: 'boolean', default: false },
			json: { type: 'boolean', default: false },
			list: { type: 'boolean', default: false },
		},
	})
	if (values.list) {
		if (positionals.length > 0) throw new Error(USAGE)
		return { list: true }
	}
	if (positionals.length !== 1) throw new Error(USAGE)
	const { config, identity } = runOptions(
		{
			method: values.method,
			speakers: values.speakers,
			maxSpeakers: values['max-speakers'],
			force: values.force,
			people: values.people,
			first: values.first,
			identity: !values['no-identity'],
		},
		(key) => `--${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`,
	)
	return { file: positionals[0], config, json: values.json, ...(!identity && { identity: false }) }
}

function why(r) {
	if (r.kind === 'C') return r.report.reason
	const n = r.speakers.length
	return `${r.report.reason} ${n} speaker${n === 1 ? '' : 's'} found.`
}

const round2 = (x) => (x == null ? '-' : x.toFixed(2))

function personLines(p) {
	const head = [
		`${p.label} (${label(p.speaker)})`,
		p.status,
		`sim ${round2(p.sim)}`,
		p.rule ? `by ${p.rule}` : 'no match',
		p.saved ? `voice saved (${p.seconds.toFixed(1)} s)` : `not saved (${p.seconds.toFixed(1)} s)`,
	].join(', ')
	return p.suggestion ? [head, `  says: '${p.suggestion.evidence}' (suggests ${p.suggestion.name})`] : [head]
}

export function format(r) {
	const { container, codec, channels, sample_rate, duration } = r.report
	const head = [
		`${container} (${codec})`,
		`${channels} channel${channels === 1 ? '' : 's'}`,
		`${sample_rate} Hz`,
		clock(duration),
		`kind ${r.kind}: ${why(r)}`,
	].join(', ')
	const lines = [head, ...r.turns.map((t) => `${t.label ?? label(t.speaker)}  ${clock(t.start)}  ${t.text}`)]
	if (!r.people) return lines
	const suggestionOf = (speaker) => r.suggestions.find((s) => s.speaker === speaker)
	return [...lines, '', ...r.people.flatMap((p) => personLines({ ...p, suggestion: suggestionOf(p.speaker) }))]
}

export const formatRecordings = (recordings) =>
	recordings.map(
		(r) =>
			`${r.sha256.slice(0, 12)}  ${r.name}  ${clock(r.duration)}  kind ${r.kind}  ${r.run_count} run${r.run_count === 1 ? '' : 's'}`,
	)

export async function main(
	argv,
	{ cwd = process.env.INIT_CWD ?? process.env.PWD ?? process.cwd(), env = process.env } = {},
) {
	try {
		const { file, config, json, list, identity = true } = parse(argv)
		const dataDir = dataDirFor(cwd, env)
		if (list) {
			const store = await openStoreIn(dataDir)
			try {
				const lines = formatRecordings(store.recordings())
				console.log(lines.length ? lines.join('\n') : 'no recordings yet')
			} finally {
				store.close()
			}
			return 0
		}
		const relative = await ingest(resolve(cwd, file), dataDir)
		const store = await openStoreIn(dataDir)
		let r
		let id
		let truth
		try {
			const bank = identity ? openBank(store.db) : null
			r = await run(relative, config, { engine: createEngine(), bank })
			id = keepRun(store, bank, r, basename(file))
			truth = await importBeside(resolve(cwd, file), r, { goldens: openGoldens(store.db), bank, read: readFile })
		} finally {
			store.close()
		}
		const { samples, ...shown } = r
		console.log(json ? JSON.stringify(shown, null, 2) : format(shown).join('\n'))
		if (truth.imported && !json) console.log('golden record imported from truth.json')
		if (truth.skipped) console.error(`truth.json not used: ${truth.skipped}`)
		console.error(`saved as run ${id}`)
		return 0
	} catch (e) {
		console.error(`error: ${e.message}`)
		return 1
	}
}

const ENROLL_USAGE = 'usage: enroll <file> <name>\n       enroll --list'

export function parseEnroll(argv) {
	const { values, positionals } = parseArgs({
		args: argv,
		allowPositionals: true,
		options: { list: { type: 'boolean', default: false } },
	})
	if (values.list) {
		if (positionals.length > 0) throw new Error(ENROLL_USAGE)
		return { list: true }
	}
	if (positionals.length !== 2 || !positionals[1].trim()) throw new Error(ENROLL_USAGE)
	return { file: positionals[0], name: positionals[1].trim() }
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

export const formatEntities = (entities) =>
	entities.map((e) => `${entityLabel(e)}  ${plural(e.samples, 'sample')}  ${e.createdAt}`)

export async function enrollMain(
	argv,
	{ cwd = process.env.INIT_CWD ?? process.env.PWD ?? process.cwd(), env = process.env } = {},
) {
	try {
		const { file, name, list } = parseEnroll(argv)
		const dataDir = dataDirFor(cwd, env)
		if (list) {
			const store = await openStoreIn(dataDir)
			try {
				const lines = formatEntities(openBank(store.db).entities())
				console.log(lines.length ? lines.join('\n') : 'nobody enrolled yet')
			} finally {
				store.close()
			}
			return 0
		}
		const relative = await ingest(resolve(cwd, file), dataDir)
		const store = await openStoreIn(dataDir)
		try {
			const bank = openBank(store.db)
			const { entityId, seconds } = await enroll(relative, name, { engine: createEngine(), bank })
			console.log(`${name}: ${seconds.toFixed(1)} s used, ${plural(bank.entity(entityId).samples, 'sample')}`)
		} finally {
			store.close()
		}
		return 0
	} catch (e) {
		console.error(`error: ${e.message}`)
		return 1
	}
}

const SCORE_USAGE = 'usage: score <file-or-sha256>'
const HEX = /^[0-9a-f]+$/

const pct = (x) => `${(x * 100).toFixed(1)}%`

export function formatScore(r, s) {
	const head = [`run ${r.id}`, r.method, r.createdAt]
	if (s.words.words === 0) return [...head, 'no words to score'].join('  ')
	const line = [
		...head,
		`WER ${pct(s.words.wer)}`,
		`cpWER ${pct(s.speakers.cpwer)}`,
		`speakers ${s.count.run}/${s.count.golden} ${s.count.right ? 'right' : 'wrong'}`,
		s.identity.total ? `identity ${s.identity.right}/${s.identity.total} right` : 'identity not marked',
	].join('  ')
	if (!s.names) return line
	const n = s.names
	return `${line}\n  model names (analysis ${n.analysisId})  ${n.right} right, ${n.wrong} wrong, ${n.silent} silent`
}

// A file is hashed; otherwise the target is a sha256 or a unique start of one, as `process --list` prints it.
async function recordingFor(store, target, cwd) {
	const hash = await sha256(resolve(cwd, target)).catch(() => null)
	if (hash) return hash
	if (!HEX.test(target)) throw new Error(`no such file or recording: ${target}`)
	const found = store.recordings().filter((r) => r.sha256.startsWith(target))
	if (!found.length) throw new Error(`no recording starts with ${target}`)
	if (found.length > 1) throw new Error(`${target} matches ${found.length} recordings; give more of the sha256`)
	return found[0].sha256
}

export async function scoreMain(
	argv,
	{ cwd = process.env.INIT_CWD ?? process.env.PWD ?? process.cwd(), env = process.env, engine = createEngine() } = {},
) {
	try {
		if (argv.length !== 1) throw new Error(SCORE_USAGE)
		const [target] = argv
		const store = await openStoreIn(dataDirFor(cwd, env))
		try {
			const hash = await recordingFor(store, target, cwd)
			const golden = openGoldens(store.db).latest(hash)
			if (!golden) throw new Error(`${target} has no golden record yet; make one on its recording page first`)
			const runs = store.runs(hash)
			if (!runs.length) throw new Error(`${target} has a golden record but no runs`)
			const bank = openBank(store.db)
			for (const r of runs) {
				const s = await scoreRun(r.result, golden.doc, {
					engine,
					people: peopleOf(bank, r.id),
					analysis: newestSpeakersAnalysis(store.analyses(r.id)),
				})
				console.log(formatScore(r, s))
			}
		} finally {
			store.close()
		}
		return 0
	} catch (e) {
		console.error(`error: ${e.message}`)
		return 1
	}
}

const ANALYZE_USAGE = 'usage: analyze <file-or-sha256> [--run <id>] [--task summary|speakers] [--ask "question"]'

export function parseAnalyze(argv) {
	const { values, positionals } = parseArgs({
		args: argv,
		allowPositionals: true,
		options: { run: { type: 'string' }, task: { type: 'string' }, ask: { type: 'string' } },
	})
	if (positionals.length !== 1) throw new Error(ANALYZE_USAGE)
	if (values.ask != null && values.task != null && values.task !== 'ask') throw new Error(ANALYZE_USAGE)
	if (values.run != null && !/^[1-9]\d*$/.test(values.run)) throw new Error('--run must be a run id')
	return {
		target: positionals[0],
		...(values.run != null && { runId: Number(values.run) }),
		task: values.ask != null ? 'ask' : (values.task ?? 'summary'),
		...(values.ask != null && { input: values.ask }),
	}
}

export function formatAnalysis(record, labels) {
	if (record.result == null) return ['the answer could not be read; the model said:', record.output]
	if (record.task !== 'speakers') return [record.result.text]
	const evidenceOf = new Map(record.result.speakers.map((s) => [s.speaker, s.evidence]))
	return record.result.verdicts.map((v) => {
		const evidence = evidenceOf.get(v.speaker)
		return [`${label(v.speaker)} (${labels[v.speaker]})`, v.name ?? '-', v.verdict, evidence && `'${evidence}'`]
			.filter(Boolean)
			.join('  ')
	})
}

export function savedLine(record) {
	const inParts = record.result?.parts > 1 ? `, in ${record.result.parts} parts` : ''
	return `run ${record.runId}, ${record.model}${inParts}, ${record.seconds.toFixed(1)} s, saved as analysis ${record.id}`
}

export async function analyzeMain(
	argv,
	{ cwd = process.env.INIT_CWD ?? process.env.PWD ?? process.cwd(), env = process.env, engine = createEngine() } = {},
) {
	try {
		const { target, runId, task, input } = parseAnalyze(argv)
		const store = await openStoreIn(dataDirFor(cwd, env))
		try {
			const hash = await recordingFor(store, target, cwd)
			const run = runId == null ? store.runs(hash)[0] : store.run(runId)
			if (!run) throw new Error(runId == null ? `${target} has no runs yet` : `there is no run ${runId}`)
			if (run.sha256 !== hash) throw new Error(`run ${runId} is not a run of ${target}`)
			const bank = openBank(store.db)
			const record = await analyze(run.id, task, { store, bank, engine, input })
			const labels = runLabels(
				bank,
				run.id,
				(run.result.speakers ?? []).map((s) => s.id),
			)
			console.log(formatAnalysis(record, labels).join('\n'))
			console.error(savedLine(record))
		} finally {
			store.close()
		}
		return 0
	} catch (e) {
		console.error(`error: ${e.message}`)
		return 1
	}
}
