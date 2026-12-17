import { Hono } from 'hono'
import { peopleOf } from 'pipeline/bank'
import { newestSpeakersAnalysis, scoreRun } from 'pipeline/score'
import { notFound, wholeNumber } from './errors.js'

const CACHE_SIZE = 200

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length

class EngineFailure extends Error {}

const tagged =
	(call) =>
	async (...args) => {
		try {
			return await call(...args)
		} catch (cause) {
			throw new EngineFailure('engine call failed', { cause })
		}
	}

export function scoreRoutes({ store, bank, engine: raw, goldens }) {
	const app = new Hono()
	const cache = new Map()
	const engine = { wer: tagged((...a) => raw.wer(...a)), cpwer: tagged((...a) => raw.cpwer(...a)) }

	// People are part of the key: a merge or delete changes who the run's speakers are, and so the identity score.
	// So is the newest speakers analysis: a new one changes the model's names.
	async function scored(run, version) {
		const people = peopleOf(bank, run.id)
		const analysis = newestSpeakersAnalysis(store.analyses(run.id))
		const key = `${run.id}:${version.id}:${analysis?.id}:${JSON.stringify(people)}`
		if (!cache.has(key)) {
			const pending = scoreRun(run.result, version.doc, { engine, people, analysis })
			cache.set(key, pending)
			pending.catch(() => cache.delete(key))
			if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value)
		}
		return cache.get(key)
	}

	app.get('/runs/:id/score', async (c) => {
		const id = wholeNumber(c.req.param('id'))
		const run = id === undefined ? undefined : store.run(id)
		if (!run) return notFound(c, 'run')
		const version = goldens.latest(run.sha256)
		if (!version) return notFound(c, 'golden record')
		try {
			return c.json({ ...(await scored(run, version)), goldenVersion: version.id })
		} catch (err) {
			if (!(err instanceof EngineFailure)) throw err
			console.error(err.cause)
			return c.json({ error: 'the engine could not score this run' }, 502)
		}
	})

	app.get('/scores', async (c) => {
		const rows = []
		const withGolden = new Set(goldens.list().map((g) => g.sha256))
		for (const recording of store.recordings().filter((r) => withGolden.has(r.sha256))) {
			const { sha256 } = recording
			const version = goldens.latest(sha256)
			const newest = new Map()
			for (const run of store.runs(sha256)) if (!newest.has(run.method)) newest.set(run.method, run)
			const methods = {}
			for (const [method, run] of newest) {
				let s
				try {
					s = await scored(run, version)
				} catch (err) {
					if (!(err instanceof EngineFailure)) throw err
					console.error(err.cause)
					methods[method] = { runId: run.id, error: true }
					continue
				}
				methods[method] = {
					runId: run.id,
					wer: s.words.wer,
					cpwer: s.speakers.cpwer,
					countRight: s.count.right,
					identityRight: s.identity.right,
					identityTotal: s.identity.total,
				}
			}
			rows.push({
				sha256,
				name: recording.name,
				kind: recording.kind,
				duration: recording.duration,
				complete: version.complete,
				methods,
			})
		}
		const averages = {}
		const done = rows.filter((r) => r.complete)
		for (const method of new Set(done.flatMap((r) => Object.keys(r.methods)))) {
			const own = done.map((r) => r.methods[method]).filter((m) => m && !m.error && m.wer !== null)
			if (!own.length) continue
			averages[method] = {
				recordings: own.length,
				wer: mean(own.map((m) => m.wer)),
				cpwer: mean(own.map((m) => m.cpwer)),
				countRight: own.filter((m) => m.countRight).length,
				identityRight: own.reduce((a, m) => a + m.identityRight, 0),
				identityTotal: own.reduce((a, m) => a + m.identityTotal, 0),
			}
		}
		return c.json({ recordings: rows, averages })
	})

	return app
}
