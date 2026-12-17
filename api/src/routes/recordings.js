import { Hono } from 'hono'
import { sendFile, sendPeaks, underRoot } from '../audio.js'
import { listItem, recordingView, runSummary, runView } from '../view.js'
import { notFound, wholeNumber } from './errors.js'

export function recordingRoutes({ dataDir, store, bank, goldens }) {
	const app = new Hono()

	app.get('/', (c) => {
		const complete = new Map(goldens.list().map((g) => [g.sha256, g.complete]))
		return c.json(
			store.recordings().map((r) => ({
				...listItem(r, bank),
				golden: complete.has(r.sha256) ? { complete: complete.get(r.sha256) } : null,
			})),
		)
	})

	app.get('/:sha256', (c) => {
		const sha256 = c.req.param('sha256')
		const recording = store.recording(sha256)
		if (!recording) return notFound(c, 'recording')
		const runs = store.runs(sha256)
		const wanted = c.req.query('run')
		let run = runs[0]
		if (wanted !== undefined) {
			const id = wholeNumber(wanted)
			if (id === undefined) return c.json({ error: 'run must be a whole number' }, 400)
			run = runs.find((r) => r.id === id)
			if (!run) return notFound(c, 'run')
		}
		return c.json({
			recording: recordingView(recording),
			runs: runs.map(runSummary),
			run: run ? runView(run, bank) : null,
		})
	})

	app.get('/:sha256/audio', async (c) => {
		const recording = store.recording(c.req.param('sha256'))
		if (!recording) return notFound(c, 'recording')
		const full = underRoot(dataDir, recording.report.files?.mix)
		return (await sendFile(full, c.req.header('range'))) ?? notFound(c, 'audio')
	})

	app.get('/:sha256/peaks', async (c) => {
		const recording = store.recording(c.req.param('sha256'))
		if (!recording) return notFound(c, 'recording')
		return (await sendPeaks(underRoot(dataDir, recording.report.files?.mix))) ?? notFound(c, 'audio')
	})

	return app
}
