import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { open, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { extname, isAbsolute, relative, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { createPeaks, HEAD_BYTES, WavError, wavLayout } from './peaks.js'
import { parseRange } from './range.js'

const TYPES = { '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.ogg': 'audio/ogg' }

// A path relative to the data root, as the engine writes them; undefined if it is missing or leaves the root.
export function underRoot(dataDir, path) {
	if (typeof path !== 'string' || path === '' || isAbsolute(path)) return undefined
	const full = resolve(dataDir, path)
	const inside = relative(resolve(dataDir), full)
	return inside === '' || inside.startsWith('..') || isAbsolute(inside) ? undefined : full
}

// Streams a file with byte-range support, or returns undefined when there is no such file.
export async function sendFile(full, rangeHeader) {
	const info = full && (await stat(full).catch(() => undefined))
	if (!info?.isFile()) return undefined
	const headers = {
		'accept-ranges': 'bytes',
		'content-type': TYPES[extname(full).toLowerCase()] ?? 'application/octet-stream',
	}
	const range = parseRange(rangeHeader, info.size)
	if (range === null) {
		return new Response(null, { status: 416, headers: { ...headers, 'content-range': `bytes */${info.size}` } })
	}
	const { start, end } = range ?? { start: 0, end: info.size - 1 }
	headers['content-length'] = String(end - start + 1)
	if (range) headers['content-range'] = `bytes ${start}-${end}/${info.size}`
	const body = info.size === 0 ? null : Readable.toWeb(createReadStream(full, { start, end }))
	return new Response(body, { status: range ? 206 : 200, headers })
}

// The waveform peaks of a WAV file, kept beside it as `<file>.peaks.json` and computed again when the file is newer
// (a later run rewrites a recording's tracks). Undefined when there is no such file; throws when it is not a WAV file
// the peaks reader knows.
export async function peaksFor(full) {
	const info = full && (await stat(full).catch(() => undefined))
	if (!info?.isFile()) return undefined
	const cache = `${full}.peaks.json`
	const cached = await stat(cache).catch(() => undefined)
	if (cached && cached.mtimeMs >= info.mtimeMs) {
		const kept = await readFile(cache, 'utf8').catch(() => undefined)
		if (kept) return JSON.parse(kept)
	}

	const file = await open(full)
	let layout
	try {
		const head = Buffer.alloc(Math.min(HEAD_BYTES, info.size))
		await file.read(head, 0, head.length, 0)
		layout = wavLayout(head, info.size)
	} finally {
		await file.close()
	}
	const peaks = createPeaks(layout)
	if (layout.dataBytes > 0) {
		const end = layout.dataStart + layout.dataBytes - 1
		for await (const chunk of createReadStream(full, { start: layout.dataStart, end })) peaks.add(chunk)
	}
	const result = peaks.result(layout.sampleRate)
	const temp = `${cache}.${randomUUID()}.tmp`
	await writeFile(temp, JSON.stringify(result))
	await rename(temp, cache)
	return result
}

// The peaks as JSON, a 422 when the file is not a WAV file the reader knows, or undefined when there is no file.
export async function sendPeaks(full) {
	try {
		const peaks = await peaksFor(full)
		return peaks && Response.json(peaks)
	} catch (e) {
		if (e instanceof WavError) return Response.json({ error: e.message }, { status: 422 })
		throw e
	}
}
