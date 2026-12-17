import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openBank } from 'pipeline/bank'
import { keepRun, openStoreIn } from 'pipeline/data'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from './app.js'
import { PEAK_COUNT } from './peaks.js'
import { wav } from './testWav.js'

const SHA = 'c0ffee'
const MIX = `audio/${SHA}/mix.wav`
const TRACK = `audio/${SHA}/tracks/speaker_1.wav`

const madeUpRun = {
	sha256: SHA,
	config: { transcript: 'fusion' },
	report: { duration: 2, narrowband: false, files: { mix: MIX, channels: [] } },
	kind: 'B',
	duration: 2,
	speakers: [{ id: 'speaker_1' }, { id: 'speaker_2' }],
	timeline: [{ speaker: 'speaker_1', start: 0, end: 1 }],
	overlaps: [],
	dropped: [],
	tracks: { speaker_1: TRACK, speaker_2: `audio/${SHA}/tracks/speaker_2.wav` },
	words: [{ w: 'kettle', start: 0, end: 0.4, p: 0.9, speaker: 'speaker_1' }],
	turns: [{ speaker: 'speaker_1', label: 'Speaker 1', start: 0, end: 1 }],
	people: [],
	suggestions: [],
	edits: [],
	passes: 1,
	timings: {},
}

describe('peaks routes', () => {
	let dir
	let store
	let app
	let runId

	beforeEach(async () => {
		dir = await mkdtemp(join(tmpdir(), 'peaks-'))
		await mkdir(join(dir, 'audio', SHA, 'tracks'), { recursive: true })
		// Two seconds of mix: a loud first half and a quiet second half.
		const mix = Array.from({ length: 32000 }, (_, i) => (i % 2 ? -1 : 1) * (i < 16000 ? 0.8 : 0.1))
		await writeFile(join(dir, MIX), wav(mix))
		await writeFile(join(dir, TRACK), wav([0.5, -0.5, 0.25, -0.25], { rate: 4 }))
		await writeFile(join(dir, 'audio', SHA, 'tracks', 'speaker_2.wav'), 'not a wav file at all')
		store = await openStoreIn(join(dir, 'db'))
		runId = keepRun(store, openBank(store.db), madeUpRun, 'a.wav')
		app = createApp({ dataDir: dir, store, bank: openBank(store.db), engine: { health: async () => ({}) } })
	})

	afterEach(async () => {
		store.close()
		await rm(dir, { recursive: true, force: true })
	})

	const get = async (path) => {
		const res = await app.request(path)
		return { status: res.status, body: await res.json() }
	}

	it('serves the mix peaks with its duration, and keeps them beside the audio', async () => {
		const { status, body } = await get(`/api/recordings/${SHA}/peaks`)
		expect(status).toBe(200)
		expect(body.duration).toBe(2)
		const [max, min] = body.peaks
		expect(max).toHaveLength(PEAK_COUNT)
		expect([max[0], min[0], max[PEAK_COUNT - 1], min[PEAK_COUNT - 1]]).toEqual([0.8, -0.8, 0.1, -0.1])
		const kept = JSON.parse(await readFile(join(dir, `${MIX}.peaks.json`), 'utf8'))
		expect(kept).toEqual(body)
	})

	it('answers from the kept peaks without reading the audio again', async () => {
		await get(`/api/recordings/${SHA}/peaks`)
		await writeFile(join(dir, `${MIX}.peaks.json`), JSON.stringify({ duration: 9, peaks: [[1], [-1]] }))
		expect((await get(`/api/recordings/${SHA}/peaks`)).body).toEqual({ duration: 9, peaks: [[1], [-1]] })
	})

	it('serves a track by run and speaker', async () => {
		expect(await get(`/api/runs/${runId}/tracks/speaker_1/peaks`)).toEqual({
			status: 200,
			body: {
				duration: 1,
				peaks: [
					[0.5, 0, 0.25, 0],
					[0, -0.5, 0, -0.25],
				],
			},
		})
	})

	it('computes the peaks again when a later run rewrites the track', async () => {
		await get(`/api/runs/${runId}/tracks/speaker_1/peaks`)
		const later = new Date(Date.now() + 5000)
		await writeFile(join(dir, TRACK), wav([0.75, -0.75], { rate: 2 }))
		await utimes(join(dir, TRACK), later, later)
		expect((await get(`/api/runs/${runId}/tracks/speaker_1/peaks`)).body).toEqual({
			duration: 1,
			peaks: [
				[0.75, 0],
				[0, -0.75],
			],
		})
	})

	it('answers 422 for audio it cannot read and 404 for what is not there', async () => {
		expect(await get(`/api/runs/${runId}/tracks/speaker_2/peaks`)).toEqual({
			status: 422,
			body: { error: 'not a WAV file' },
		})
		expect((await get(`/api/runs/${runId}/tracks/speaker_3/peaks`)).status).toBe(404)
		expect((await get(`/api/runs/${runId + 1}/tracks/speaker_1/peaks`)).status).toBe(404)
		expect((await get('/api/recordings/nope/peaks')).status).toBe(404)
		await rm(join(dir, MIX))
		expect(await get(`/api/recordings/${SHA}/peaks`)).toEqual({ status: 404, body: { error: 'no such audio' } })
	})
})
