// Carries the status and the parsed body, for callers that act on a particular refusal.
export class HttpError extends Error {
	status: number
	body: unknown
	constructor(status: number, message: string, body: unknown) {
		super(message)
		this.status = status
		this.body = body
	}
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
	const r = await fetch(url, init)
	if (!r.ok) {
		let body: unknown = null
		try {
			body = await r.json()
		} catch {}
		const error = (body as { error?: string } | null)?.error
		throw new HttpError(r.status, error || `HTTP ${r.status}`, body)
	}
	return r.status === 204 ? (undefined as T) : r.json()
}

const json = (method: string, body?: unknown): RequestInit => ({
	method,
	headers: { 'Content-Type': 'application/json' },
	body: body === undefined ? undefined : JSON.stringify(body),
})

export const getJson = <T>(url: string) => request<T>(url)
export const postJson = <T>(url: string, body?: unknown) => request<T>(url, json('POST', body))
export const patchJson = <T>(url: string, body?: unknown) => request<T>(url, json('PATCH', body))
export const del = <T>(url: string) => request<T>(url, { method: 'DELETE' })
export const postBody = <T>(url: string, body: BodyInit) => request<T>(url, { method: 'POST', body })
