import { fireEvent, render } from '@testing-library/react'
import { useTransport } from './store'
import { useAudioHotkeys } from './useHotkeys'

function Host() {
	useAudioHotkeys()
	return null
}

const press = (key: string, init: KeyboardEventInit = {}) =>
	fireEvent.keyDown(document.body, { key, code: init.code ?? key, ...init })

describe('useAudioHotkeys', () => {
	const spies = {
		toggle: vi.fn(),
		stop: vi.fn(),
		skipFine: vi.fn(),
		skipCoarse: vi.fn(),
		stepRate: vi.fn(),
		resetRate: vi.fn(),
	}
	beforeEach(() => {
		for (const s of Object.values(spies)) s.mockClear()
		useTransport.setState(spies)
		render(<Host />)
	})

	it('maps each key to its transport action', () => {
		press(' ', { code: 'Space' })
		expect(spies.toggle).toHaveBeenCalledTimes(1)
		press('Escape')
		expect(spies.stop).toHaveBeenCalledTimes(1)
		press('ArrowLeft', { code: 'ArrowLeft' })
		expect(spies.skipFine).toHaveBeenLastCalledWith(-1)
		press('ArrowRight', { code: 'ArrowRight' })
		expect(spies.skipFine).toHaveBeenLastCalledWith(1)
		spies.skipFine.mockClear()
		press('ArrowLeft', { code: 'ArrowLeft', shiftKey: true })
		expect(spies.skipCoarse).toHaveBeenLastCalledWith(-1)
		press('ArrowRight', { code: 'ArrowRight', shiftKey: true })
		expect(spies.skipCoarse).toHaveBeenLastCalledWith(1)
		expect(spies.skipCoarse).toHaveBeenCalledTimes(2)
		expect(spies.skipFine).not.toHaveBeenCalled()
		press('-', { code: 'Minus' })
		expect(spies.stepRate).toHaveBeenLastCalledWith(-1)
		press('=', { code: 'Equal' })
		expect(spies.stepRate).toHaveBeenLastCalledWith(1)
		press('0', { code: 'Digit0' })
		expect(spies.resetRate).toHaveBeenCalledTimes(1)
	})
})
