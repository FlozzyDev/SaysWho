import { act, fireEvent, render, screen } from '@testing-library/react'
import type { Turn } from '../api/recording'
import { useTransport } from '../audio/store'
import Transcript from './Transcript'

// 2000 turns of five words, one every 1.6 s, so minute 50 falls on the first word of turn 1875.
const TURNS = 2000
const turns: Turn[] = Array.from({ length: TURNS }, (_, i) => {
	const speaker = i % 2 ? 'speaker_2' : 'speaker_1'
	const start = i * 1.6
	const words = Array.from({ length: 5 }, (_, j) => ({
		w: `t${i}w${j}`,
		start: start + j * 0.3,
		end: start + j * 0.3 + 0.2,
		p: 1,
		speaker,
	}))
	return { speaker, label: speaker, start, end: start + 1.4, text: '', words }
})

const drawn = () => document.querySelectorAll('section').length

beforeEach(() => useTransport.setState({ currentTime: 0 }))

describe('Transcript of an hour', () => {
	it('draws a bounded number of turns, and playback at minute 50 brings its turn in with the word lit', () => {
		render(<Transcript turns={turns} />)
		expect(drawn()).toBeGreaterThan(5)
		expect(drawn()).toBeLessThan(60)
		expect(screen.getByRole('button', { name: 't0w0' })).toBeInTheDocument()

		act(() => useTransport.setState({ currentTime: 50 * 60 }))
		expect(screen.getByRole('button', { name: 't1875w0' })).toHaveAttribute('aria-current', 'true')
		expect(screen.queryByRole('button', { name: 't0w0' })).toBeNull()
		expect(drawn()).toBeLessThan(60)

		act(() => useTransport.setState({ currentTime: 50 * 60 + 0.7 }))
		expect(screen.getByRole('button', { name: 't1875w2' })).toHaveAttribute('aria-current', 'true')
		expect(screen.getByRole('button', { name: 't1875w0' })).not.toHaveAttribute('aria-current')
	})

	it('draws the turns the reader scrolls to, and a click there plays from the word', () => {
		const playAt = vi.fn()
		useTransport.setState({ playAt })
		render(<Transcript turns={turns} />)
		const box = screen.getByTestId('transcript')
		Object.defineProperty(box, 'scrollTop', { value: 1000 * 60, configurable: true })
		fireEvent.scroll(box)
		expect(screen.queryByRole('button', { name: 't0w0' })).toBeNull()
		fireEvent.click(screen.getByRole('button', { name: 't1000w3' }))
		expect(playAt).toHaveBeenCalledWith(1000 * 1.6 + 0.9)
		expect(drawn()).toBeLessThan(60)
	})
})
