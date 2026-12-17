import { Hono } from 'hono'
import { peopleOf } from 'pipeline/bank'
import { draftFrom } from 'pipeline/golden'
import {
	addSpeaker,
	mergeSpeakers,
	respeak,
	retext,
	setComplete,
	setIdentity,
	setIgnore,
	setNote,
} from 'pipeline/goldenEdit'
import { importText } from 'pipeline/importTruth'
import { goldenView } from '../view.js'
import { notFound, wholeNumber } from './errors.js'

const bad = (message) => {
	throw new Error(message)
}

const text = (v, what) => (typeof v === 'string' ? v : bad(`${what} must be text.`))
const flag = (v, what) => (typeof v === 'boolean' ? v : bad(`${what} must be true or false.`))
const speaker = (v, what) => (typeof v === 'string' ? v : bad(`${what} must be a speaker id.`))

// Each op checks what only the API can know (types, a person that exists); the helper checks the rest.
const OPS = {
	retext: (doc, a) => retext(doc, a.from, a.to, text(a.text, 'text')),
	respeak: (doc, a) => respeak(doc, a.from, a.to, speaker(a.speaker, 'speaker')),
	setIgnore: (doc, a) => setIgnore(doc, a.from, a.to, flag(a.on, 'on')),
	mergeSpeakers: (doc, a) => mergeSpeakers(doc, speaker(a.from, 'from'), speaker(a.into, 'into')),
	addSpeaker: (doc) => addSpeaker(doc),
	setNote: (doc, a) => setNote(doc, text(a.note, 'note')),
	setComplete: (doc, a) => setComplete(doc, flag(a.complete, 'complete')),
}

export function goldenRoutes({ store, bank, goldens }) {
	const app = new Hono()

	const body = async (c) => {
		const data = await c.req.json().catch(() => null)
		return data && typeof data === 'object' ? data : {}
	}

	const known = (c, next) => (store.recording(c.req.param('sha256')) ? next() : notFound(c, 'recording'))
	app.use('*', known)

	const present = (c, version) => c.json(goldenView(version, bank))

	app.get('/', (c) => {
		const version = goldens.latest(c.req.param('sha256'))
		return version ? present(c, version) : notFound(c, 'golden record')
	})

	app.post('/', async (c) => {
		const sha256 = c.req.param('sha256')
		const { runId, truth } = await body(c)
		if (!Number.isInteger(runId)) return c.json({ error: 'runId must be a run id' }, 400)
		const run = store.run(runId)
		if (!run || run.sha256 !== sha256) return notFound(c, 'run')
		if (goldens.latest(sha256)) return c.json({ error: 'this recording already has a golden record' }, 409)
		// A transcript the user already has is the golden record as it stands, and is locked like the test data's.
		if (truth !== undefined) {
			const { skipped } = importText(JSON.stringify(truth), run.result, { goldens, bank })
			if (skipped) return c.json({ error: `transcript not used: ${skipped}` }, 400)
			c.status(201)
			return present(c, goldens.latest(sha256))
		}
		const id = goldens.save(sha256, draftFrom(run.result, peopleOf(bank, runId)), { fromRunId: runId })
		c.status(201)
		return present(c, goldens.version(id))
	})

	app.post('/edits', async (c) => {
		const sha256 = c.req.param('sha256')
		const edit = await body(c)
		const latest = goldens.latest(sha256)
		if (!latest) return notFound(c, 'golden record')
		// A record that came with the test data keeps its words; only who its speakers are can be set.
		const locked = latest.origin === 'imported'
		if (locked && edit.op !== 'setIdentity') {
			return c.json({ error: 'this golden record came with the test data and cannot be changed' }, 409)
		}
		if (edit.base !== latest.id) {
			return c.json({ error: 'the record changed since you opened it', latest: goldenView(latest, bank) }, 409)
		}
		try {
			let doc
			if (edit.op === 'setIdentity') {
				const { entityId = null, name = null } = edit
				if (entityId !== null && !bank.entity(entityId)) bad('No such person.')
				doc = setIdentity(latest.doc, speaker(edit.speaker, 'speaker'), { entityId, name })
			} else if (edit.op === 'restore') {
				const earlier = goldens.version(edit.version)
				if (!earlier || earlier.sha256 !== sha256) bad('No such version.')
				if (earlier.id === latest.id) bad('Nothing to restore.')
				doc = earlier.doc
			} else if (Object.hasOwn(OPS, edit.op)) {
				doc = OPS[edit.op](latest.doc, edit)
			} else {
				bad('Unknown edit.')
			}
			const id = goldens.save(sha256, doc, { fromRunId: latest.fromRunId, origin: locked ? 'imported' : 'review' })
			return present(c, goldens.version(id))
		} catch (err) {
			if (err.constructor !== Error || err.code) throw err
			return c.json({ error: err.message }, 400)
		}
	})

	app.get('/history', (c) =>
		c.json(
			goldens
				.history(c.req.param('sha256'))
				.map((v) => ({ id: v.id, createdAt: v.createdAt, complete: v.complete, origin: v.origin })),
		),
	)

	app.get('/versions/:id', (c) => {
		const id = wholeNumber(c.req.param('id'))
		const version = id === undefined ? undefined : goldens.version(id)
		return version && version.sha256 === c.req.param('sha256') ? present(c, version) : notFound(c, 'version')
	})

	return app
}
