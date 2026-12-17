import { Hono } from 'hono'
import { analyze } from 'pipeline/analysis'
import { MAX_QUESTION, tasks } from 'pipeline/tasks'
import { analysisView } from '../view.js'
import { notFound, wholeNumber } from './errors.js'

export function analysisRoutes({ store, bank, engine, queue }) {
	const app = new Hono()
	const refuse = (c, error) => c.json({ error }, 400)

	app.use('*', (c, next) => {
		const id = wholeNumber(c.req.param('id'))
		return id !== undefined && store.run(id) ? next() : notFound(c, 'run')
	})

	app.get('/', (c) =>
		c.json(
			store
				.analyses(Number(c.req.param('id')))
				.reverse()
				.map((a) => analysisView(a, bank)),
		),
	)

	app.post('/', async (c) => {
		const runId = Number(c.req.param('id'))
		const data = await c.req.json().catch(() => null)
		const { task: name, input } = data && typeof data === 'object' ? data : {}
		if (typeof name !== 'string' || !Object.hasOwn(tasks, name)) return refuse(c, 'unknown task')
		const task = tasks[name]
		if (task.takesInput) {
			if (typeof input !== 'string' || !input.trim()) return refuse(c, 'this task needs an input')
			if (input.trim().length > MAX_QUESTION) return refuse(c, `the input is over ${MAX_QUESTION} characters`)
		} else if (input != null) {
			return refuse(c, 'this task takes no input')
		}
		const jobId = queue.add('analysis', async (setStep) => {
			setStep(name)
			const record = await analyze(runId, name, { store, bank, engine, input })
			return { runId, analysisId: record.id }
		})
		return c.json({ jobId }, 202)
	})

	return app
}
