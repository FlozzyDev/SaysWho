import { KIND_WORDS, RULE_WORDS, STATUS_WORDS, say } from './words'

describe('say', () => {
	it('gives the plain words for a key', () => {
		expect(say(KIND_WORDS, 'C')).toBe('split conversation')
		expect(say(STATUS_WORDS, 'unsure')).toBe('not sure')
		expect(say(RULE_WORDS, 'self_intro')).toBe('introduced themselves')
	})

	it('falls back to the key, and to nothing for no key', () => {
		expect(say(RULE_WORDS, 'something new')).toBe('something new')
		expect(say(RULE_WORDS, null)).toBe('')
	})
})
