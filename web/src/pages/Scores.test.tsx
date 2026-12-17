import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, vi } from 'vitest'
import type { Scores as ScoresData } from '../api/scores'
import Scores, { averageLabel } from './Scores'

let scores: ScoresData

beforeEach(() => {
	scores = {
		recordings: [
			{
				sha256: 'abc',
				name: 'standup.wav',
				kind: 'B',
				duration: 125,
				complete: true,
				methods: {
					fusion: { runId: 1, wer: 0.125, cpwer: 0.2, countRight: true, identityRight: 2, identityTotal: 2 },
					mixAssign: { runId: 2, wer: null, cpwer: 0.5, countRight: false, identityRight: 1, identityTotal: 3 },
				},
			},
			{
				sha256: 'def',
				name: 'call.wav',
				kind: 'A',
				duration: 60,
				complete: false,
				methods: {
					fusion: { runId: 3, wer: 0.3, cpwer: 0.3, countRight: true, identityRight: 1, identityTotal: 1 },
				},
			},
		],
		averages: {
			fusion: { recordings: 1, wer: 0.125, cpwer: 0.2, countRight: 1, identityRight: 2, identityTotal: 2 },
			mixAssign: { recordings: 1, wer: null, cpwer: 0.5, countRight: 0, identityRight: 1, identityTotal: 3 },
		},
	}
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => new Response(JSON.stringify(scores))),
	)
})
afterEach(() => vi.unstubAllGlobals())

const show = () =>
	render(
		<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
			<MemoryRouter>
				<Scores />
			</MemoryRouter>
		</QueryClientProvider>,
	)

const cells = (row: HTMLElement) =>
	within(row)
		.getAllByRole('cell')
		.map((c) => c.textContent)

describe('Scores', () => {
	it('shows a row per recording with percentages and marks', async () => {
		show()
		expect(await screen.findByRole('link', { name: 'standup.wav' })).toHaveAttribute('href', '/recordings/abc')
		const rows = screen.getAllByRole('row')
		expect(cells(rows[2])).toEqual([
			'standup.wav',
			'mixed conversation',
			'2:05',
			'complete',
			'12.5%',
			'20.0%',
			'right',
			'2 of 2',
			'-',
			'50.0%',
			'wrong',
			'1 of 3',
		])
	})

	it('shows dashes for a method with no run and marks drafts', async () => {
		show()
		await screen.findByText('call.wav')
		const row = screen.getAllByRole('row')[3]
		expect(cells(row)).toEqual([
			'call.wav',
			'single voice',
			'1:00',
			'draft',
			'30.0%',
			'30.0%',
			'right',
			'1 of 1',
			'-',
			'-',
			'-',
			'-',
		])
	})

	it('ends with the averages and how many recordings they cover', async () => {
		show()
		await screen.findByText('call.wav')
		const rows = screen.getAllByRole('row')
		const last = cells(rows[rows.length - 1])
		expect(last).toEqual([
			'Average over 1 complete golden record',
			'12.5%',
			'20.0%',
			'1 of 1',
			'2 of 2',
			'-',
			'50.0%',
			'0 of 1',
			'1 of 3',
		])
	})

	it('counts the recordings per method in the label when the methods cover different numbers', () => {
		const one = { recordings: 1, wer: 0.1, cpwer: 0.1, countRight: 1, identityRight: 0, identityTotal: 0 }
		expect(averageLabel({ fusion: { ...one, recordings: 3 }, mixAssign: one })).toBe(
			'Average over complete golden records (Fusion 3, Mix and assign 1)',
		)
		expect(averageLabel({ fusion: { ...one, recordings: 2 }, mixAssign: { ...one, recordings: 2 } })).toBe(
			'Average over 2 complete golden records',
		)
		expect(averageLabel({ mixAssign: one })).toBe('Average over 1 complete golden record')
		expect(averageLabel({})).toBe('Average over complete golden records')
	})

	it('explains how to make a golden record when there are none', async () => {
		scores = { recordings: [], averages: {} }
		show()
		expect(await screen.findByText(/No recording has a golden record/)).toBeInTheDocument()
	})
})
