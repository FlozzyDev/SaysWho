import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, rm, rmdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { Hono } from 'hono'
import { label } from 'pipeline/bank'
import { ingest, keepRun, sha256 } from 'pipeline/data'
import { enroll } from 'pipeline/enroll'
import { runOptions } from 'pipeline/hints'
import { run } from 'pipeline/run'
import { notFound, wholeNumber } from './errors.js'

// Largest upload taken, streamed to disk: an hour of 48 kHz stereo WAV (690 MB) fits, two hours of it (1.4 GB) do not.
export const MAX_UPLOAD_BYTES = 1024 ** 3
const MAX_NAME = 120
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i
const TOO_LARGE = 'the file is over the limit'

const HINTS = ['method', 'speakers', 'maxSpeakers', 'force', 'people', 'first']

// A name from the browser made safe to use as a file name on any system.
export function fileName(raw = '') {
	const name = raw
		.split(/[/\\]/)
		.pop()
		// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what is being removed
		.replace(/[\x00-\x1f\x7f<>:"|?*]/g, '')
		.replace(/[. ]+$/, '')
	const dot = name.lastIndexOf('.')
	const ext = dot > 0 && name.length - dot < MAX_NAME ? name.slice(dot) : ''
	let stem = ext ? name.slice(0, dot) : name
	if (!stem.trim() || RESERVED.test(name.split('.')[0].trim())) stem = 'upload'
	return stem.slice(0, MAX_NAME - ext.length) + ext
}

// Streams the request body to its own folder under data/tmp and ingests it by content. The temp copy is removed
// whatever happens. Answers `{relative}` or `{status, error}`.
async function receive(req, dataDir, name, maxBytes) {
	const length = req.header('content-length')
	if (length !== undefined && Number(length) > maxBytes) return { status: 413, error: TOO_LARGE }
	if (!req.raw.body) return { status: 400, error: 'the file is empty' }
	const folder = join(dataDir, 'tmp', randomUUID())
	const temp = join(folder, name)
	let size = 0
	async function* counted(source) {
		for await (const chunk of source) {
			size += chunk.length
			if (size > maxBytes) throw new Error(TOO_LARGE)
			yield chunk
		}
	}
	try {
		await mkdir(folder, { recursive: true })
		await pipeline(Readable.fromWeb(req.raw.body), counted, createWriteStream(temp))
		if (size === 0) return { status: 400, error: 'the file is empty' }
		return { relative: await ingest(temp, dataDir, 'inbox', { byHash: true }) }
	} catch (e) {
		if (size > maxBytes) return { status: 413, error: TOO_LARGE }
		throw e
	} finally {
		await rm(folder, { recursive: true, force: true })
	}
}

// The inbox copy of an upload whose recording was never stored has nothing pointing at it.
async function forget(store, dataDir, relative) {
	const full = join(dataDir, relative)
	const sha = await sha256(full).catch(() => null)
	if (!sha || store.recording(sha)) return
	await rm(full, { force: true })
	await rmdir(dirname(full)).catch(() => {})
}

export function uploadRoutes({ dataDir, store, bank, engine, queue, maxBytes = MAX_UPLOAD_BYTES }) {
	const app = new Hono()
	const refuse = (c, error, status = 400) => c.json({ error }, status)

	app.post('/uploads', async (c) => {
		const query = c.req.query()
		const given = Object.fromEntries(HINTS.filter((k) => query[k]).map((k) => [k, query[k]]))
		if (![undefined, '', 'on', 'off'].includes(query.identity)) return refuse(c, 'identity must be on or off')
		let options
		try {
			options = runOptions({ ...given, identity: query.identity !== 'off' })
		} catch (e) {
			return refuse(c, e.message)
		}
		const { config, identity } = options
		const name = fileName(query.filename)
		const { relative, status, error } = await receive(c.req, dataDir, name, maxBytes)
		if (error) return refuse(c, error, status)
		const jobId = queue.add('upload', async (setStep) => {
			try {
				const result = await run(relative, config, { engine, bank: identity ? bank : null, onStep: setStep })
				return { sha256: result.sha256, runId: keepRun(store, bank, result, name) }
			} catch (e) {
				await forget(store, dataDir, relative)
				throw e
			}
		})
		return c.json({ jobId }, 202)
	})

	app.post('/enrollments', async (c) => {
		const query = c.req.query()
		const name = query.name?.trim()
		if (!name) return refuse(c, 'name is required')
		const { relative, status, error } = await receive(c.req, dataDir, fileName(query.filename), maxBytes)
		if (error) return refuse(c, error, status)
		const jobId = queue.add('enrollment', async (setStep) => {
			setStep('enroll')
			const { entityId, seconds } = await enroll(relative, name, { engine, bank })
			const entity = bank.entity(entityId)
			return { entityId, label: label(entity), seconds, samples: entity.samples }
		})
		return c.json({ jobId }, 202)
	})

	app.get('/jobs', (c) => c.json(queue.list()))

	app.get('/jobs/:id', (c) => {
		const job = queue.get(wholeNumber(c.req.param('id')))
		return job ? c.json(job) : notFound(c, 'job')
	})

	return app
}
