import { fireEvent, screen } from '@testing-library/react'
import { afterEach, vi } from 'vitest'
import { useTransport } from '../audio/store'
import { IGNORED } from './GoldenWord'
import { fakeApi, goldenVersion, gw, kettle, showGolden } from './testApi'

vi.mock('wavesurfer.js', () => import('../test/wavesurfer'))
vi.mock('wavesurfer.js/plugins/regions', () => import('../test/regions'))

afterEach(() => vi.unstubAllGlobals())

const word = (w: string) => screen.getByRole('button', { name: w })
const ok = (v: unknown) => () => ({ status: 200, body: v })

async function open(version = kettle()) {
	const api = fakeApi(version)
	showGolden()
	await screen.findByRole('button', { name: version.doc.words[0].w })
	return api
}

describe('Golden editor', () => {
	it('opens the box on double-click with the whole selection, and Escape cancels', async () => {
		const api = await open()
		fireEvent.click(word('the'))
		fireEvent.click(word('kettle'), { shiftKey: true })
		fireEvent.click(word('kettle'))
		fireEvent.doubleClick(word('kettle'))
		const box = screen.getByRole('textbox', { name: 'Words' })
		expect(box).toHaveValue('the kettle')
		fireEvent.keyDown(box, { key: 'Escape' })
		expect(screen.queryByRole('textbox', { name: 'Words' })).toBeNull()
		expect(word('the')).toBeInTheDocument()
		expect(api.edits).toEqual([])
	})

	it('fires neither transport nor editing keys while the text box has focus', async () => {
		const api = await open()
		const toggle = vi.fn()
		useTransport.setState({ toggle })
		fireEvent.click(word('is'))
		fireEvent.keyDown(document.body, { key: 'Enter', code: 'Enter' })
		const box = screen.getByRole('textbox', { name: 'Words' })
		expect(box).toHaveFocus()
		for (const [key, code] of [
			[' ', 'Space'],
			['1', 'Digit1'],
			['i', 'KeyI'],
			['n', 'KeyN'],
		]) {
			fireEvent.keyDown(box, { key, code })
		}
		expect(toggle).not.toHaveBeenCalled()
		expect(api.edits).toEqual([])
		expect(screen.getByRole('textbox', { name: 'Words' })).toBeInTheDocument()
	})

	it('fires editing keys while the Complete switch has focus', async () => {
		const api = await open()
		fireEvent.click(word('is'))
		const complete = screen.getByRole('switch')
		complete.focus()
		fireEvent.keyDown(complete, { key: 'i', code: 'KeyI' })
		await vi.waitFor(() => expect(api.edits).toEqual([{ base: 1, op: 'setIgnore', from: 2, to: 3, on: true }]))
	})

	it('plays from a clicked word but not from a shift-click', async () => {
		await open()
		const playAt = vi.fn()
		useTransport.setState({ playAt })
		fireEvent.click(word('boiling'))
		fireEvent.click(word('now'), { shiftKey: true })
		expect(playAt.mock.calls).toEqual([[2]])
	})

	it('strikes through ignored words only', async () => {
		await open(goldenVersion(1, [gw('mumble', 0, 'speaker_1', true), gw('clear', 0.4)]))
		for (const cls of IGNORED.split(' ')) expect(word('mumble')).toHaveClass(cls)
		expect(word('clear')).not.toHaveClass('line-through')
	})

	it('sets a speaker name, picks a person, and merges speakers from the panel', async () => {
		const api = await open()
		api.onEdit = ok(kettle(2))
		const name = screen.getByRole('textbox', { name: 'Name of Speaker 2' })
		fireEvent.change(name, { target: { value: ' Ana ' } })
		fireEvent.blur(name)
		await screen.findByText('Version 2 of 2', { exact: false })
		api.onEdit = ok(kettle(3))
		fireEvent.change(await screen.findByRole('combobox', { name: 'Person for Maya' }), { target: { value: '5' } })
		await screen.findByText('Version 2 of 2', { exact: false })
		api.onEdit = ok(kettle(4))
		fireEvent.change(screen.getByRole('combobox', { name: 'Merge Speaker 2 into' }), { target: { value: 'speaker_1' } })
		await vi.waitFor(() => expect(api.edits).toHaveLength(3))
		expect(api.edits).toEqual([
			{ base: 1, op: 'setIdentity', speaker: 'speaker_2', entityId: null, name: 'Ana' },
			{ base: 2, op: 'setIdentity', speaker: 'speaker_1', entityId: 5, name: null },
			{ base: 3, op: 'mergeSpeakers', from: 'speaker_2', into: 'speaker_1' },
		])
	})

	it("shows a linked speaker's name read-only until it is unlinked", async () => {
		const sam = { speaker: 'speaker_1', entityId: 5, name: null, label: 'Sam' }
		const api = await open(goldenVersion(1, kettle().doc.words, [sam]))
		const name = screen.getByRole('textbox', { name: 'Name of Sam' })
		expect(name).toHaveValue('Sam')
		expect(name).toHaveAttribute('readonly')
		fireEvent.blur(name)
		api.onEdit = ok(goldenVersion(2, kettle().doc.words, [{ ...sam, entityId: null, label: 'Speaker 1' }]))
		fireEvent.change(screen.getByRole('combobox', { name: 'Person for Sam' }), { target: { value: '' } })
		const freed = await screen.findByRole('textbox', { name: 'Name of Speaker 1' })
		expect(freed).not.toHaveAttribute('readonly')
		expect(freed).toHaveValue('')
		expect(api.edits).toEqual([{ base: 1, op: 'setIdentity', speaker: 'speaker_1', entityId: null, name: null }])
	})

	it('saves the note on blur and the complete switch at once', async () => {
		const api = await open()
		api.onEdit = ok(kettle(2))
		const note = screen.getByRole('textbox', { name: 'Note' })
		fireEvent.change(note, { target: { value: 'music at the end' } })
		fireEvent.blur(note)
		await screen.findByText('Version 2 of 2', { exact: false })
		api.onEdit = ok(goldenVersion(3, kettle().doc.words, undefined, { complete: true }))
		fireEvent.click(screen.getByRole('switch', { name: 'Complete' }))
		await vi.waitFor(() => expect(screen.getByRole('switch', { name: 'Complete' })).toBeChecked())
		expect(api.edits).toEqual([
			{ base: 1, op: 'setNote', note: 'music at the end' },
			{ base: 2, op: 'setComplete', complete: true },
		])
	})

	it('keeps the Complete switch focusable while its save is on the way, and takes no second edit', async () => {
		await open()
		const answer = globalThis.fetch
		const edits: unknown[] = []
		vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
			if (!url.endsWith('/golden/edits')) return answer(url, init)
			edits.push(JSON.parse(String(init?.body)))
			return new Promise(() => {})
		})
		const complete = screen.getByRole('switch', { name: 'Complete' })
		fireEvent.click(complete)
		await vi.waitFor(() => expect(complete).toHaveAttribute('aria-disabled', 'true'))
		expect(complete).toBeEnabled()
		fireEvent.click(complete)
		expect(edits).toEqual([{ base: 1, op: 'setComplete', complete: true }])
	})
})
