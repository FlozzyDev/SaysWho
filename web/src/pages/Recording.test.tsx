import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, vi } from 'vitest'
import type { RecordingDetail, Run, Word } from '../api/recording'
import { useTransport } from '../audio/store'
import Recording from './Recording'

vi.mock('wavesurfer.js', () => ({
	default: {
		create: () => ({
			on: vi.fn(),
			un: vi.fn(),
			load: vi.fn(async () => {}),
			destroy: vi.fn(),
			registerPlugin: vi.fn(() => ({ addRegion: vi.fn(), destroy: vi.fn() })),
			getDuration: () => 8,
			getCurrentTime: () => 0,
			setPlaybackRate: vi.fn(),
			pause: vi.fn(),
			play: vi.fn(async () => {}),
			setTime: vi.fn(),
		}),
	},
}))
vi.mock('wavesurfer.js/plugins/regions', () => ({ default: { create: () => ({}) } }))

const word = (w: string, start: number, speaker: string, extra: Partial<Word> = {}): Word => ({
	w,
	start,
	end: start + 0.3,
	p: 0.9,
	speaker,
	...extra,
})

const turn = (speaker: string, label: string, words: Word[]) => ({
	speaker,
	label,
	start: words[0].start,
	end: words.at(-1)?.end ?? 0,
	text: words.map((w) => w.w).join(' '),
	words,
})

const twoSpeakers = (id: number): Run => ({
	id,
	method: 'fusion',
	createdAt: '2026-05-01T09:00:00Z',
	sha256: 'abc',
	kind: 'B',
	duration: 8,
	speakers: [],
	timeline: [{ speaker: 'speaker_1', start: 0, end: 2 }],
	overlaps: [],
	dropped: [{ seconds: 1.4 }],
	turns: [
		turn('speaker_1', 'Maya', [word('the', 0, 'speaker_1'), word('kettle', 0.5, 'speaker_1')]),
		turn('speaker_2', 'Unknown 7', [word('is', 2, 'speaker_2', { overlap: true }), word('boiling', 2.6, 'speaker_2')]),
		turn('unassigned', 'Unassigned', [word('mm', 4, 'unassigned')]),
	],
	people: [
		{
			speaker: 'speaker_1',
			entityId: 2,
			label: 'Maya',
			status: 'known',
			sim: 0.81,
			margin: 0.32,
			rule: 'voice',
			trail: [
				{ signal: 'voice', weight: 40, fired: true, entityId: 2, evidence: 'known: sim 0.81', label: 'Maya' },
				{ signal: 'name_confirm', weight: 75, fired: true, entityId: 5, evidence: 'thanks Sam', label: null },
			],
			saved: true,
			seconds: 11.2,
			candidate: null,
			note: null,
		},
		{
			speaker: 'speaker_2',
			entityId: 7,
			label: 'Unknown 7',
			status: 'unsure',
			sim: 0.55,
			margin: 0.04,
			rule: null,
			trail: [],
			saved: false,
			seconds: 4,
			candidate: 2,
			candidateLabel: 'Maya',
			note: null,
		},
	],
	suggestions: [{ speaker: 'speaker_2', entityId: 7, name: 'Leo', source: 'self_intro', evidence: "I'm Leo" }],
	timings: { probe: 120, speakers: 2310, transcript: 3449, identity: 85 },
	tracks: ['speaker_1', 'speaker_2'],
	unassigned: 1,
})

const report = {
	container: 'wav',
	codec: 'pcm_s16le',
	channels: 1,
	sample_rate: 16000,
	duration: 8,
	reason: 'The file has one channel.',
	narrowband: true,
}

let detail: (runId: number | undefined) => RecordingDetail | null
const urls: string[] = []

