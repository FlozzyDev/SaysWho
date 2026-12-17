import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import type { GoldenSpeaker, GoldenVersion, GoldenWord } from '../api/golden'
import { useAudioHotkeys } from '../audio/useHotkeys'
import Golden from '../pages/Golden'

// Test helpers for the golden page: made-up records and a fake API behind fetch.

export const gw = (w: string, start: number, speaker = 'speaker_1', ignore?: boolean): GoldenWord => ({
	w,
	start,
	end: start + 0.3,
	speaker,
	...(ignore ? { ignore } : {}),
})

const speaker = (n: number, name: string | null = null, entityId: number | null = null): GoldenSpeaker => ({
	speaker: `speaker_${n}`,
	entityId,
	name,
	label: name ?? `Speaker ${n}`,
})

export const goldenVersion = (
	id: number,
	words: GoldenWord[],
	speakers = [speaker(1, 'Maya'), speaker(2)],
	extra: Partial<GoldenVersion['doc']> = {},
): GoldenVersion => ({
	id,
	createdAt: '2026-05-03T10:15:00Z',
	fromRunId: 9,
	origin: 'review',
	complete: false,
	doc: { words, speakers, note: '', complete: false, ...extra },
})

// "the kettle is" by Maya, then "boiling now" by Speaker 2 at 2 s.
export const kettle = (id = 1) =>
	goldenVersion(id, [
		gw('the', 0),
		gw('kettle', 0.4),
		gw('is', 0.8),
		gw('boiling', 2, 'speaker_2'),
		gw('now', 2.4, 'speaker_2'),
	])

type Reply = { status: number; body: unknown }
export type Edit = Record<string, unknown>

export function fakeApi(start: GoldenVersion | null) {
	const api = {
		current: start,
		edits: [] as Edit[],
		// Version ids, oldest first.
		history: start ? [start.id] : [],
		created: [] as unknown[],
		// What the next edit returns; by default the edit is refused, so a test must say what it expects.
		onEdit: (_edit: Edit): Reply => ({ status: 400, body: { error: 'unexpected edit' } }),
	}
	const json = (r: Reply) => new Response(JSON.stringify(r.body), { status: r.status })
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string, init?: RequestInit) => {
			const body = init?.body ? JSON.parse(String(init.body)) : undefined
			if (url === '/api/people') return json({ status: 200, body: [{ id: 5, label: 'Sam', name: 'Sam' }] })
			if (url === '/api/recordings/abc') {
				const recording = { sha256: 'abc', name: 'kitchen.wav', duration: 8 }
				return json({ status: 200, body: { recording, runs: [], run: { id: 9 } } })
			}
			if (url.endsWith('/golden/history')) {
				return json({ status: 200, body: [...api.history].reverse().map((id) => ({ id })) })
			}
			if (url.endsWith('/golden/edits')) {
				api.edits.push(body)
				const reply = api.onEdit(body)
				if (reply.status === 200) {
					api.current = reply.body as GoldenVersion
					api.history.push(api.current.id)
				}
				return json(reply)
			}
			if (url.endsWith('/golden') && init?.method === 'POST') {
				api.created.push(body)
				api.current = kettle()
				api.history.push(1)
				return json({ status: 201, body: api.current })
			}
			if (url.endsWith('/golden')) {
				return api.current
					? json({ status: 200, body: api.current })
					: json({ status: 404, body: { error: 'no such golden record' } })
			}
			return json({ status: 404, body: { error: `unexpected ${url}` } })
		}),
	)
	return api
}

function Host() {
	useAudioHotkeys()
	return <Golden />
}

export const showGolden = () =>
	render(
		<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
			<MemoryRouter initialEntries={['/recordings/abc/golden']}>
				<Routes>
					<Route path="/recordings/:sha256/golden" element={<Host />} />
				</Routes>
			</MemoryRouter>
		</QueryClientProvider>,
	)
