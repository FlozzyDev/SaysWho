import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'
import type { Analysis } from '../api/analysis'
import AnalysisPanel from './AnalysisPanel'

const base = { model: 'fake-llm', createdAt: '2026-05-02T09:00:00Z', seconds: 1, input: null }
const prompt = [{ role: 'user', content: 'Transcript: hello' }]

const summary: Analysis = {
	...base,
	id: 1,
	task: 'summary',
	title: 'Summary',
	prompt,
	result: { text: 'They talked about kettles.' },
}
const answer: Analysis = {
	...base,
	id: 2,
	task: 'ask',
	title: 'Question',
	input: 'What boiled?',
	prompt,
	result: { text: 'The kettle did.' },
}
const check: Analysis = {
	...base,
	id: 3,
	task: 'speakers',
	title: 'Who is speaking',
	prompt,
	result: {
		speakers: [
			{ speaker: 'speaker_1', label: 'Maya', name: 'Maya', evidence: 'thanks Maya' },
			{ speaker: 'speaker_2', label: 'Speaker 2', name: null, evidence: null },
		],
		verdicts: [
			{ speaker: 'speaker_1', name: 'Maya', known: 'Maya', verdict: 'agrees' },
			{ speaker: 'speaker_2', name: null, known: null, verdict: 'no name heard' },
		],
	},
}
const unreadable: Analysis = {
	...base,
	id: 4,
	task: 'speakers',
	title: 'Who is speaking',
	prompt,
	result: null,
	output: 'no json here',
}

let list: Analysis[]
let jobs: unknown[]
let job5: unknown
let fetchFails: boolean
let posts: unknown[]

beforeEach(() => {
	list = []
	jobs = []
	job5 = { id: 5, kind: 'analysis', state: 'done', step: null, result: null, error: null }
	posts = []
	fetchFails = false
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string, init?: RequestInit) => {
			if (init?.method === 'POST') {
				if (fetchFails) return new Response(JSON.stringify({ error: 'busy' }), { status: 500 })
				posts.push(JSON.parse(init.body as string))
				return new Response(JSON.stringify({ jobId: 5 }), { status: 202 })
			}
			if (url === '/api/jobs') return new Response(JSON.stringify(jobs))
			if (url === '/api/jobs/5') return new Response(JSON.stringify(job5))
			return new Response(JSON.stringify(list))
		}),
	)
})
afterEach(() => vi.unstubAllGlobals())

const show = () =>
	render(
		<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
			<AnalysisPanel runId={9} />
		</QueryClientProvider>,
	)

