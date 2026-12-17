import { describe, expect, it } from 'vitest'
import { createEngine, TIMEOUT_MS, timeoutFor, WAIT_PER_AUDIO_SECOND_MS } from './engine.js'

function fake(status = 200, body = { ok: true }, statusText = '') {
	const calls = []
	const fetch = async (url, init) => {
		calls.push({ url, init, body: init.body && JSON.parse(init.body) })
		return { ok: status >= 200 && status < 300, status, statusText, json: async () => body }
	}
	return { calls, engine: createEngine({ baseUrl: 'http://eng', fetch }) }
}

describe('routes and bodies', () => {
	it('health is a GET', async () => {
		const { engine, calls } = fake(200, { ok: true, gpu: 'x' })
		expect(await engine.health()).toEqual({ ok: true, gpu: 'x' })
		expect(calls[0].url).toBe('http://eng/health')
		expect(calls[0].init.method).toBe('GET')
	})

	it('probe sends path and force', async () => {
		const { engine, calls } = fake()
		await engine.probe('a.wav', 'stereo')
		expect(calls[0].url).toBe('http://eng/probe')
		expect(calls[0].init.method).toBe('POST')
		expect(calls[0].body).toEqual({ path: 'a.wav', force: 'stereo' })
	})

	it('omits undefined options', async () => {
		const { engine, calls } = fake()
		await engine.probe('a.wav')
		await engine.diarize('a.wav')
		await engine.embed('a.wav')
		expect(calls[0].body).toEqual({ path: 'a.wav' })
		expect(calls[1].body).toEqual({ path: 'a.wav' })
		expect(calls[2].body).toEqual({ path: 'a.wav' })
	})

	it('diarize uses snake_case keys', async () => {
		const { engine, calls } = fake()
		await engine.diarize('a.wav', { maxSpeakers: 3, exact: 2 })
		expect(calls[0].url).toBe('http://eng/diarize')
		expect(calls[0].body).toEqual({ path: 'a.wav', max_speakers: 3, exact: 2 })
	})

	it('split sends the timeline and out_dir', async () => {
		const { engine, calls } = fake()
		const timeline = [{ speaker: 'speaker_1', start: 0, end: 1.5 }]
		await engine.split('a.wav', timeline, 'out/dir')
		expect(calls[0].url).toBe('http://eng/split')
		expect(calls[0].body).toEqual({ path: 'a.wav', timeline, out_dir: 'out/dir' })
	})

	it('transcribe and embed', async () => {
		const { engine, calls } = fake()
		await engine.transcribe('a.wav')
		await engine.embed('a.wav', [{ start: 1, end: 2 }])
		expect(calls[0].url).toBe('http://eng/transcribe')
		expect(calls[0].body).toEqual({ path: 'a.wav' })
		expect(calls[1].url).toBe('http://eng/embed')
		expect(calls[1].body).toEqual({ path: 'a.wav', exclude: [{ start: 1, end: 2 }] })
	})

	it('llm posts the messages and max_tokens, and leaves max_tokens out when not given', async () => {
		const { engine, calls } = fake()
		const messages = [{ role: 'user', content: 'Say hi.' }]
		await engine.llm(messages, { maxTokens: 64 })
		await engine.llm(messages)
		expect(calls[0].url).toBe('http://eng/llm')
		expect(calls[0].init.method).toBe('POST')
		expect(calls[0].body).toEqual({ messages, max_tokens: 64 })
		expect(calls[1].body).toEqual({ messages })
	})

	it('wer and cpwer go to the score routes', async () => {
		const { engine, calls } = fake()
		const reference = [{ w: 'hi', speaker: 'speaker_1' }]
		const hypothesis = [{ w: 'ho', speaker: 'speaker_1' }]
		await engine.wer(reference, hypothesis)
		await engine.cpwer(reference, hypothesis)
		expect(calls[0].url).toBe('http://eng/score/wer')
		expect(calls[1].url).toBe('http://eng/score/cpwer')
		expect(calls[1].body).toEqual({ reference, hypothesis })
	})
})

