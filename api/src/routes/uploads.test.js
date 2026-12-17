import { createHash } from 'node:crypto'
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hono } from 'hono'
import { DIMENSIONS, openBank } from 'pipeline/bank'
import { openStoreIn, sha256 } from 'pipeline/data'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../app.js'
import { createQueue } from '../queue.js'
import { fileName, uploadRoutes } from './uploads.js'

const voice = (...values) => [...values, ...new Array(DIMENSIONS - values.length).fill(0)]

const words = (speaker, start, text) =>
	text.split(' ').map((w, i) => ({ w, start: start + i * 0.5, end: start + i * 0.5 + 0.4, p: 0.9, speaker }))

// Reads what each uploaded file says: "long" is too long, "noise" cannot be probed, "one voice" has one speaker.
function fakeEngine(dir) {
	const said = new Map()
	const shaOf = (path) => path.split('/')[1]
	const calls = []
	return {
		calls,
		health: async () => ({ ok: true }),
		async probe(path, force) {
			calls.push(['probe', path, force])
			const text = await readFile(join(dir, path), 'utf8')
			if (text.startsWith('noise')) throw new Error(`cannot read ${path}: not an audio file`)
			const sha = await sha256(join(dir, path))
			said.set(sha, text)
			return {
				sha256: sha,
				container: 'wav',
				codec: 'pcm_s16le',
				channels: 1,
				sample_rate: 16000,
				duration: text.startsWith('long') ? 7500 : 10,
				layout: 'mono',
				reason: 'The file has one channel.',
				files: { mix: `audio/${sha}/mix.wav`, channels: [] },
			}
		},
		async diarize(path, options) {
			calls.push(['diarize', path, options])
			const one = said.get(shaOf(path)).startsWith('one voice')
			const timeline = one
				? [{ speaker: 'speaker_1', start: 0, end: 9 }]
				: [
						{ speaker: 'speaker_1', start: 0, end: 4 },
						{ speaker: 'speaker_2', start: 5, end: 9 },
					]
			const speakers = one
				? [{ id: 'speaker_1', seconds: 9, share: 1 }]
				: [
						{ id: 'speaker_1', seconds: 4, share: 0.5 },
						{ id: 'speaker_2', seconds: 4, share: 0.5 },
					]
			return { timeline, overlaps: [], dropped: [], duration: 10, speakers }
		},
		split: async (_path, _timeline, outDir) => ({
			tracks: { speaker_1: `${outDir}/speaker_1.wav`, speaker_2: `${outDir}/speaker_2.wav` },
		}),
		async transcribe(path) {
			if (path.endsWith('speaker_1.wav')) return { words: words('speaker_1', 0.2, 'the kettle boiled') }
			if (path.endsWith('speaker_2.wav')) return { words: words('speaker_2', 5.2, 'tea is ready') }
			return { words: [...words(null, 0.2, 'the kettle boiled'), ...words(null, 5.2, 'tea is ready')] }
		},
		// With segments left out (an enrolment checking its parts), the part left is the other speaker's.
		async embed(path, exclude) {
			if (exclude?.length) return { vector: exclude[0].start === 0 ? voice(0, 1) : voice(1), seconds: 4 }
			if (path.endsWith('speaker_1.wav')) return { vector: voice(1), seconds: 4 }
			if (path.endsWith('speaker_2.wav')) return { vector: voice(0, 1), seconds: 4 }
			return { vector: voice(0, 0, 1), seconds: 12 }
		},
	}
}

describe('fileName', () => {
	it.each([
		['kettle.wav', 'kettle.wav'],
		['C:\\Users\\me\\Music\\kettle.wav', 'kettle.wav'],
		['../../etc/passwd', 'passwd'],
		['a<b>c:d"e|f?g*h.wav', 'abcdefgh.wav'],
		['tab\there\u0000.wav', 'tabhere.wav'],
		['notes. . .', 'notes'],
		['', 'upload'],
		[undefined, 'upload'],
		['...', 'upload'],
		['con.wav', 'upload.wav'],
		['LPT1', 'upload'],
		['com9 .tar.gz', 'upload.gz'],
		['console.wav', 'console.wav'],
		['.wav', '.wav'],
		[`${'a'.repeat(200)}.wav`, `${'a'.repeat(116)}.wav`],
		[`x.${'b'.repeat(130)}`, `x.${'b'.repeat(118)}`],
	])('%j becomes %j', (raw, safe) => {
		expect(fileName(raw)).toBe(safe)
	})
})

