import { basename, dirname, join } from 'node:path'
import { sortSpeakers, validate } from './golden.js'
import { byTime } from './words.js'

// Truth with only turns has no word times, so each turn's words share its span evenly.
function wordsOf(truth) {
	if (truth.words) return truth.words
	return truth.turns.flatMap(({ speaker, start, end, text }) => {
		const list = text.split(/\s+/).filter(Boolean)
		const step = (end - start) / list.length
		return list.map((w, i) => ({ w, speaker, start: start + i * step, end: start + (i + 1) * step }))
	})
}

// entities: corpus speaker id (truth `source`) -> {entityId, name} for the people enrolled in the bank.
export function truthToGolden(truth, { entities = {} } = {}) {
	const words = byTime(wordsOf(truth)).map(({ w, start, end, speaker }) => ({ w, start, end, speaker }))
	const speakers = truth.speakers.map((s) => {
		const e = Object.hasOwn(entities, s.source) ? entities[s.source] : null
		return { speaker: s.id, entityId: e?.entityId ?? null, name: e?.name ?? null }
	})
	return validate({
		words,
		speakers: sortSpeakers(speakers),
		note: 'Imported from the test set truth.',
		complete: true,
	})
}

// Seconds the truth may run past the recording before it is taken to belong to another file.
const SLACK_S = 1

function check(truth) {
	const turns = Array.isArray(truth?.turns) && truth.turns.every((t) => typeof t?.text === 'string')
	if (!Array.isArray(truth?.speakers) || !(Array.isArray(truth.words) || turns)) {
		throw new Error('it is not a transcript with speakers and turns')
	}
}

// Makes the truth in `text` the recording's golden record, replacing one made by hand. Speakers are linked to
// people enrolled under the truth's source id. Returns {imported: true}, {skipped: reason} or {}.
export function importText(text, run, { goldens, bank }) {
	let doc
	try {
		const truth = JSON.parse(text)
		check(truth)
		const entities = {}
		for (const { source } of truth.speakers) {
			const e = bank?.byName(String(source))
			if (e) entities[source] = { entityId: e.id, name: e.name }
		}
		doc = truthToGolden(truth, { entities })
		if (doc.words.length === 0) throw new Error('it has no words')
		if (doc.words.at(-1).end > run.report.duration + SLACK_S) throw new Error('it runs past the end of this recording')
	} catch (err) {
		return { skipped: err.message }
	}
	const latest = goldens.latest(run.sha256)
	if (latest?.origin === 'imported' && JSON.stringify(latest.doc) === JSON.stringify(doc)) return {}
	goldens.save(run.sha256, doc, { origin: 'imported' })
	return { imported: true }
}

// Test audio comes with its answers in a truth.json beside it.
export async function importBeside(file, run, { goldens, bank, read }) {
	if (basename(file).startsWith('enroll_')) return {}
	let text
	try {
		text = await read(join(dirname(file), 'truth.json'), 'utf8')
	} catch (err) {
		if (err.code === 'ENOENT') return {}
		throw err
	}
	return importText(text, run, { goldens, bank })
}
