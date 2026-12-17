import { fmtDate, fmtDuration, plural } from './fmt'

describe('fmtDuration', () => {
	it('formats seconds as m:ss', () => {
		expect(fmtDuration(0)).toBe('0:00')
		expect(fmtDuration(7)).toBe('0:07')
		expect(fmtDuration(95)).toBe('1:35')
		expect(fmtDuration(3725)).toBe('62:05')
	})

	it('rounds and clamps', () => {
		expect(fmtDuration(59.6)).toBe('1:00')
		expect(fmtDuration(-4)).toBe('0:00')
	})
})

describe('fmtDate', () => {
	it('formats an ISO date', () => {
		expect(fmtDate('2026-03-09T12:00:00Z')).toBe('9 Mar 2026')
	})
})

describe('plural', () => {
	it('adds an s for every count but one', () => {
		expect(plural(1, 'word')).toBe('1 word')
		expect(plural(0, 'word')).toBe('0 words')
		expect(plural(2, 'channel')).toBe('2 channels')
	})
})