describe('uploads and jobs', () => {
	let dir
	let store
	let bank
	let engine
	let app

	beforeEach(async () => {
		dir = await mkdtemp(join(tmpdir(), 'uploads-'))
		store = await openStoreIn(dir)
		bank = openBank(store.db)
		engine = fakeEngine(dir)
		app = createApp({ dataDir: dir, store, bank, engine })
	})

	afterEach(async () => {
		store.close()
		await rm(dir, { recursive: true, force: true })
	})

	const send = async (target, path, query, body) => {
		const res = await target.request(`${path}?${new URLSearchParams(query)}`, { method: 'POST', body, duplex: 'half' })
		return { status: res.status, body: await res.json() }
	}
	const upload = (body, query = {}) => send(app, '/api/uploads', { filename: 'kettle.wav', ...query }, body)
	const enrol = (body, query = {}) => send(app, '/api/enrollments', { filename: 'ann.wav', ...query }, body)
	const get = async (path) => (await app.request(path)).json()
	const finished = (jobId) =>
		vi.waitFor(async () => {
			const job = await get(`/api/jobs/${jobId}`)
			expect(['done', 'error']).toContain(job.state)
			return job
		})
	const leftIn = (folder) => readdir(join(dir, folder)).catch(() => [])

	it('runs an upload into a stored run that the recording route returns, named as uploaded', async () => {
		const { status, body } = await upload('two people talk', { method: 'mixAssign', filename: 'C:\\x\\kettle.wav' })
		expect(status).toBe(202)
		const job = await finished(body.jobId)
		expect(job).toMatchObject({ kind: 'upload', state: 'done', step: 'identity', error: null })
		const recording = await get(`/api/recordings/${job.result.sha256}`)
		expect(recording.recording.name).toBe('kettle.wav')
		expect(recording.run.id).toBe(job.result.runId)
		expect(recording.run.method).toBe('mixAssign')
		expect(recording.run.people).toHaveLength(2)
		expect(recording.run.turns.map((t) => t.text)).toEqual(['the kettle boiled', 'tea is ready'])
		expect(await leftIn('tmp')).toEqual([])
	})

	it('passes the hints on to the run and skips identity when it is off', async () => {
		const { body } = await upload('two people talk', {
			speakers: '2',
			maxSpeakers: '',
			force: 'mixed',
			identity: 'off',
		})
		const job = await finished(body.jobId)
		expect(job.step).toBe('transcript')
		expect(engine.calls.slice(0, 2)).toEqual([
			['probe', expect.stringMatching(/^inbox\/\w{12}\/kettle\.wav$/), 'mixed'],
			['diarize', `audio/${job.result.sha256}/mix.wav`, { maxSpeakers: undefined, exact: 2 }],
		])
		expect(store.run(job.result.runId).result.config).toEqual({ transcript: 'fusion', exact: 2, force: 'mixed' })
		expect(store.run(job.result.runId).result.people).toBeUndefined()
	})

	it('keeps two uploads with the same name and different content apart', async () => {
		const a = await finished((await upload('two people talk')).body.jobId)
		const b = await finished((await upload('two people talk again')).body.jobId)
		expect([a.state, b.state]).toEqual(['done', 'done'])
		expect(a.result.sha256).not.toBe(b.result.sha256)
		expect((await get('/api/recordings')).map((r) => r.name)).toEqual(['kettle.wav', 'kettle.wav'])
	})

	it.each([
		[{ method: 'best' }, 'method must be one of fusion, mixAssign'],
		[{ speakers: '5' }, 'speakers must be a whole number from 1 to 4'],
		[{ maxSpeakers: '0' }, 'maxSpeakers must be a whole number from 1 to 4'],
		[{ force: 'stereo' }, 'force must be one of split, mixed'],
		[{ people: ' , ' }, 'people needs at least one name'],
		[{ people: 'Ann', first: 'Bo' }, 'first must be one of the people names'],
		[{ people: 'Ann', identity: 'off' }, 'people and first need identity on'],
		[{ identity: 'no' }, 'identity must be on or off'],
	])('refuses an upload with 400: %j', async (query, error) => {
		expect(await upload('x', query)).toEqual({ status: 400, body: { error } })
		expect(await get('/api/jobs')).toEqual([])
	})

	it('writes a long body to disk as it arrives, byte for byte', async () => {
		const chunk = (n) => Buffer.alloc(64 * 1024, n)
		let pulled = 0
		const stream = new ReadableStream({
			pull(c) {
				if (pulled < 48) c.enqueue(chunk(pulled++))
				else c.close()
			},
		})
		const whole = createHash('sha256')
		for (let n = 0; n < 48; n++) whole.update(chunk(n))
		const job = await finished((await upload(stream)).body.jobId)
		expect(pulled).toBe(48)
		expect(job.result.sha256).toBe(whole.digest('hex'))
		const [folder] = await leftIn('inbox')
		expect((await stat(join(dir, 'inbox', folder, 'kettle.wav'))).size).toBe(48 * 64 * 1024)
		expect(await leftIn('tmp')).toEqual([])
	})

	it('refuses an empty body with 400', async () => {
		const error = { status: 400, body: { error: 'the file is empty' } }
		expect(await upload(undefined)).toEqual(error)
		expect(await upload('')).toEqual(error)
		expect(await enrol(new ReadableStream({ start: (c) => c.close() }), { name: 'Ann' })).toEqual(error)
		expect(await leftIn('tmp')).toEqual([])
		expect(await get('/api/jobs')).toEqual([])
	})

	it('refuses a body over the limit with 413, by its length or counted on the stream, and keeps no temp file', async () => {
		const small = new Hono().route(
			'/',
			uploadRoutes({ dataDir: dir, store, bank, engine, queue: createQueue(), maxBytes: 8 }),
		)
		const chunked = () => {
			let sent = 0
			return new ReadableStream({
				pull(c) {
					if (sent++ < 3) c.enqueue(new TextEncoder().encode('12345'))
					else c.close()
				},
			})
		}
		const over = { status: 413, body: { error: 'the file is over the limit' } }
		expect(await send(small, '/uploads', { filename: 'a.wav' }, chunked())).toEqual(over)
		expect(await send(small, '/enrollments', { filename: 'a.wav', name: 'Ann' }, chunked())).toEqual(over)
		expect(await send(small, '/uploads', { filename: 'a.wav' }, '123456789')).toEqual(over)
		expect((await send(small, '/uploads', { filename: 'a.wav' }, '12345678')).status).toBe(202)
		expect(await leftIn('tmp')).toEqual([])
		const res = await app.request('/api/uploads', {
			method: 'POST',
			body: 'x',
			headers: { 'content-length': String(2 ** 30 + 1) },
		})
		expect(res.status).toBe(413)
	})

	it('keeps no temp file when the body is cut off', async () => {
		const cut = new ReadableStream({
			start(c) {
				c.enqueue(new TextEncoder().encode('half a recor'))
				c.error(new Error('connection reset'))
			},
		})
		vi.spyOn(console, 'error').mockImplementation(() => {})
		expect((await upload(cut)).status).toBe(500)
		vi.restoreAllMocks()
		expect(await leftIn('tmp')).toEqual([])
		expect(await leftIn('inbox')).toEqual([])
	})

	it("fails a job with the pipeline's own message, drops its inbox copy, and still runs the next one", async () => {
		const noise = (await upload('noise', { filename: 'noise.wav' })).body.jobId
		const long = (await upload('long talk', { filename: 'long.wav' })).body.jobId
		const good = (await upload('two people talk')).body.jobId
		const [n, l, g] = [await finished(noise), await finished(long), await finished(good)]
		expect(n).toMatchObject({ state: 'error', step: 'probe', result: null })
		expect(n.error).toMatch(/^cannot read inbox\/\w{12}\/noise\.wav: not an audio file$/)
		expect(l.error).toMatch(/^inbox\/\w{12}\/long\.wav is 7500 s long; the limit is 7200 s$/)
		expect(g.state).toBe('done')
		expect((await get('/api/jobs')).map((j) => j.id)).toEqual([good, long, noise])
		expect(await leftIn('tmp')).toEqual([])
		expect(await get('/api/recordings')).toHaveLength(1)
		const kept = await leftIn('inbox')
		expect(kept).toHaveLength(1)
		expect(await leftIn(`inbox/${kept[0]}`)).toEqual(['kettle.wav'])
	})

	it('keeps the inbox copy of a failed rerun whose recording is already stored', async () => {
		const first = await finished((await upload('two people talk')).body.jobId)
		const inbox = join(dir, 'inbox', first.result.sha256.slice(0, 12), 'kettle.wav')
		engine.transcribe = async () => {
			throw new Error('transcription failed')
		}
		const again = await finished((await upload('two people talk')).body.jobId)
		expect(again).toMatchObject({ state: 'error' })
		expect((await stat(inbox)).isFile()).toBe(true)
	})

	it('enrols a voice sample as a person', async () => {
		const { status, body } = await enrol('one voice reads', { name: ' Ann ' })
		expect(status).toBe(202)
		const job = await finished(body.jobId)
		expect(job).toMatchObject({ kind: 'enrollment', state: 'done', step: 'enroll' })
		expect(job.result).toEqual({ entityId: expect.any(Number), label: 'Ann', seconds: 12, samples: 1 })
		expect(bank.entity(job.result.entityId).name).toBe('Ann')
		expect(await leftIn('tmp')).toEqual([])
	})

	it('fails an enrolment of two voices, and refuses one without a name', async () => {
		const job = await finished((await enrol('two talk', { name: 'Ann' })).body.jobId)
		expect(job).toMatchObject({ state: 'error', error: 'the sample has 2 voices; enrolment needs one' })
		expect(bank.entities()).toEqual([])
		expect(await enrol('x', { name: ' ' })).toEqual({ status: 400, body: { error: 'name is required' } })
		expect(await enrol('x')).toEqual({ status: 400, body: { error: 'name is required' } })
	})

	it('answers 404 for an unknown job', async () => {
		expect((await app.request('/api/jobs/99')).status).toBe(404)
		expect((await app.request('/api/jobs/x')).status).toBe(404)
	})
})
