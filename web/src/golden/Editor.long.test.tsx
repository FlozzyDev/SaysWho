import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, vi } from 'vitest'
import { useTransport } from '../audio/store'
import { fakeApi, goldenVersion, gw, showGolden } from './testApi'

vi.mock('wavesurfer.js', () => import('../test/wavesurfer'))
vi.mock('wavesurfer.js/plugins/regions', () => import('../test/regions'))

afterEach(() => vi.unstubAllGlobals())

// 2000 turns of three words, one every 2 s, the two speakers taking turns. Word `tIwJ` is at index 3I + J.
const words = Array.from({ length: 2000 }, (_, i) =>
	[0, 1, 2].map((j) => gw(`t${i}w${j}`, i * 2 + j * 0.4, i % 2 ? 'speaker_2' : 'speaker_1')),
).flat()

const word = (w: string) => screen.getByRole('button', { name: w })
const drawn = () => document.querySelectorAll('section').length

// jsdom has no layout: the box takes the scroll position it is given and reports it, as a browser does.
function scrollTo(top: number) {
	const box = screen.getByTestId('transcript')
	Object.defineProperty(box, 'scrollTop', { value: top, writable: true, configurable: true })
	fireEvent.scroll(box)
}

async function open() {
	useTransport.setState({ currentTime: 0, source: null, mix: null })
	const api = fakeApi(goldenVersion(1, words))
	showGolden()
	await screen.findByRole('button', { name: 't0w0' })
	return api
}

describe('Golden editor on an hour of words', () => {
	it('draws a bounded number of turns and follows playback into one not drawn', async () => {
		await open()
		expect(drawn()).toBeLessThan(60)
		act(() => useTransport.setState({ currentTime: 1900 * 2 + 0.5 }))
		expect(word('t1900w1')).toHaveAttribute('aria-current', 'true')
		expect(screen.queryByRole('button', { name: 't0w0' })).toBeNull()
	})

	it('extends a selection into a turn scrolled to, and a key acts on all of it', async () => {
		const api = await open()
		fireEvent.click(word('t0w1'))
		scrollTo(1500 * 60)
		expect(screen.queryByRole('button', { name: 't0w1' })).toBeNull()
		fireEvent.click(word('t1500w2'), { shiftKey: true })
		expect(word('t1500w2')).toHaveAttribute('aria-pressed', 'true')
		fireEvent.keyDown(document.body, { key: '2', code: 'Digit2' })
		await vi.waitFor(() =>
			expect(api.edits).toEqual([{ base: 1, op: 'respeak', from: 1, to: 4503, speaker: 'speaker_2' }]),
		)
	})

	it('brings back the turn of a selection scrolled away from when its text box opens', async () => {
		await open()
		fireEvent.click(word('t0w1'))
		scrollTo(1500 * 60)
		fireEvent.keyDown(document.body, { key: 'Enter', code: 'Enter' })
		expect(await screen.findByRole('textbox', { name: 'Words' })).toHaveValue('t0w1')
	})
})
