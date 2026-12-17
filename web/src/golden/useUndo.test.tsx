import { fireEvent, screen } from '@testing-library/react'
import { afterEach, vi } from 'vitest'
import { fakeApi, kettle, showGolden } from './testApi'

vi.mock('wavesurfer.js', () => import('../test/wavesurfer'))
vi.mock('wavesurfer.js/plugins/regions', () => import('../test/regions'))

afterEach(() => vi.unstubAllGlobals())

const undoButton = () => screen.getByRole('button', { name: /^Undo/ })
const ctrlZ = () => fireEvent.keyDown(document.body, { key: 'z', code: 'KeyZ', ctrlKey: true })

describe('Undo', () => {
	it('is disabled with only one version', async () => {
		fakeApi(kettle())
		showGolden()
		await screen.findByText('Version 1 of 1', { exact: false })
		expect(undoButton()).toBeDisabled()
	})

	it('restores the previous version, says which, then steps further back rather than redoing', async () => {
		const api = fakeApi(kettle(3))
		api.history = [1, 2, 3]
		api.onEdit = () => ({ status: 200, body: kettle(api.history.length + 1) })
		showGolden()
		await screen.findByText('Version 3 of 3', { exact: false })
		ctrlZ()
		expect(await screen.findByText('Went back to version 2.')).toBeInTheDocument()
		await screen.findByText('Version 4 of 4', { exact: false })
		fireEvent.click(undoButton())
		expect(await screen.findByText('Went back to version 1.')).toBeInTheDocument()
		await screen.findByText('Version 5 of 5', { exact: false })
		expect(undoButton()).toBeDisabled()
		expect(api.edits).toEqual([
			{ base: 3, op: 'restore', version: 2 },
			{ base: 4, op: 'restore', version: 1 },
		])
	})
})