beforeEach(() => {
	urls.length = 0
	useTransport.setState({ source: null, mix: null, currentTime: 0, duration: 0 })
	detail = (runId) => ({
		recording: {
			sha256: 'abc',
			name: 'kitchen.wav',
			createdAt: '2026-05-01T09:00:00Z',
			duration: 8,
			kind: 'B',
			report,
		},
		runs: [
			{ id: 9, method: 'fusion', createdAt: '2026-05-02T09:00:00Z', speakers: 2 },
			{ id: 4, method: 'mixAssign', createdAt: '2026-05-01T09:00:00Z', speakers: 2 },
		],
		run: { ...twoSpeakers(runId ?? 9), method: runId === 4 ? 'mixAssign' : 'fusion' },
	})
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string) => {
			urls.push(url)
			if (/\/golden$|\/score$/.test(url))
				return new Response(JSON.stringify({ error: 'no golden record' }), { status: 404 })
			if (/\/analyses$|\/api\/jobs$/.test(url)) return new Response('[]')
			const runId = new URL(url, 'http://x').searchParams.get('run')
			if (runId === '77') return new Response(JSON.stringify({ error: 'no such run' }), { status: 404 })
			const body = detail(runId === null ? undefined : Number(runId))
			return body
				? new Response(JSON.stringify(body))
				: new Response(JSON.stringify({ error: 'no such recording' }), { status: 404 })
		}),
	)
})
afterEach(() => vi.unstubAllGlobals())

const show = (path = '/recordings/abc') =>
	render(
		<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
			<MemoryRouter initialEntries={[path]}>
				<Routes>
					<Route path="/recordings/:sha256" element={<Recording />} />
				</Routes>
			</MemoryRouter>
		</QueryClientProvider>,
	)

const wordButton = (w: string) => screen.getByRole('button', { name: w })