describe('errors', () => {
	it.each([
		[400, 'bad path'],
		[404, 'no such file: a.wav'],
		[422, 'bad body'],
		[500, 'internal error'],
	])('%i becomes an error with the body message', async (status, message) => {
		const { engine } = fake(status, { error: message })
		const err = await engine.transcribe('a.wav').catch((e) => e)
		expect(err).toBeInstanceOf(Error)
		expect(err.message).toBe(message)
		expect(err.status).toBe(status)
		expect(err.route).toBe('/transcribe')
	})

	it('falls back to the status text', async () => {
		const { engine } = fake(500, null, 'Server Error')
		const err = await engine.health().catch((e) => e)
		expect(err.message).toBe('Server Error')
		expect(err.status).toBe(500)
		expect(err.route).toBe('/health')
	})

	it('reports an unreachable engine', async () => {
		const engine = createEngine({
			baseUrl: 'http://eng',
			fetch: async () => {
				throw new TypeError('fetch failed')
			},
		})
		const err = await engine.health().catch((e) => e)
		expect(err.message).toContain('cannot reach the engine at http://eng')
		expect(err.status).toBeUndefined()
	})
})

describe('timeout', () => {
	it('gives up on an engine that never answers', async () => {
		const fetch = (_url, init) =>
			new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)))
		const engine = createEngine({ baseUrl: 'http://eng', fetch, timeoutMs: 20 })
		await expect(engine.probe('a.wav')).rejects.toThrow(/^the engine did not answer in time$/)
	})

	it('scales the wait with the recording for diarize, split and transcribe, never under the floor', () => {
		expect(timeoutFor(undefined)).toBe(TIMEOUT_MS)
		expect(timeoutFor(60)).toBe(TIMEOUT_MS)
		expect(timeoutFor(3600)).toBe(3600 * WAIT_PER_AUDIO_SECOND_MS)
		expect(timeoutFor(7200)).toBeGreaterThan(timeoutFor(3600))
		expect(timeoutFor(3600)).toBeGreaterThan(TIMEOUT_MS)
		expect(timeoutFor(0.1, 20)).toBe(Math.max(20, 0.1 * WAIT_PER_AUDIO_SECOND_MS))
	})

	it('waits a whole number of milliseconds for a length with a fraction, as the abort timer needs', async () => {
		expect(Number.isInteger(timeoutFor(3602.0993))).toBe(true)
		const { engine, calls } = fake()
		await engine.diarize('a.wav', {}, 3602.0993)
		expect(calls).toHaveLength(1)
	})

	it('waits longer for a long recording on the routes whose work grows with it, not on others', async () => {
		const slow = WAIT_PER_AUDIO_SECOND_MS / 10
		const fetch = (_url, init) =>
			new Promise((resolve, reject) => {
				const timer = setTimeout(() => resolve({ ok: true, status: 200, json: async () => ({ words: [] }) }), slow)
				init.signal.addEventListener('abort', () => {
					clearTimeout(timer)
					reject(init.signal.reason)
				})
			})
		const engine = createEngine({ baseUrl: 'http://eng', fetch, timeoutMs: slow / 5 })
		const seconds = 1
		await expect(engine.transcribe('a.wav', seconds)).resolves.toEqual({ words: [] })
		await expect(engine.diarize('a.wav', {}, seconds)).resolves.toBeTruthy()
		await expect(engine.split('a.wav', [], 'out', seconds)).resolves.toBeTruthy()
		await expect(engine.transcribe('a.wav')).rejects.toThrow(/did not answer in time/)
		await expect(engine.embed('a.wav')).rejects.toThrow(/did not answer in time/)
	})

	it('keeps the length out of the request body', async () => {
		const { engine, calls } = fake()
		await engine.transcribe('a.wav', 3600)
		await engine.diarize('a.wav', { maxSpeakers: 2 }, 3600)
		await engine.split('a.wav', [], 'out', 3600)
		expect(calls.map((c) => c.body)).toEqual([
			{ path: 'a.wav' },
			{ path: 'a.wav', max_speakers: 2 },
			{ path: 'a.wav', timeline: [], out_dir: 'out' },
		])
	})

	it('sends every request with a signal', async () => {
		const { engine, calls } = fake()
		await engine.health()
		await engine.transcribe('a.wav')
		expect(calls.every((c) => c.init.signal instanceof AbortSignal)).toBe(true)
	})
})
