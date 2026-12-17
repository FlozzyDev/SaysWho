import { Hono } from 'hono'
import { openGoldens } from 'pipeline/golden'
import { createQueue } from './queue.js'
import { analysisRoutes } from './routes/analyses.js'
import { goldenRoutes } from './routes/goldens.js'
import { peopleRoutes } from './routes/people.js'
import { recordingRoutes } from './routes/recordings.js'
import { runRoutes } from './routes/runs.js'
import { scoreRoutes } from './routes/scores.js'
import { uploadRoutes } from './routes/uploads.js'

export function createApp({ dataDir, store, bank, engine }) {
	const app = new Hono()
	const queue = createQueue()
	const goldens = openGoldens(store.db)
	const deps = { dataDir, store, bank, goldens }

	app.get('/api/health', async (c) => c.json({ ok: true, engine: await engine.health().catch(() => null) }))
	app.route('/api/recordings', recordingRoutes(deps))
	app.route('/api/recordings/:sha256/golden', goldenRoutes(deps))
	app.route('/api/runs/:id/analyses', analysisRoutes({ ...deps, engine, queue }))
	app.route('/api/runs', runRoutes(deps))
	app.route('/api', scoreRoutes({ ...deps, engine }))
	app.route('/api/people', peopleRoutes({ ...deps, queue }))
	app.route('/api', uploadRoutes({ ...deps, engine, queue }))

	app.notFound((c) => c.json({ error: 'not found' }, 404))
	app.onError((err, c) => {
		console.error(err)
		return c.json({ error: 'internal error' }, 500)
	})
	return app
}
