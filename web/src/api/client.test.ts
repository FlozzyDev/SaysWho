import { del, getJson, HttpError, postJson } from './client'

const reply = (status: number, body: unknown) =>
	vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status })))

afterEach(() => vi.unstubAllGlobals())

describe('client', () => {
	it('returns the parsed body', async () => {
		reply(200, { n: 3 })
		expect(await getJson('/api/x')).toEqual({ n: 3 })
	})

	it('turns an error response into an Error with the server message', async () => {
		reply(409, { error: 'name already taken' })
		await expect(postJson('/api/people', { name: 'a' })).rejects.toThrow('name already taken')
	})

	it('keeps the status and the parsed body on the error', async () => {
		reply(409, { error: 'stale', latest: { id: 7 } })
		const err = await getJson<never>('/api/x').catch((e: HttpError) => e)
		expect(err).toBeInstanceOf(HttpError)
		expect([err.status, err.body]).toEqual([409, { error: 'stale', latest: { id: 7 } }])
	})

	it('falls back to the status when the body is not JSON', async () => {
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('boom', { status: 502 })))
		await expect(del('/api/people/1')).rejects.toThrow('HTTP 502')
	})

	it('sends the body as JSON', async () => {
		reply(200, {})
		await postJson('/api/x', { a: 1 })
		const [, init] = vi.mocked(fetch).mock.calls[0]
		expect(init?.method).toBe('POST')
		expect(init?.body).toBe('{"a":1}')
	})
})
