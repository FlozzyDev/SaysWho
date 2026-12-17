import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, vi } from 'vitest'
import type { Job, Recording } from '../api/recordings'
import Recordings from './Recordings'

const rec = (sha256: string, extra: Partial<Recording> = {}): Recording => ({
	sha256,
	name: `${sha256}.wav`,
	createdAt: '2026-03-04T10:00:00Z',
	runCount: 1,
	kind: 'B',
	duration: 125,
	narrowband: false,
	golden: null,
	latest: {
		runId: 1,
		method: 'fusion',
		createdAt: '2026-03-04T10:00:00Z',
		speakers: 2,
		labels: { speaker_1: 'Maya', speaker_2: 'Leo' },
	},
	...extra,
})

let recordings: Recording[]
let jobs: Job[]
let uploadReply: Response
let sent: { url: string; body: unknown } | undefined
let queue: Job[]
let jobReply: (() => Response) | null

beforeEach(() => {
	sent = undefined
	recordings = []
	jobs = []
	queue = []
	jobReply = null
	uploadReply = new Response(JSON.stringify({ jobId: 7 }), { status: 202 })
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string, init?: RequestInit) => {
			if (url.startsWith('/api/uploads')) {
				sent = { url, body: init?.body }
				return uploadReply
			}
			if (url === '/api/jobs') return new Response(JSON.stringify(queue))
			if (url === '/api/jobs/7' && jobReply) return jobReply()
			if (url === '/api/jobs/7') return new Response(JSON.stringify(jobs.shift() ?? { id: 7, state: 'queued' }))
			return new Response(JSON.stringify(recordings))
		}),
	)
})
afterEach(() => vi.unstubAllGlobals())

const show = () =>
	render(
		<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
			<MemoryRouter>
				<Routes>
					<Route path="/" element={<Recordings />} />
					<Route path="/recordings/:sha256" element={<h1>Recording page</h1>} />
				</Routes>
			</MemoryRouter>
		</QueryClientProvider>,
	)

const job = (state: Job['state'], extra: Partial<Job> = {}): Job => ({
	id: 7,
	kind: 'upload',
	state,
	step: null,
	result: null,
	error: null,
	...extra,
})

const pick = () =>
	fireEvent.change(screen.getByLabelText('Audio file'), {
		target: { files: [new File(['x'], 'talk.wav', { type: 'audio/wav' })] },
	})
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Upload' }))

describe('Recordings table', () => {
	it('lists recordings newest first as links, with the kind in words', async () => {
		recordings = [
			rec('old', { createdAt: '2026-01-01T10:00:00Z', kind: 'A' }),
			rec('new', { kind: 'C', duration: 125 }),
		]
		show()
		const links = await screen.findAllByRole('link')
		expect(links.map((l) => l.getAttribute('href'))).toEqual(['/recordings/new', '/recordings/old'])
		expect(screen.getByText('split conversation')).toBeInTheDocument()
		expect(screen.getByText('single voice')).toBeInTheDocument()
		expect(screen.getAllByText('2:05')).toHaveLength(2)
		expect(screen.getAllByText('Maya, Leo')).toHaveLength(2)
	})

	it('shows whether each recording has a golden record', async () => {
		recordings = [
			rec('a', { createdAt: '2026-03-03T10:00:00Z', golden: { complete: true } }),
			rec('b', { createdAt: '2026-03-02T10:00:00Z', golden: { complete: false } }),
			rec('c', { createdAt: '2026-03-01T10:00:00Z' }),
		]
		show()
		await screen.findAllByRole('link')
		const cells = screen
			.getAllByRole('row')
			.slice(1)
			.map((r) => r.querySelectorAll('td')[6].textContent)
		expect(cells).toEqual(['complete', 'draft', ''])
	})

	it('says what to do when there are none', async () => {
		show()
		expect(await screen.findByText(/No recordings yet/)).toBeInTheDocument()
	})
})

