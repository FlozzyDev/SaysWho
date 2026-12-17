import { wordAt } from './wordAt'

const words = [0, 0.5, 1.2, 3, 3.4].map((start) => ({ start }))

describe('wordAt', () => {
	it('is -1 before the first word and for no words', () => {
		expect(wordAt(words, -0.1)).toBe(-1)
		expect(wordAt([], 2)).toBe(-1)
	})

	it('finds the word that starts at the time', () => {
		expect(wordAt(words, 0)).toBe(0)
		expect(wordAt(words, 1.2)).toBe(2)
		expect(wordAt(words, 3.4)).toBe(4)
	})

	it('keeps the previous word between words and the last word after the end', () => {
		expect(wordAt(words, 0.49)).toBe(0)
		expect(wordAt(words, 2.9)).toBe(2)
		expect(wordAt(words, 99)).toBe(4)
	})

	it('agrees with a linear scan at many times', () => {
		const many = Array.from({ length: 37 }, (_, i) => ({ start: i * 0.7 + (i % 3) * 0.1 }))
		for (let t = -1; t < 30; t += 0.13) {
			const linear = many.reduce((found, w, i) => (w.start <= t ? i : found), -1)
			expect(wordAt(many, t)).toBe(linear)
		}
	})
})
