import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, vi } from 'vitest'
import { type Edit, fakeApi, goldenVersion, gw, kettle, showGolden } from '../golden/testApi'

vi.mock('wavesurfer.js', () => import('../test/wavesurfer'))
vi.mock('wavesurfer.js/plugins/regions', () => import('../test/regions'))

afterEach(() => vi.unstubAllGlobals())

const word = (w: string) => screen.getByRole('button', { name: w })
const press = (key: string, code = key) => fireEvent.keyDown(document.body, { key, code })
const ok = (v: unknown) => () => ({ status: 200, body: v })

async function open(api = fakeApi(kettle())) {
	showGolden()
	await screen.findByRole('button', { name: 'kettle' })
	return api
}

describe('Golden page', () => {
	it('creates the draft from the latest run when there is none', async () => {
		const api = fakeApi(null)
		showGolden()
		fireEvent.click(await screen.findByRole('button', { name: 'Create golden record' }))
		expect(await screen.findByRole('button', { name: 'boiling' })).toBeInTheDocument()
		expect(api.created).toEqual([{ runId: 9 }])
		expect(await screen.findByText('Version 1 of 1, saved at', { exact: false })).toHaveTextContent('from run 9')
	})

	it('shows a record that came with the test data without any way to change it', async () => {
		const api = fakeApi({ ...kettle(), origin: 'imported' })
		showGolden()
		expect(await screen.findByText('the kettle is')).toBeInTheDocument()
		expect(screen.getByText('boiling now').closest('li')).toHaveTextContent('Speaker 2')
		expect(screen.getByText(/cannot be changed/)).toBeInTheDocument()
		expect(screen.queryByRole('button', { name: 'kettle' })).toBeNull()
		expect(screen.queryByRole('textbox')).toBeNull()
		expect(screen.queryByRole('switch')).toBeNull()
		press('Delete')
		expect(api.edits).toEqual([])
		const pick = await screen.findByRole('combobox', { name: 'Person for Speaker 2' })
		await within(pick).findByRole('option', { name: 'Sam' })
		fireEvent.change(pick, { target: { value: '5' } })
		await waitFor(() =>
			expect(api.edits).toEqual([{ base: 1, op: 'setIdentity', speaker: 'speaker_2', entityId: 5, name: null }]),
		)
	})

	it('builds speaker blocks from the flat words', async () => {
		await open()
		expect(word('is').closest('section')).toHaveTextContent('Maya')
		expect(word('boiling').closest('section')).toHaveTextContent('Speaker 2')
		expect(word('boiling').closest('section')).not.toBe(word('is').closest('section'))
	})

	it('selects a range with click and shift-click', async () => {
		await open()
		fireEvent.click(word('kettle'))
		fireEvent.click(word('boiling'), { shiftKey: true })
		const pressed = screen.getAllByRole('button', { pressed: true }).map((b) => b.textContent)
		expect(pressed).toEqual(['kettle', 'is', 'boiling'])
		expect(screen.getByText('3 words selected')).toBeInTheDocument()
	})

	it('fixes text from the box with the selection as the range, and shows the returned version', async () => {
		const api = await open()
		api.onEdit = ok(goldenVersion(2, [gw('the', 0), gw('kettles', 0.4), gw('are', 0.8)]))
		fireEvent.click(word('kettle'))
		fireEvent.click(word('is'), { shiftKey: true })
		press('Enter')
		const box = screen.getByRole('textbox', { name: 'Words' })
		expect(box).toHaveValue('kettle is')
		fireEvent.change(box, { target: { value: 'kettles are' } })
		fireEvent.keyDown(box, { key: 'Enter' })
		expect(await screen.findByRole('button', { name: 'kettles' })).toBeInTheDocument()
		expect(api.edits).toEqual([{ base: 1, op: 'retext', from: 1, to: 3, text: 'kettles are' }])
		expect(screen.queryByRole('textbox', { name: 'Words' })).toBeNull()
	})

	it('inserts words at the end of a turn from the + button', async () => {
		const api = await open()
		api.onEdit = ok(goldenVersion(2, [...kettle().doc.words.slice(0, 3), gw('hot', 1.1)]))
		fireEvent.click(screen.getAllByRole('button', { name: 'Add words here' })[0])
		const box = screen.getByRole('textbox', { name: 'Words' })
		expect(box).toHaveValue('')
		fireEvent.change(box, { target: { value: 'hot' } })
		fireEvent.keyDown(box, { key: 'Enter' })
		expect(await screen.findByRole('button', { name: 'hot' })).toBeInTheDocument()
		expect(api.edits).toEqual([{ base: 1, op: 'retext', from: 3, to: 3, text: 'hot' }])
	})

	it.each<[string, () => void, Edit]>([
		['Delete', () => press('Delete'), { op: 'retext', from: 3, to: 5, text: '' }],
		['I', () => press('i', 'KeyI'), { op: 'setIgnore', from: 3, to: 5, on: true }],
		[
			'Delete from word 0',
			() => {
				fireEvent.click(word('the'))
				fireEvent.click(word('kettle'), { shiftKey: true })
				press('Delete')
			},
			{ op: 'retext', from: 0, to: 2, text: '' },
		],
		[
			'I across two turns',
			() => {
				fireEvent.click(word('is'))
				fireEvent.click(word('boiling'), { shiftKey: true })
				press('i', 'KeyI')
			},
			{ op: 'setIgnore', from: 2, to: 4, on: true },
		],
		['key 1', () => press('1', 'Digit1'), { op: 'respeak', from: 3, to: 5, speaker: 'speaker_1' }],
		[
			'a speaker chip',
			() => fireEvent.click(screen.getByRole('button', { name: /^Maya/ })),
			{ op: 'respeak', from: 3, to: 5, speaker: 'speaker_1' },
		],
		['N', () => press('n', 'KeyN'), { op: 'respeak', from: 3, to: 5, speaker: 'speaker_3' }],
	])('sends the edit for %s on the selection', async (_name, act, edit) => {
		const api = await open()
		api.onEdit = ok(goldenVersion(2, [gw('fresh', 0)]))
		fireEvent.click(word('boiling'))
		fireEvent.click(word('now'), { shiftKey: true })
		act()
		expect(await screen.findByRole('button', { name: 'fresh' })).toBeInTheDocument()
		expect(api.edits).toEqual([{ base: 1, ...edit }])
	})

	it('on a 409 shows the latest version and says the record changed', async () => {
		const api = await open()
		api.onEdit = () => ({ status: 409, body: { error: 'changed', latest: goldenVersion(7, [gw('theirs', 0)]) } })
		fireEvent.click(word('the'))
		press('i', 'KeyI')
		expect(await screen.findByRole('button', { name: 'theirs' })).toBeInTheDocument()
		expect(screen.getByRole('alert')).toHaveTextContent('changed elsewhere')
		expect(screen.queryByRole('button', { pressed: true })).toBeNull()
		await waitFor(() => expect(within(screen.getByRole('toolbar')).getByText('Nothing selected')).toBeInTheDocument())
	})
})