describe('AnalysisPanel', () => {
	it('shows each kind of result, newest first, with its prompt', async () => {
		list = [unreadable, check, answer, summary]
		show()
		const items = await screen
			.findAllByRole('listitem', {}, { timeout: 2000 })
			.then((all) => all.filter((li) => li.querySelector('details') && !li.closest('details')))
		expect(items.map((li) => li.querySelector('span')?.textContent)).toEqual([
			'Who is speaking',
			'Who is speaking',
			'Question',
			'Summary',
		])
		expect(screen.getByText('They talked about kettles.')).toBeInTheDocument()
		expect(screen.getByText('What boiled?')).toBeInTheDocument()
		expect(screen.getByText('The kettle did.')).toBeInTheDocument()
		const row = screen.getByRole('row', { name: /thanks Maya/ })
		expect(
			within(row)
				.getAllByRole('cell')
				.map((c) => c.textContent),
		).toEqual(['Maya', 'Maya', 'agrees', 'thanks Maya'])
		expect(screen.getByRole('row', { name: /Speaker 2/ })).toHaveTextContent('no name heard')
		expect(screen.getByText(/could not be read/)).toBeInTheDocument()
		expect(screen.getByText('no json here')).toBeInTheDocument()
		expect(screen.getAllByText('fake-llm', { exact: false })).toHaveLength(4)
		expect(screen.getAllByText('Prompt')).toHaveLength(4)
	})

	it('shows how many parts a long transcript took and every call in the prompt', async () => {
		const call = (content: string) => [{ role: 'user', content }]
		list = [
			{
				...summary,
				prompt: [call('Transcript part one'), call('Transcript part two'), call('Summaries of the parts')],
				result: { text: 'They talked for an hour.', parts: 2 },
			},
		]
		show()
		expect(await screen.findByText('They talked for an hour.', {}, { timeout: 2000 })).toBeInTheDocument()
		expect(screen.getByText(/fake-llm in 2 parts/)).toBeInTheDocument()
		expect(screen.getAllByText(/^Call \d of 3$/).map((p) => p.textContent)).toEqual([
			'Call 1 of 3',
			'Call 2 of 3',
			'Call 3 of 3',
		])
		for (const content of ['Transcript part one', 'Transcript part two', 'Summaries of the parts'])
			expect(screen.getByText(content)).toBeInTheDocument()
	})

	it('sends a question on Enter and refuses empty and over-long ones', async () => {
		show()
		const box = await screen.findByLabelText('Ask about this recording')
		const ask = screen.getByRole('button', { name: 'Ask' })
		expect(ask).toBeDisabled()
		fireEvent.change(box, { target: { value: '   ' } })
		expect(ask).toBeDisabled()
		fireEvent.submit(box.closest('form') as HTMLFormElement)
		fireEvent.change(box, { target: { value: 'x'.repeat(501) } })
		expect(ask).toBeDisabled()
		expect(screen.getByText(/at most 500 characters/)).toBeInTheDocument()
		fireEvent.submit(box.closest('form') as HTMLFormElement)
		expect(posts).toEqual([])

		fireEvent.change(box, { target: { value: ' What boiled? ' } })
		expect(ask).toBeEnabled()
		fireEvent.submit(box.closest('form') as HTMLFormElement)
		await waitFor(() => expect(posts).toEqual([{ task: 'ask', input: 'What boiled?' }]))
		await waitFor(() => expect(box).toHaveValue(''))
	})

	it('starts a summary and a speakers check from the buttons', async () => {
		show()
		fireEvent.click(await screen.findByRole('button', { name: 'Summarize' }))
		await waitFor(() => expect(posts).toEqual([{ task: 'summary' }]))
		await waitFor(() => expect(screen.getByRole('button', { name: 'Check speakers' })).toBeEnabled())
		fireEvent.click(screen.getByRole('button', { name: 'Check speakers' }))
		await waitFor(() => expect(posts).toEqual([{ task: 'summary' }, { task: 'speakers' }]))
	})

	it("disables the controls while this panel's job runs", async () => {
		job5 = { id: 5, kind: 'analysis', state: 'queued', step: null, result: null, error: null }
		show()
		const box = await screen.findByLabelText('Ask about this recording')
		fireEvent.change(box, { target: { value: 'What boiled?' } })
		expect(screen.getByRole('button', { name: 'Ask' })).toBeEnabled()
		fireEvent.click(screen.getByRole('button', { name: 'Summarize' }))
		await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Waiting for another job to finish.'))
		for (const name of ['Summarize', 'Check speakers', 'Ask']) {
			expect(screen.getByRole('button', { name })).toBeDisabled()
		}
		expect(box).toBeDisabled()
	})

	it('says plainly when a job found in the list is running', async () => {
		jobs = [{ id: 5, kind: 'analysis', state: 'running', step: null, result: null, error: null }]
		job5 = jobs[0]
		show()
		expect(await screen.findByRole('status')).toHaveTextContent('Another analysis is running')
		expect(screen.getByRole('button', { name: 'Summarize' })).toBeDisabled()
	})

	it('keeps the question when the request fails', async () => {
		fetchFails = true
		show()
		const box = await screen.findByLabelText('Ask about this recording')
		fireEvent.change(box, { target: { value: 'What boiled?' } })
		fireEvent.submit(box.closest('form') as HTMLFormElement)
		expect(await screen.findByRole('alert')).toHaveTextContent('busy')
		expect(box).toHaveValue('What boiled?')
	})

	it('shows the error of a failed job', async () => {
		job5 = { id: 5, kind: 'analysis', state: 'error', step: null, result: null, error: 'engine is down' }
		show()
		fireEvent.click(await screen.findByRole('button', { name: 'Summarize' }))
		expect(await screen.findByRole('alert')).toHaveTextContent('engine is down')
		await waitFor(() => expect(screen.getByRole('button', { name: 'Summarize' })).toBeEnabled())
	})
})
