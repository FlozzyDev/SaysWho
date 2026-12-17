import { charsOf, estimateHeight, indexAt, offsetsOf, spanAt } from './windowing'

describe('indexAt', () => {
	it('finds the last value at or below, and -1 before the first', () => {
		const starts = [0, 10, 10, 25]
		expect([-1, 0, 9, 10, 24, 25, 99].map((v) => indexAt(starts, v))).toEqual([-1, 0, 0, 2, 2, 3, 3])
		expect(indexAt([], 5)).toBe(-1)
	})
})

describe('offsetsOf', () => {
	it('gives where each item starts and where the list ends', () => {
		expect(offsetsOf([30, 50, 20])).toEqual([0, 30, 80, 100])
		expect(offsetsOf([])).toEqual([0])
	})
})

describe('spanAt', () => {
	// Ten items of 100 px.
	const offsets = offsetsOf(new Array(10).fill(100))

	it('draws what is visible and the overscan around it, and leaves room for the rest', () => {
		expect(spanAt(offsets, 450, 200, 100)).toEqual({ first: 3, last: 8, before: 300, after: 200 })
	})

	it('stays inside the list at both ends', () => {
		expect(spanAt(offsets, 0, 200, 100)).toEqual({ first: 0, last: 4, before: 0, after: 600 })
		expect(spanAt(offsets, 5000, 200, 100)).toEqual({ first: 9, last: 10, before: 900, after: 0 })
	})

	it('draws nothing for an empty list', () => {
		expect(spanAt([0], 0, 200)).toEqual({ first: 0, last: 0, before: 0, after: 0 })
	})
})

describe('estimateHeight', () => {
	it('grows a line at a time with the text', () => {
		const one = estimateHeight(charsOf([{ w: 'hello' }, { w: 'there' }]))
		expect(estimateHeight(0)).toBe(one)
		expect(estimateHeight(500) - one).toBe(5 * (estimateHeight(91) - one))
		expect(charsOf([{ w: 'hello' }, { w: 'there' }])).toBe(12)
	})
})