describe('Upload panel', () => {
	it('sends the file and the filled-in fields', async () => {
		show()
		pick()
		fill('Transcript method', 'mixAssign')
		fill('At most speakers', '3')
		fill('People (comma separated)', 'Maya, Leo')
		fill('Speaks first', 'leo')
		submit()
		await waitFor(() => expect(sent).toBeDefined())
		const { url, body } = sent as { url: string; body: File }
		const [path, query] = url.split('?')
		expect(path).toBe('/api/uploads')
		expect(Object.fromEntries(new URLSearchParams(query))).toEqual({
			filename: 'talk.wav',
			method: 'mixAssign',
			identity: 'on',
			maxSpeakers: '3',
			people: 'Maya, Leo',
			first: 'leo',
		})
		expect(body).toBeInstanceOf(File)
		expect(body.name).toBe('talk.wav')
	})

	it('follows the job from queued through a step to the recording', async () => {
		jobs = [job('queued'), job('running', { step: 'transcript' }), job('done', { result: { sha256: 'abc', runId: 2 } })]
		show()
		pick()
		submit()
		expect(await screen.findByText('Waiting for another recording to finish')).toBeInTheDocument()
		expect(screen.getByLabelText('Audio file')).toBeDisabled()
		expect(screen.getByText('Another upload is in progress.')).toBeInTheDocument()
		expect(await screen.findByText('Working: transcribing', {}, { timeout: 3000 })).toBeInTheDocument()
		expect(await screen.findByRole('heading', { name: 'Recording page' }, { timeout: 3000 })).toBeInTheDocument()
	})

	it('shows the error and keeps the form filled in', async () => {
		jobs = [job('error', { error: 'the engine is down' })]
		show()
		pick()
		fill('People (comma separated)', 'Maya')
		submit()
		expect(await screen.findByText('the engine is down')).toBeInTheDocument()
		expect(screen.getByLabelText('People (comma separated)')).toHaveValue('Maya')
		expect(screen.getByLabelText('Audio file')).toBeEnabled()
	})

	it('stops polling and frees the form when the job is unknown', async () => {
		jobReply = () => new Response(JSON.stringify({ error: 'no such job' }), { status: 404 })
		show()
		pick()
		submit()
		expect(await screen.findByText('no such job')).toBeInTheDocument()
		expect(screen.getByLabelText('Audio file')).toBeEnabled()
	})

	it('keeps polling through a network failure', async () => {
		let calls = 0
		jobReply = () => {
			calls++
			if (calls === 1) throw new TypeError('failed to fetch')
			return new Response(JSON.stringify(job('running', { step: 'probe' })))
		}
		show()
		pick()
		submit()
		expect(await screen.findByText('Working: reading the file', {}, { timeout: 4000 })).toBeInTheDocument()
	})

	it('picks up an upload still running when the page loads', async () => {
		queue = [job('running', { step: 'speakers' })]
		jobs = [job('running', { step: 'speakers' })]
		show()
		expect(await screen.findByText('Working: finding speakers')).toBeInTheDocument()
		expect(screen.getByLabelText('Audio file')).toBeDisabled()
	})

	it('shows the server refusal of the upload itself', async () => {
		uploadReply = new Response(JSON.stringify({ error: 'the file is over 1 GB' }), { status: 413 })
		show()
		pick()
		submit()
		expect(await screen.findByText('the file is over 1 GB')).toBeInTheDocument()
	})

	it('allows a first speaker without people but refuses one outside the list', () => {
		show()
		pick()
		fill('Speaks first', 'Maya')
		expect(screen.getByRole('button', { name: 'Upload' })).toBeEnabled()
		fill('People (comma separated)', 'Leo')
		expect(screen.getByText('First speaker must be one of the people')).toBeInTheDocument()
		expect(screen.getByRole('button', { name: 'Upload' })).toBeDisabled()
		expect(sent).toBeUndefined()
	})
})
