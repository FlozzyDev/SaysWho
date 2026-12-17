import { fireEvent, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import MixPlayer from './MixPlayer'
import { useTransport } from './store'
import TrackPlayer from './TrackPlayer'

const made = vi.hoisted(() => [] as { destroy: ReturnType<typeof vi.fn> }[])

vi.mock('wavesurfer.js', () => ({
	default: {
		create: () => {
			const ws = {
				on: vi.fn(),
				un: vi.fn(),
				load: vi.fn(async () => {}),
				destroy: vi.fn(),
				registerPlugin: vi.fn(() => ({ addRegion: vi.fn(), destroy: vi.fn() })),
				getDuration: () => 0,
				getCurrentTime: () => 0,
				setPlaybackRate: vi.fn(),
				pause: vi.fn(),
				playPause: vi.fn(),
			}
			made.push(ws)
			return ws
		},
	},
}))
vi.mock('wavesurfer.js/plugins/regions', () => ({ default: { create: () => ({}) } }))

beforeEach(() => {
	made.length = 0
	useTransport.setState({ source: null })
})

describe('MixPlayer', () => {
	it('renders its controls and destroys every instance on unmount', () => {
		const { unmount } = render(
			<StrictMode>
				<MixPlayer src="/a.wav" timeline={[{ speaker: 'speaker_1', start: 0, end: 1 }]} duration={75} />
			</StrictMode>,
		)
		expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument()
		expect(screen.getByText('0:00 / 1:15')).toBeInTheDocument()
		expect(screen.getByText('1×')).toBeInTheDocument()
		unmount()
		expect(made.length).toBeGreaterThan(0)
		for (const ws of made) expect(ws.destroy).toHaveBeenCalled()
	})
})

describe('TrackPlayer', () => {
	it('renders the label and play button and destroys on unmount', () => {
		const { unmount } = render(
			<StrictMode>
				<TrackPlayer src="/t.wav" speaker="speaker_2" label="Speaker 2" />
			</StrictMode>,
		)
		expect(screen.getByText('Speaker 2')).toBeInTheDocument()
		expect(screen.getByRole('button', { name: 'Play Speaker 2' })).toBeInTheDocument()
		expect(made.length).toBeGreaterThan(0)
		unmount()
		for (const ws of made) expect(ws.destroy).toHaveBeenCalled()
	})

	it('does not take focus on mouse down', () => {
		render(<TrackPlayer src="/t.wav" speaker="speaker_2" label="Speaker 2" />)
		const b = screen.getByRole('button', { name: 'Play Speaker 2' })
		expect(fireEvent.mouseDown(b)).toBe(false)
	})

	it('claims the transport when played', () => {
		render(<TrackPlayer src="/t.wav" speaker="speaker_2" label="Speaker 2" />)
		screen.getByRole('button', { name: 'Play Speaker 2' }).click()
		expect(useTransport.getState().source).toBe(made[made.length - 1])
	})
})
