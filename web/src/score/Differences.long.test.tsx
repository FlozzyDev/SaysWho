import { fireEvent, render, screen, within } from '@testing-library/react'
import { DiffTable } from './Differences'
import { same, wrong } from './testScore'

// 2000 rows of three words, the golden speakers taking turns; every tenth row has a wrong word.
const diff = Array.from({ length: 2000 }, (_, i) => {
	const g = i % 2 ? 'speaker_2' : 'speaker_1'
	return [0, 1, 2].map((j) =>
		i % 10 === 0 && j === 1 ? wrong(`r${i}`, `x${i}`, i * 2, g) : same(`r${i}w${j}`, i * 2 + j * 0.4, g),
	)
}).flat()

const rows = () => within(screen.getByTestId('differences')).getAllByRole('listitem')

describe('Differences of an hour', () => {
	it('draws a bounded number of rows, those the reader scrolls to, and the filtered ones', () => {
		render(<DiffTable diff={diff} goldenLabel={(s) => s} runLabel={(s) => s} />)
		expect(rows().length).toBeGreaterThan(5)
		expect(rows().length).toBeLessThan(60)

		const box = screen.getByTestId('differences')
		Object.defineProperty(box, 'scrollTop', { value: 1200 * 60, writable: true, configurable: true })
		fireEvent.scroll(box)
		expect(screen.queryAllByRole('button', { name: 'r0w0' })).toEqual([])
		expect(screen.getAllByRole('button', { name: 'r1200w2' })).toHaveLength(2)

		box.scrollTop = 0
		fireEvent.scroll(box)
		fireEvent.click(screen.getByRole('checkbox', { name: 'Only rows with differences' }))
		expect(rows()[1]).toHaveTextContent('r10')
		expect(rows().length).toBeLessThan(60)
	})
})
