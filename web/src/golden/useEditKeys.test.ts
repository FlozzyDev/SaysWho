import { takesKeys } from './useEditKeys'

const input = (type: string) => Object.assign(document.createElement('input'), { type })

describe('takesKeys', () => {
	it('is true for fields that take typing or a choice', () => {
		for (const el of [
			input('text'),
			input('search'),
			input('number'),
			document.createElement('textarea'),
			document.createElement('select'),
		]) {
			expect(takesKeys(el)).toBe(true)
		}
	})

	it('is false for checkboxes, buttons and everything else', () => {
		for (const el of [input('checkbox'), input('radio'), document.createElement('button'), document.body, null]) {
			expect(takesKeys(el)).toBe(false)
		}
	})
})
