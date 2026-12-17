import { render } from '@testing-library/react'
import { afterEach } from 'vitest'
import TrackPlayer from './TrackPlayer'

const loads = vi.hoisted(() => [] as unknown[][])

vi.mock('wavesurfer.js', () => ({
	default: {
		create: () => ({
			on: vi.fn(),
			load: vi.fn(async (...args: unknown[]) => {
				loads.push(args)
			}),
			destroy: vi.fn(),
		}),
	},
}))

afterEach(() => {
	vi.unstubAllGlobals()
	loads.length = 0
})

const serve = (res: Response) => {
	const fetch = vi.fn(async () => res)
	vi.stubGlobal('fetch', fetch)
	return fetch
}

describe('waveform peaks', () => {
	it('draws from the served peaks and plays the audio by its own address', async () => {
		const fetch = serve(Response.json({ duration: 3600, peaks: [[0.5], [-0.5]] }))
		render(<TrackPlayer src="/t" peaks="/t/peaks" speaker="speaker_1" label="Speaker 1" />)
		await vi.waitFor(() => expect(loads).toEqual([['/t', [[0.5], [-0.5]], 3600]]))
		expect(fetch).toHaveBeenCalledWith('/t/peaks')
	})

	it('lets wavesurfer decode the file when the peaks cannot be had', async () => {
		serve(Response.json({ error: 'not a WAV file' }, { status: 422 }))
		render(<TrackPlayer src="/t" peaks="/t/peaks" speaker="speaker_1" label="Speaker 1" />)
		await vi.waitFor(() => expect(loads).toEqual([['/t', undefined, undefined]]))
	})

	it('loads nothing into a player that is already gone', async () => {
		serve(Response.json({ duration: 1, peaks: [[0], [0]] }))
		const { unmount } = render(<TrackPlayer src="/t" peaks="/t/peaks" speaker="speaker_1" label="Speaker 1" />)
		unmount()
		await new Promise((r) => setTimeout(r, 20))
		expect(loads).toEqual([])
	})
})