describe('Recording', () => {
	it('shows the report, the tracks, the turns with labels and the people', async () => {
		show()
		expect(await screen.findByRole('heading', { level: 1, name: 'kitchen.wav' })).toBeInTheDocument()
		expect(screen.getByText('mixed conversation')).toBeInTheDocument()
		expect(screen.getByText(/Phone-quality/)).toBeInTheDocument()
		expect(screen.getByText('speakers 2.3 s')).toBeInTheDocument()
		expect(screen.getByText('transcript 3.4 s')).toBeInTheDocument()
		expect(screen.getByText('identity 0.1 s')).toBeInTheDocument()
		const tracks = screen.getByRole('list', { name: 'Speaker tracks' })
		expect(within(tracks).getByRole('button', { name: 'Play Maya' })).toBeInTheDocument()
		expect(within(tracks).getByRole('button', { name: 'Play Unknown 7' })).toBeInTheDocument()
		expect(wordButton('kettle').closest('section')).toHaveTextContent(/^Maya0:00/)
		expect(wordButton('boiling').closest('section')).toHaveTextContent(/^Unknown 70:02/)
		expect(screen.getByText('Decided by voice match')).toBeInTheDocument()
		expect(screen.getByText('similarity 0.81, margin 0.32')).toBeInTheDocument()
		expect(screen.getByText('not sure')).toBeInTheDocument()
		expect(screen.getByText('Closest voice: Maya, but too close to call')).toBeInTheDocument()
		expect(screen.queryByText(/No match in the bank/)).toBeNull()
		expect(screen.getByText(/voice match: voted 40 for Maya/)).toBeInTheDocument()
		expect(screen.getByText(/voted 75 for someone no longer in the bank/)).toBeInTheDocument()
		expect(screen.getByText(/Heard the name/)).toHaveTextContent('Heard the name Leo: "I\'m Leo"')
		expect(screen.getByText('Voices the engine left out: 1.4 s')).toBeInTheDocument()
		expect(screen.getByText('1 word is not assigned to a speaker.')).toBeInTheDocument()
	})

	it('seeks to a word when it is clicked', async () => {
		show()
		await screen.findByText('kettle')
		const seek = vi.fn()
		useTransport.setState({ seek })
		fireEvent.click(wordButton('boiling'))
		expect(seek).toHaveBeenCalledWith(2.6)
	})

	it('highlights the word under the playhead', async () => {
		show()
		await screen.findByText('kettle')
		act(() => useTransport.setState({ currentTime: 2.3 }))
		expect(wordButton('is')).toHaveAttribute('aria-current', 'true')
		expect(screen.getAllByRole('button').filter((b) => b.getAttribute('aria-current'))).toHaveLength(1)
		act(() => useTransport.setState({ currentTime: 0.7 }))
		expect(wordButton('kettle')).toHaveAttribute('aria-current', 'true')
		expect(wordButton('is')).not.toHaveAttribute('aria-current')
	})

	it('styles overlap and unassigned words', async () => {
		show()
		await screen.findByText('kettle')
		expect(wordButton('is')).toHaveClass('decoration-dotted')
		expect(wordButton('boiling')).not.toHaveClass('decoration-dotted')
		expect(wordButton('mm').parentElement).toHaveClass('italic')
		expect(wordButton('kettle').parentElement).not.toHaveClass('italic')
		expect(screen.getByText('spoken over someone')).toHaveClass('decoration-dotted')
	})

	it('shows no track list for a single voice, and Speaker N with identity off', async () => {
		detail = () => ({
			recording: { sha256: 'abc', name: 'memo.wav', createdAt: '2026-05-01T09:00:00Z', duration: 3, kind: 'A', report },
			runs: [{ id: 1, method: 'fusion', createdAt: '2026-05-01T09:00:00Z', speakers: 1 }],
			run: {
				...twoSpeakers(1),
				kind: 'A',
				tracks: ['speaker_1'],
				people: [],
				suggestions: [],
				turns: [turn('speaker_1', 'Speaker 1', [word('hello', 0, 'speaker_1')])],
			},
		})
		show()
		await screen.findByText('hello')
		expect(screen.queryByRole('list', { name: 'Speaker tracks' })).toBeNull()
		expect(screen.queryByRole('combobox', { name: 'Run' })).toBeNull()
		expect(screen.getByText('single voice')).toBeInTheDocument()
		expect(wordButton('hello').closest('section')).toHaveTextContent(/^Speaker 1/)
		expect(screen.getByText('Speakers were not identified in this run.')).toBeInTheDocument()
	})

	it('asks for the picked run', async () => {
		show()
		const picker = await screen.findByRole('combobox', { name: 'Run' })
		expect(picker).toHaveValue('9')
		fireEvent.change(picker, { target: { value: '4' } })
		await waitFor(() => expect(urls).toContain('/api/recordings/abc?run=4'))
		await waitFor(() => expect(screen.getByRole('combobox', { name: 'Run' })).toHaveValue('4'))
		expect(urls[0]).toBe('/api/recordings/abc')
	})

	it('falls back to the start of the hash when the recording has no name', async () => {
		const named = detail
		detail = (runId) => {
			const d = named(runId)
			return d && { ...d, recording: { ...d.recording, sha256: 'abcdef0123456789', name: null } }
		}
		show()
		expect(await screen.findByRole('heading', { level: 1, name: 'abcdef01' })).toBeInTheDocument()
	})

	it('says when the run is not this recording, with a way to the latest run', async () => {
		show('/recordings/abc?run=77')
		expect(await screen.findByText(/This recording has no run 77/)).toBeInTheDocument()
		fireEvent.click(screen.getByRole('link', { name: 'Show the latest run' }))
		expect(await screen.findByRole('heading', { level: 1, name: 'kitchen.wav' })).toBeInTheDocument()
	})

	it('keeps the run and the view in the URL together', async () => {
		show('/recordings/abc?run=4&view=diff')
		const diffTab = await screen.findByRole('tab', { name: 'Differences' })
		expect(diffTab).toHaveAttribute('aria-selected', 'true')
		expect(await screen.findAllByText(/needs a golden record/)).toHaveLength(1)
		expect(screen.getByText('Nothing to compare yet.')).toBeInTheDocument()
		expect(screen.queryByText('kettle')).toBeNull()
		fireEvent.change(screen.getByRole('combobox', { name: 'Run' }), { target: { value: '9' } })
		await waitFor(() => expect(screen.getByRole('combobox', { name: 'Run' })).toHaveValue('9'))
		expect(screen.getByRole('tab', { name: 'Differences' })).toHaveAttribute('aria-selected', 'true')
		fireEvent.click(screen.getByRole('tab', { name: 'Transcript' }))
		expect(await screen.findByText('kettle')).toBeInTheDocument()
		expect(screen.getByRole('combobox', { name: 'Run' })).toHaveValue('9')
	})

	it('keeps the players mounted while another run loads', async () => {
		show()
		const picker = await screen.findByRole('combobox', { name: 'Run' })
		const mix = screen.getByRole('button', { name: 'Play' })
		fireEvent.change(picker, { target: { value: '4' } })
		await waitFor(() => expect(screen.getByRole('combobox', { name: 'Run' })).toHaveValue('4'))
		expect(screen.getByRole('button', { name: 'Play' })).toBe(mix)
	})

	it('says when the recording does not exist', async () => {
		detail = () => null
		show()
		expect(await screen.findByText('no such recording')).toBeInTheDocument()
		expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Recording')
	})
})
