import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, vi } from 'vitest'
import type { Person } from '../api/people'
import People from './People'

const person = (id: number, name: string | null, extra: Partial<Person> = {}): Person => ({
	id,
	label: name ?? `Unknown ${id}`,
	name,
	samples: 3,
	createdAt: '2026-03-04T10:00:00Z',
	recordings: [],
	...extra,
})

let people: Person[]
let refusal: { status: number; error: string } | null
const calls: { method: string; url: string; body: unknown }[] = []

beforeEach(() => {
	calls.length = 0
	refusal = null
	people = [
		person(1, null),
		person(2, 'Maya', { recordings: [{ sha256: 'abc', name: 'standup.wav', runId: 4, speaker: 'speaker_1' }] }),
		person(3, 'Leo'),
	]
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string, init?: RequestInit) => {
			const method = init?.method ?? 'GET'
			calls.push({ method, url, body: init?.body ? JSON.parse(init.body as string) : undefined })
			if (method !== 'GET' && refusal) {
				return new Response(JSON.stringify({ error: refusal.error }), { status: refusal.status })
			}
			const id = Number(url.split('/')[3])
			if (method === 'DELETE' || (method === 'POST' && url.endsWith('/merge'))) {
				people = people.filter((p) => p.id !== id)
			}
			return new Response(JSON.stringify(method === 'GET' ? people : { ok: true }), { status: 200 })
		}),
	)
})
afterEach(() => vi.unstubAllGlobals())

const show = () =>
	render(
		<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
			<MemoryRouter>
				<People />
			</MemoryRouter>
		</QueryClientProvider>,
	)

const type = (label: string, value: string, key = 'Enter') => {
	const input = screen.getByLabelText(label)
	fireEvent.change(input, { target: { value } })
	fireEvent.keyDown(input, { key })
}

const rowOf = (text: string) => screen.getByText(text).closest('tr') as HTMLElement

describe('People', () => {
	it('lists named people first, with their recordings as links', async () => {
		show()
		await screen.findByText('Maya')
		const rows = screen.getAllByRole('row').slice(1)
		expect(rows.map((r) => within(r).getAllByRole('button')[0].textContent)).toEqual(['Maya', 'Leo', 'Unknown 1'])
		expect(screen.getByRole('link', { name: 'standup.wav' })).toHaveAttribute('href', '/recordings/abc')
		expect(within(rowOf('Maya')).getByText('4 Mar 2026')).toBeInTheDocument()
	})

	it('shows the empty state', async () => {
		people = []
		show()
		expect(await screen.findByText(/pnpm enroll/)).toBeInTheDocument()
	})

	it('renames on Enter and cancels on Escape', async () => {
		show()
		fireEvent.click(await screen.findByText('Unknown 1'))
		type('Name for Unknown 1', 'Sam')
		await waitFor(() => expect(calls).toContainEqual({ method: 'PATCH', url: '/api/people/1', body: { name: 'Sam' } }))

		fireEvent.click(await screen.findByText('Leo'))
		type('Name for Leo', 'x', 'Escape')
		expect(screen.queryByLabelText('Name for Leo')).toBeNull()
		expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(1)
	})

	it('shows a refusal and offers the merge on a 409', async () => {
		refusal = { status: 409, error: 'Maya is already a person; merge them instead' }
		show()
		fireEvent.click(await screen.findByText('Leo'))
		type('Name for Leo', 'maya')
		expect(await screen.findByText(/already a person/)).toBeInTheDocument()
		refusal = null
		fireEvent.click(screen.getByRole('button', { name: 'Merge into Maya' }))
		await waitFor(() => expect(calls).toContainEqual({ method: 'POST', url: '/api/people/3/merge', body: { into: 2 } }))
	})

	it('merges after a confirming sentence and refreshes the list', async () => {
		show()
		await screen.findByText('Maya')
		fireEvent.click(within(rowOf('Leo')).getByRole('button', { name: 'Merge' }))
		fireEvent.change(screen.getByLabelText('Merge Leo into'), { target: { value: '2' } })
		expect(screen.getByText(/Leo will disappear into Maya/)).toBeInTheDocument()
		fireEvent.click(within(rowOf('Leo')).getAllByRole('button', { name: 'Merge' })[0])
		await waitFor(() => expect(calls).toContainEqual({ method: 'POST', url: '/api/people/3/merge', body: { into: 2 } }))
		await waitFor(() => expect(screen.queryByText('Leo')).toBeNull())
	})

	it('asks before deleting', async () => {
		show()
		await screen.findByText('Leo')
		fireEvent.click(within(rowOf('Leo')).getByRole('button', { name: 'Delete' }))
		expect(screen.getByText(/3 voice samples are deleted too/)).toBeInTheDocument()
		expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
		fireEvent.click(within(rowOf('Leo')).getAllByRole('button', { name: 'Delete' })[0])
		await waitFor(() => expect(calls).toContainEqual({ method: 'DELETE', url: '/api/people/3', body: undefined }))
	})

	it('says sample in the singular for one', async () => {
		people = [person(1, 'Leo', { samples: 1 })]
		show()
		await screen.findByText('Leo')
		fireEvent.click(within(rowOf('Leo')).getByRole('button', { name: 'Delete' }))
		expect(screen.getByText(/Their 1 voice sample is deleted too/)).toBeInTheDocument()
	})

	it('shows the server message when a delete or merge is refused', async () => {
		refusal = { status: 409, error: 'a recording is being processed; try again when it is done' }
		show()
		await screen.findByText('Leo')
		fireEvent.click(within(rowOf('Leo')).getByRole('button', { name: 'Delete' }))
		fireEvent.click(within(rowOf('Leo')).getAllByRole('button', { name: 'Delete' })[0])
		expect(await within(rowOf('Leo')).findByRole('alert')).toHaveTextContent('a recording is being processed')

		fireEvent.click(within(rowOf('Maya')).getByRole('button', { name: 'Merge' }))
		fireEvent.change(screen.getByLabelText('Merge Maya into'), { target: { value: '3' } })
		fireEvent.click(within(rowOf('Maya')).getAllByRole('button', { name: 'Merge' })[0])
		expect(await within(rowOf('Maya')).findByRole('alert')).toHaveTextContent('a recording is being processed')
	})
})
