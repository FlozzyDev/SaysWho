import { Hono } from 'hono'
import { sendFile, sendPeaks, underRoot } from '../audio.js'
import { runView } from '../view.js'
import { notFound, wholeNumber } from './errors.js'

export function runRoutes({ dataDir, store, bank }) {
	const app = new Hono()

	const find = (c) => {
		const id = wholeNumber(c.req.param('id'))
		if (id === undefined) return { error: c.json({ error: 'run id must be a whole number' }, 400) }
		const run = store.run(id)
		return run ? { run } : { error: notFound(c, 'run') }
	}

	app.get('/:id', (c) => {
		const { run, error } = find(c)
		return error ?? c.json(runView(run, bank))
	})

	// The track file of one speaker, or undefined when the run has none.
	const trackOf = (run, speaker) => {
		const tracks = run.result.tracks ?? {}
		return Object.hasOwn(tracks, speaker) ? underRoot(dataDir, tracks[speaker]) : undefined
	}

	app.get('/:id/tracks/:speaker', async (c) => {
		const { run, error } = find(c)
		if (error) return error
		const full = trackOf(run, c.req.param('speaker'))
		return (await sendFile(full, c.req.header('range'))) ?? notFound(c, 'track')
	})

	app.get('/:id/tracks/:speaker/peaks', async (c) => {
		const { run, error } = find(c)
		if (error) return error
		return (await sendPeaks(trackOf(run, c.req.param('speaker')))) ?? notFound(c, 'track')
	})

	return app
}
