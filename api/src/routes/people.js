import { Hono } from 'hono'
import { label } from 'pipeline/bank'
import { notFound, wholeNumber } from './errors.js'

export function peopleRoutes({ store, bank, queue }) {
	const app = new Hono()

	// A run in progress may be writing these people's speakers and samples.
	const idle = (c, next) =>
		queue.busy() ? c.json({ error: 'a recording is being processed; try again in a moment' }, 409) : next()

	const view = (e) => ({
		id: e.id,
		label: label(e),
		name: e.name,
		samples: e.samples,
		createdAt: e.createdAt,
		recordings: bank.appearances(e.id).map((a) => ({
			sha256: a.sha256,
			name: store.recording(a.sha256)?.name ?? null,
			runId: a.runId,
			speaker: a.speaker,
		})),
	})

	const body = async (c) => {
		const data = await c.req.json().catch(() => null)
		return data && typeof data === 'object' ? data : {}
	}

	app.get('/', (c) => c.json(bank.entities().map(view)))

	app.patch('/:id', idle, async (c) => {
		const id = wholeNumber(c.req.param('id'))
		if (id === undefined || !bank.entity(id)) return notFound(c, 'person')
		const { name } = await body(c)
		const wanted = typeof name === 'string' ? name.trim() : ''
		if (!wanted) return c.json({ error: 'name must not be empty' }, 400)
		const other = bank.byName(wanted)
		if (other && other.id !== id) {
			return c.json({ error: `${wanted} is already a person; merge them instead` }, 409)
		}
		bank.rename(id, wanted)
		return c.json(view(bank.entity(id)))
	})

	app.post('/:id/merge', idle, async (c) => {
		const id = wholeNumber(c.req.param('id'))
		if (id === undefined || !bank.entity(id)) return notFound(c, 'person')
		const { into } = await body(c)
		if (!Number.isInteger(into)) return c.json({ error: 'into must be a person id' }, 400)
		if (into === id) return c.json({ error: 'cannot merge a person into themselves' }, 400)
		if (!bank.entity(into)) return c.json({ error: 'no such person to merge into' }, 404)
		bank.merge(id, into)
		return c.json(view(bank.entity(into)))
	})

	app.delete('/:id', idle, (c) => {
		const id = wholeNumber(c.req.param('id'))
		if (id === undefined || !bank.entity(id)) return notFound(c, 'person')
		bank.deleteEntity(id)
		return c.json({ ok: true })
	})

	return app
}
