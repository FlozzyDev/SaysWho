import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'
import type { Turn } from '../api/recording'
import { useTransport } from '../audio/store'
import Transcript from './Transcript'
import { FOLLOW_PAUSE_MS } from './useFollow'

// jsdom has no layout: each word sits 40 px below the one before, in a box 100 px tall. Setting scrollTop fires a
// scroll event, as a browser does.
const ROW = 40
const turns: Turn[] = [
	{
		speaker: 'speaker_1',
		label: 'Speaker 1',
		start: 0,
		end: 10,
		text: '',
		words: Array.from({ length: 10 }, (_, i) => ({ w: `w${i}`, start: i, end: i + 0.5, p: 1, speaker: 'speaker_1' })),
	},
]

const layout = () => {
	const box = screen.getByTestId('transcript')
	let top = 0
	Object.defineProperties(box, {
		clientHeight: { value: 100 },
		scrollHeight: { value: 10 * ROW },
		scrollTop: {
			get: () => top,
			set: (v: number) => {
				top = v
				box.dispatchEvent(new Event('scroll'))
			},
			configurable: true,
		},
	})
	turns[0].words.forEach((w, i) => {
		Object.defineProperties(screen.getByRole('button', { name: w.w }), {
			offsetTop: { value: i * ROW },
			offsetHeight: { value: 20 },
		})
	})
	return box
}

const playAt = (t: number) => act(() => useTransport.setState({ currentTime: t }))

beforeEach(() => {
	vi.useFakeTimers()
	useTransport.setState({ currentTime: 0 })
})
afterEach(() => vi.useRealTimers())

describe('Transcript follows the playhead', () => {
	it('scrolls the box only when the word leaves the view', () => {
		const scrollIntoView = vi.fn()
		Element.prototype.scrollIntoView = scrollIntoView
		render(<Transcript turns={turns} />)
		const box = layout()
		playAt(1)
		expect(box.scrollTop).toBe(0)
		playAt(5)
		expect(box.scrollTop).toBe(5 * ROW + 20 - 100)
		playAt(2)
		expect(box.scrollTop).toBe(2 * ROW)
		expect(scrollIntoView).not.toHaveBeenCalled()
	})

	it('pauses for a while after the reader scrolls, and not after its own scrolling', () => {
		render(<Transcript turns={turns} />)
		const box = layout()
		playAt(5)
		playAt(8)
		expect(box.scrollTop).toBe(8 * ROW + 20 - 100)

		fireEvent.wheel(box)
		playAt(9)
		expect(box.scrollTop).toBe(8 * ROW + 20 - 100)
		act(() => vi.advanceTimersByTime(FOLLOW_PAUSE_MS - 10))
		playAt(0)
		expect(box.scrollTop).toBe(8 * ROW + 20 - 100)
		act(() => vi.advanceTimersByTime(20))
		playAt(1)
		expect(box.scrollTop).toBe(ROW)

		fireEvent.scroll(box)
		playAt(9)
		expect(box.scrollTop).toBe(ROW)
	})
})
