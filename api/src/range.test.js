import { describe, expect, it } from 'vitest'
import { parseRange } from './range.js'

describe('parseRange', () => {
	it('reads a closed range, inclusive at both ends', () => {
		expect(parseRange('bytes=10-19', 100)).toEqual({ start: 10, end: 19 })
	})

	it('runs an open-ended range to the last byte', () => {
		expect(parseRange('bytes=90-', 100)).toEqual({ start: 90, end: 99 })
	})

	it('takes a suffix from the end, and the whole file when the suffix is longer', () => {
		expect(parseRange('bytes=-5', 100)).toEqual({ start: 95, end: 99 })
		expect(parseRange('bytes=-500', 100)).toEqual({ start: 0, end: 99 })
	})

	it('clips an end past the last byte', () => {
		expect(parseRange('bytes=50-1000', 100)).toEqual({ start: 50, end: 99 })
	})

	describe('sends the whole file', () => {
		it('when there is no header', () => {
			expect(parseRange(undefined, 100)).toBeUndefined()
		})

		it('for malformed syntax', () => {
			for (const header of ['bytes=', 'bytes=-', 'bytes=a-b', '0-10', 'bytes 0-10']) {
				expect(parseRange(header, 100), header).toBeUndefined()
			}
		})

		it('when the start is after the end', () => {
			expect(parseRange('bytes=5-2', 100)).toBeUndefined()
		})

		it('for several ranges at once', () => {
			expect(parseRange('bytes=0-1,5-6', 100)).toBeUndefined()
		})

		it('for a unit that is not bytes', () => {
			expect(parseRange('items=0-1', 100)).toBeUndefined()
		})
	})

	describe('refuses an unsatisfiable range', () => {
		it('that starts at or past the end', () => {
			expect(parseRange('bytes=100-', 100)).toBeNull()
			expect(parseRange('bytes=200-300', 100)).toBeNull()
		})

		it('that asks for an empty suffix', () => {
			expect(parseRange('bytes=-0', 100)).toBeNull()
		})

		it('on an empty file', () => {
			expect(parseRange('bytes=-1', 0)).toBeNull()
			expect(parseRange('bytes=0-', 0)).toBeNull()
		})
	})
})
