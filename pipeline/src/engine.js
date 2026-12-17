const defined = (body) => Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined))

// Longest wait for one engine answer whose work does not grow with the recording.
export const TIMEOUT_MS = 10 * 60 * 1000
// Wait allowed per second of audio for the calls whose work does (diarize, split, transcribe), never under TIMEOUT_MS.
export const WAIT_PER_AUDIO_SECOND_MS = 500

export const timeoutFor = (seconds, floorMs = TIMEOUT_MS) =>
	Math.ceil(Math.max(floorMs, Number.isFinite(seconds) ? seconds * WAIT_PER_AUDIO_SECOND_MS : 0))

const late = (cause) => new Error('the engine did not answer in time', { cause })

export function createEngine({
	baseUrl = process.env.ENGINE_URL ?? 'http://localhost:5005',
	fetch = globalThis.fetch,
	timeoutMs = TIMEOUT_MS,
} = {}) {
	async function call(route, body, waitMs = timeoutMs) {
		const init =
			body === undefined
				? { method: 'GET' }
				: { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(defined(body)) }
		let res
		try {
			res = await fetch(baseUrl + route, { ...init, signal: AbortSignal.timeout(waitMs) })
		} catch (cause) {
			if (cause.name === 'TimeoutError') throw late(cause)
			throw new Error(`cannot reach the engine at ${baseUrl}: ${cause.message}`, { cause })
		}
		const data = await res.json().catch((cause) => {
			if (cause.name === 'TimeoutError') throw late(cause)
			return null
		})
		if (!res.ok) {
			const err = new Error(data?.error ?? res.statusText)
			err.status = res.status
			err.route = route
			throw err
		}
		return data
	}

	// `seconds` is the recording's length, when the caller knows it.
	const long = (route, body, seconds) => call(route, body, timeoutFor(seconds, timeoutMs))

	return {
		health: () => call('/health'),
		probe: (path, force) => call('/probe', { path, force }),
		diarize: (path, { maxSpeakers, exact } = {}, seconds) =>
			long('/diarize', { path, max_speakers: maxSpeakers, exact }, seconds),
		split: (path, timeline, outDir, seconds) => long('/split', { path, timeline, out_dir: outDir }, seconds),
		transcribe: (path, seconds) => long('/transcribe', { path }, seconds),
		embed: (path, exclude) => call('/embed', { path, exclude }),
		llm: (messages, { maxTokens } = {}) => call('/llm', { messages, max_tokens: maxTokens }),
		wer: (reference, hypothesis) => call('/score/wer', { reference, hypothesis }),
		cpwer: (reference, hypothesis) => call('/score/cpwer', { reference, hypothesis }),
	}
}
