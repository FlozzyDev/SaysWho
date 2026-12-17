import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router'
import { vi } from 'vitest'
import type { GoldenVersion } from '../api/golden'
import type { Run } from '../api/recording'
import type { DiffCell, RunScore } from '../api/score'

// Test helpers for the score panel and the differences view: a made-up score and a fake API behind fetch.

const side = (w: string, start: number, speaker: string) => ({ w, start, speaker })
export const same = (w: string, t: number, g = 'speaker_1', r = 'speaker_1'): DiffCell => ({
	type: 'same',
	golden: side(w, t, g),
	run: side(w, t, r),
})
export const wrong = (gw: string, rw: string, t: number, g = 'speaker_1'): DiffCell => ({
	type: 'wrong',
	golden: side(gw, t, g),
	run: side(rw, t, 'speaker_1'),
})
export const missed = (w: string, t: number, g = 'speaker_1'): DiffCell => ({ type: 'missed', golden: side(w, t, g) })
export const extra = (w: string, t: number, r = 'speaker_2'): DiffCell => ({ type: 'extra', run: side(w, t, r) })

// Labels come from the turns: the run's speaker_1 is "Leo", speaker_2 "Unknown 7".
export const run = {
	id: 9,
	people: [],
	turns: [
		{ speaker: 'speaker_1', label: 'Leo', start: 0, end: 1, text: '', words: [] },
		{ speaker: 'speaker_2', label: 'Unknown 7', start: 1, end: 2, text: '', words: [] },
	],
} as unknown as Run

export const golden = (complete = true): GoldenVersion => ({
	id: 3,
	createdAt: '2026-05-03T10:15:00Z',
	fromRunId: 9,
	origin: 'review',
	complete,
	doc: {
		words: [],
		speakers: [
			{ speaker: 'speaker_1', entityId: 2, name: 'Maya', label: 'Maya' },
			{ speaker: 'speaker_2', entityId: 5, name: 'Sam', label: 'Sam' },
			{ speaker: 'speaker_3', entityId: 8, name: 'Ada', label: 'Ada' },
		],
		note: '',
		complete,
	},
})

export const score = (extra: Partial<RunScore> = {}): RunScore => ({
	words: { wer: 0.25, hits: 6, substitutions: 1, deletions: 1, insertions: 0, words: 8 },
	speakers: { cpwer: 0.375 },
	count: { golden: 3, run: 2, right: false },
	mapping: { pairs: [], unmatchedRun: [], unmatchedGolden: [] },
	identity: {
		right: 1,
		wrong: 1,
		missed: 1,
		total: 3,
		speakers: [
			{ speaker: 'speaker_1', entityId: 2, run: 'speaker_2', got: 2, result: 'right' },
			{ speaker: 'speaker_2', entityId: 5, run: 'speaker_1', got: 4, result: 'wrong' },
			{ speaker: 'speaker_3', entityId: 8, run: null, got: null, result: 'missed' },
		],
	},
	diff: [],
	goldenVersion: 3,
	...extra,
})

type Reply = { status: number; body: unknown }
const notFound: Reply = { status: 404, body: { error: 'no golden record' } }

// The record's history, newest first: id 3 is its second version.
export const HISTORY = [{ id: 4 }, { id: 3 }, { id: 1 }]

// Answers the golden record, its history and the score; anything else is a 404.
export function fakeApi(g: GoldenVersion | null, s: RunScore | Reply) {
	const urls: string[] = []
	const scoreReply = 'status' in s ? s : { status: 200, body: s }
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string) => {
			urls.push(url)
			const r = url.endsWith('/golden/history')
				? { status: 200, body: HISTORY }
				: url.endsWith('/golden')
					? g
						? { status: 200, body: g }
						: notFound
					: url === '/api/runs/9/score'
						? scoreReply
						: notFound
			return new Response(JSON.stringify(r.body), { status: r.status })
		}),
	)
	return urls
}

export const renderWithApi = (ui: ReactNode) =>
	render(
		<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
			<MemoryRouter>{ui}</MemoryRouter>
		</QueryClientProvider>,
	)
