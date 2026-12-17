import { select } from './selection'

describe('select', () => {
	it('selects one word on a plain click outside the range', () => {
		expect(select(null, 3, false)).toEqual({ anchor: 3, from: 3, to: 4 })
		expect(select({ anchor: 1, from: 1, to: 3 }, 3, false)).toEqual({ anchor: 3, from: 3, to: 4 })
	})

	it('keeps the range on a plain click inside it', () => {
		const range = { anchor: 1, from: 1, to: 6 }
		expect(select(range, 3, false)).toBe(range)
	})

	it('extends from the anchor on shift-click, in either direction', () => {
		const one = select(null, 4, false)
		expect(select(one, 7, true)).toEqual({ anchor: 4, from: 4, to: 8 })
		expect(select(select(one, 7, true), 2, true)).toEqual({ anchor: 4, from: 2, to: 5 })
	})

	it('treats a shift-click with nothing selected as a plain click', () => {
		expect(select(null, 5, true)).toEqual({ anchor: 5, from: 5, to: 6 })
	})
})
