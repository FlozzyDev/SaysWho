import { fireEvent, screen } from '@testing-library/react'
import { afterEach, vi } from 'vitest'
import { REPLACED } from './GoldenWord'
import { type Edit, fakeApi, goldenVersion, gw, kettle, showGolden } from './testApi'

vi.mock('wavesurfer.js', () => import('../test/wavesurfer'))
vi.mock('wavesurfer.js/plugins/regions', () => import('../test/regions'))

afterEach(() => vi.unstubAllGlobals())

const word = (w: string) => screen.getByRole('button', { name: w })
const press = (key: string, code = key) => fireEvent.keyDown(document.body, { key, code })
const textBox = () => screen.getByRole('textbox', { name: 'Words' })
const ok = (v: unknown) => () => ({ status: 200, body: v })

async function open() {
	const api = fakeApi(kettle())
	showGolden()
	await screen.findByRole('button', { name: 'kettle' })
	return api
}

const typeAndSave = (text: string) => {
	fireEvent.change(textBox(), { target: { value: text } })
	fireEvent.keyDown(textBox(), { key: 'Enter' })
}

describe('Golden text box', () => {
	it('closes without an edit when the text is unchanged but for spacing', async () => {
		const api = await open()
		fireEvent.click(word('the'))
		fireEvent.click(word('kettle'), { shiftKey: true })
		press('Enter')
		typeAndSave('  the   kettle ')
		expect(screen.queryByRole('textbox', { name: 'Words' })).toBeNull()
		expect(api.edits).toEqual([])
	})

	it('stays open with the typed text when the focus leaves it', async () => {
		await open()
		fireEvent.click(word('is'))
		press('Enter')
		fireEvent.change(textBox(), { target: { value: 'was' } })
		fireEvent.blur(textBox())
		expect(textBox()).toHaveValue('was')
		expect(screen.getByText('Enter saves, Esc cancels')).toBeInTheDocument()
	})

	it('adds words after the selection with A', async () => {
		const api = await open()
		api.onEdit = ok(goldenVersion(2, [gw('fresh', 0)]))
		fireEvent.click(word('is'))
		press('a', 'KeyA')
		expect(textBox()).toHaveValue('')
		typeAndSave('hot')
		await screen.findByRole('button', { name: 'fresh' })
		expect(api.edits).toEqual([{ base: 1, op: 'retext', from: 3, to: 3, text: 'hot' }])
	})

	it('adds words before the first word from the + at the start', async () => {
		const api = await open()
		api.onEdit = ok(goldenVersion(2, [gw('fresh', 0)]))
		fireEvent.click(screen.getByRole('button', { name: 'Add words at the start' }))
		typeAndSave('so')
		await screen.findByRole('button', { name: 'fresh' })
		expect(api.edits).toEqual([{ base: 1, op: 'retext', from: 0, to: 0, text: 'so' }])
	})

	it('draws the box in the first turn of a selection across two, striking the later words', async () => {
		const api = await open()
		api.onEdit = ok(goldenVersion(2, [gw('fresh', 0)]))
		fireEvent.click(word('is'))
		fireEvent.click(word('boiling'), { shiftKey: true })
		press('Enter')
		expect(textBox()).toHaveValue('is boiling')
		expect(textBox().closest('section')).toHaveTextContent('Maya')
		expect(screen.queryByRole('button', { name: 'is' })).toBeNull()
		for (const cls of REPLACED.split(' ')) expect(word('boiling')).toHaveClass(cls)
		expect(word('now')).not.toHaveClass('line-through')
		typeAndSave('was boiled')
		await screen.findByRole('button', { name: 'fresh' })
		expect(api.edits).toEqual([{ base: 1, op: 'retext', from: 2, to: 4, text: 'was boiled' }])
	})

	it('keeps the box and the typed text on a 409, and says the latest was loaded', async () => {
		const api = await open()
		api.onEdit = () => ({ status: 409, body: { error: 'changed', latest: kettle(5) } })
		fireEvent.click(word('is'))
		press('Enter')
		typeAndSave('was')
		expect(await screen.findByRole('alert')).toHaveTextContent('the latest version was loaded')
		expect(textBox()).toHaveValue('was')
		expect(api.edits).toEqual<Edit[]>([{ base: 1, op: 'retext', from: 2, to: 3, text: 'was' }])
	})

	it('leaves Ctrl+Z inside the box to the browser', async () => {
		const api = fakeApi(kettle(2))
		api.history = [1, 2]
		showGolden()
		fireEvent.click(await screen.findByRole('button', { name: 'is' }))
		press('Enter')
		await screen.findByText('Version 2 of 2', { exact: false })
		fireEvent.keyDown(textBox(), { key: 'z', code: 'KeyZ', ctrlKey: true })
		expect(api.edits).toEqual([])
	})
})
