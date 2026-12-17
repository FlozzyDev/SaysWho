import { describe, expect, it } from 'vitest'
import { FILLER_RECONCILE, FILLER_SURVIVOR, GREETINGS, normTok, OPENING_S } from './lex.js'

describe('normTok', () => {
	it('lowercases', () => expect(normTok('Hello')).toBe('hello'))
	it('strips punctuation', () => expect(normTok('"Well,"')).toBe('well'))
	it('keeps apostrophes', () => expect(normTok("Don't!")).toBe("don't"))
	it('trims quote marks around a word', () => {
		expect(normTok("'Don't")).toBe("don't")
		expect(normTok("Polly,'")).toBe('polly')
		expect(normTok("hours'")).toBe('hours')
	})
	it('keeps apostrophes inside a word', () => expect(normTok("rock'n'roll")).toBe("rock'n'roll"))
	it('makes a lone apostrophe empty', () => expect(normTok("'")).toBe(''))
	it('keeps digits', () => expect(normTok('4th,')).toBe('4th'))
	it('drops non-ASCII letters', () => expect(normTok('café')).toBe('caf'))
	it('handles empty and missing input', () => {
		expect(normTok('')).toBe('')
		expect(normTok(undefined)).toBe('')
		expect(normTok('...')).toBe('')
	})
})

describe('constants', () => {
	it('survivor fillers include every reconcile filler and more', () => {
		for (const f of FILLER_RECONCILE) expect(FILLER_SURVIVOR.has(f)).toBe(true)
		expect(FILLER_SURVIVOR.has('that')).toBe(true)
		expect(FILLER_RECONCILE.has('that')).toBe(false)
	})
	it('has the opening window and greeting', () => {
		expect(OPENING_S).toBe(10)
		expect(GREETINGS.has('hello')).toBe(true)
	})
})
