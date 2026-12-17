import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'
import type { DiffCell } from '../api/score'
import { useTransport } from '../audio/store'
import Differences from './Differences'
import { MARK } from './marks'
import { extra, fakeApi, golden, missed, renderWithApi, run, same, score, wrong } from './testScore'

afterEach(() => vi.unstubAllGlobals())
beforeEach(() => useTransport.setState({ source: null, mix: null, currentTime: 0, duration: 0 }))

// Maya says "the kettle is boiling", the run hears "uh the cattle is"; then Sam's "yes please" is all given to Leo.
const diff: DiffCell[] = [
	extra('uh', 0),
	same('the', 0.2),
	wrong('kettle', 'cattle', 0.5),
	same('is', 1),
	missed('boiling', 1.4),
	{ ...same('yes', 3, 'speaker_2', 'speaker_1'), speakerWrong: true },
	same('please', 3.4, 'speaker_2', 'speaker_2'),
	same('thanks', 5, 'speaker_1', 'speaker_2'),
]

const view = async (cells = diff) => {
	fakeApi(golden(), score({ diff: cells }))
	renderWithApi(<Differences sha256="abc" run={run} />)
	await screen.findByTestId('differences')
	return within(screen.getByTestId('differences')).getAllByRole('listitem')
}
const sideOf = (row: HTMLElement, name: 'golden' | 'run') => within(row).getByRole('region', { name })
const word = (row: HTMLElement, name: 'golden' | 'run', w: string) =>
	within(sideOf(row, name)).getByRole('button', { name: w })
const marked = (el: HTMLElement, mark: string) => mark.split(' ').every((c) => el.classList.contains(c))

describe('Differences', () => {
	it('lays the golden and the run side by side, one row per golden speaker turn, headed by their labels', async () => {
		const rows = await view()
		expect(rows).toHaveLength(3)
		expect(rows.map((r) => sideOf(r, 'golden').firstChild?.textContent)).toEqual(['Maya', 'Sam', 'Maya'])
		expect(rows.map((r) => sideOf(r, 'run').firstChild?.textContent)).toEqual([
			'Unknown 7, Leo',
			'Leo, Unknown 7',
			'Unknown 7',
		])
		const words = (row: HTMLElement, name: 'golden' | 'run') =>
			within(sideOf(row, name))
				.getAllByRole('button')
				.map((b) => b.textContent)
		expect(words(rows[0], 'golden')).toEqual(['the', 'kettle', 'is', 'boiling'])
		expect(words(rows[0], 'run')).toEqual(['uh', 'the', 'cattle', 'is'])
	})

	it('marks each kind of cell on the right side', async () => {
		const [first, second] = await view()
		expect(marked(word(first, 'golden', 'kettle'), MARK.wrong)).toBe(true)
		expect(marked(word(first, 'run', 'cattle'), MARK.wrong)).toBe(true)
		expect(marked(word(first, 'golden', 'boiling'), MARK.missed)).toBe(true)
		expect(within(sideOf(first, 'run')).queryByRole('button', { name: 'boiling' })).toBeNull()
		expect(sideOf(first, 'run').querySelectorAll('[data-gap]')).toHaveLength(1)
		expect(marked(word(first, 'run', 'uh'), MARK.extra)).toBe(true)
		expect(within(sideOf(first, 'golden')).queryByRole('button', { name: 'uh' })).toBeNull()
		expect(word(first, 'golden', 'the').className).not.toMatch(/diff-/)
		expect(marked(word(second, 'golden', 'yes'), MARK.speaker)).toBe(true)
		expect(marked(word(second, 'run', 'yes'), MARK.speaker)).toBe(true)
		expect(word(second, 'run', 'yes')).toHaveAttribute('title', 'right word, wrong speaker')
		expect(word(second, 'golden', 'please').className).not.toMatch(/diff-/)
	})

	it('has a legend with every mark on a sample word beside a plain label', async () => {
		await view()
		const items = within(screen.getByRole('list', { name: 'Legend' })).getAllByRole('listitem')
		expect(items.map((l) => l.lastElementChild?.textContent)).toEqual([
			'wrong word',
			'missed (not in the run)',
			'extra (not in the golden)',
			'right word, wrong speaker',
		])
		const missed = items[1]
		expect(missed.firstElementChild).toHaveTextContent('word')
		for (const cls of MARK.missed.split(' ')) expect(missed.firstElementChild).toHaveClass(cls)
		for (const l of items) expect(l.lastElementChild?.className).toBe('')
	})

	it('hides the rows without differences when the switch is on', async () => {
		await view()
		fireEvent.click(screen.getByRole('checkbox', { name: 'Only rows with differences' }))
		const rows = within(screen.getByTestId('differences')).getAllByRole('listitem')
		expect(rows.map((r) => sideOf(r, 'golden').firstChild?.textContent)).toEqual(['Maya', 'Sam'])
		expect(screen.queryByRole('button', { name: 'thanks' })).toBeNull()
		fireEvent.click(screen.getByRole('checkbox', { name: 'Only rows with differences' }))
		expect(within(screen.getByTestId('differences')).getAllByRole('listitem')).toHaveLength(3)
	})

	it('plays from the time of the word clicked, on either side', async () => {
		const [first] = await view()
		const playAt = vi.fn()
		useTransport.setState({ playAt })
		fireEvent.click(word(first, 'run', 'uh'))
		fireEvent.click(word(first, 'golden', 'boiling'))
		expect(playAt.mock.calls).toEqual([[0], [1.4]])
	})

	it('says there is nothing to compare when there is no golden record', async () => {
		fakeApi(null, score())
		renderWithApi(<Differences sha256="abc" run={run} />)
		expect(await screen.findByText('Nothing to compare yet.')).toBeInTheDocument()
		expect(screen.queryByTestId('differences')).toBeNull()
	})

	it('shows nothing when the engine could not score the run, since the panel says so', async () => {
		const urls = fakeApi(golden(), { status: 502, body: { error: 'the engine could not score this run' } })
		const { container } = renderWithApi(<Differences sha256="abc" run={run} />)
		await waitFor(() => expect(urls).toContain('/api/runs/9/score'))
		await waitFor(() => expect(container).toBeEmptyDOMElement())
		expect(screen.queryByText(/could not score/)).toBeNull()
	})
})
