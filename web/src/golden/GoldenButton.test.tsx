import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, vi } from 'vitest'
import GoldenButton from './GoldenButton'
import { fakeApi, kettle } from './testApi'

afterEach(() => vi.unstubAllGlobals())

const show = () =>
	render(
		<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
			<MemoryRouter initialEntries={['/recordings/abc']}>
				<Routes>
					<Route path="/recordings/abc" element={<GoldenButton sha256="abc" runId={4} />} />
					<Route path="/recordings/abc/golden" element={<p>editor</p>} />
				</Routes>
			</MemoryRouter>
		</QueryClientProvider>,
	)

describe('GoldenButton', () => {
	it('imports a transcript file as the record and opens it', async () => {
		const api = fakeApi(null)
		show()
		const truth = { speakers: [{ id: 'speaker_1' }], turns: [{ speaker: 'speaker_1', start: 0, end: 1, text: 'hi' }] }
		const pick = await screen.findByLabelText('Import a transcript')
		fireEvent.change(pick, { target: { files: [new File([JSON.stringify(truth)], 'truth.json')] } })
		expect(await screen.findByText('editor')).toBeInTheDocument()
		expect(api.created).toEqual([{ runId: 4, truth }])
	})

	it('says so when the file is not a transcript', async () => {
		const api = fakeApi(null)
		show()
		const pick = await screen.findByLabelText('Import a transcript')
		fireEvent.change(pick, { target: { files: [new File(['not json'], 'notes.txt')] } })
		expect(await screen.findByText('That file is not a JSON transcript.')).toBeInTheDocument()
		expect(api.created).toEqual([])
	})

	it('links to the record when there is one', async () => {
		fakeApi(kettle())
		show()
		const link = await screen.findByRole('link', { name: 'Open golden record' })
		expect(link).toHaveAttribute('href', '/recordings/abc/golden')
	})

	it('only offers to view a record that came with the test data', async () => {
		fakeApi({ ...kettle(), origin: 'imported' })
		show()
		const link = await screen.findByRole('link', { name: 'View golden record (test data)' })
		expect(link).toHaveAttribute('href', '/recordings/abc/golden')
		expect(screen.queryByRole('button')).toBeNull()
		expect(screen.queryByRole('link', { name: 'Open golden record' })).toBeNull()
	})

	it('creates the draft from the run being viewed and opens it', async () => {
		const api = fakeApi(null)
		show()
		fireEvent.click(await screen.findByRole('button', { name: 'Create golden record' }))
		expect(await screen.findByText('editor')).toBeInTheDocument()
		expect(api.created).toEqual([{ runId: 4 }])
	})
})
