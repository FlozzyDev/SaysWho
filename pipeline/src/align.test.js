import { describe, expect, it } from 'vitest'
import { align, levenshtein, sim } from './align.js'

const w = (word, start, speaker = 'speaker_1') => ({ w: word, start, end: start + 0.4, speaker })
const types = (cells) => cells.map((c) => c.type)

describe('levenshtein', () => {
	it('counts edits', () => {
		expect(levenshtein('kitten', 'sitting')).toBe(3)
		expect(levenshtein('same', 'same')).toBe(0)
	})
	it('is the other length when one side is empty', () => {
		expect(levenshtein('', 'abc')).toBe(3)
		expect(levenshtein('abc', '')).toBe(3)
	})
})

describe('sim', () => {
	it('is 1 for the same token ignoring case and punctuation', () => {
		expect(sim(w('Hello,', 0), w('hello', 0))).toBe(1)
	})
	it('is the edit ratio for longer tokens', () => {
		expect(sim(w('meeting', 0), w('meetings', 0))).toBeCloseTo(7 / 8)
	})
	it('gives short differing tokens the low value', () => {
		expect(sim(w('a', 0), w('the', 0))).toBe(0.2)
		expect(sim(w('is', 0), w('is', 0))).toBe(1)
	})
	it('is 0 for two empty tokens', () => {
		expect(sim(w('...', 0), w('!', 0))).toBe(0)
	})
})

describe('align', () => {
	const words = ['good', 'morning', 'everyone', 'thanks', 'for', 'joining', 'the', 'planning', 'call']
	const stream = (offset = 0) => words.map((x, i) => w(x, i * 0.5 + offset))

	it('matches identical streams word for word', () => {
		const t = stream()
		const m = stream()
		const cells = align(t, m)
		expect(types(cells)).toEqual(words.map(() => 'match'))
		expect(cells.every((c, i) => c.track === t[i] && c.mix === m[i])).toBe(true)
	})

	it('marks a misspelt word as a substitution', () => {
		const m = stream()
		m[7] = w('planing', 3.5)
		const cells = align(stream(), m)
		expect(types(cells)[7]).toBe('sub')
		expect(cells[7].sim).toBeCloseTo(1 - 1 / 8)
		expect(types(cells).filter((x) => x === 'match')).toHaveLength(8)
	})

	it('forces an unrelated close pair onto the diagonal as weak', () => {
		const cells = align([w('quarterly', 0)], [w('umbrella', 0.1)])
		expect(types(cells)).toEqual(['weak'])
		expect(cells[0].sim).toBeLessThan(0.55)
	})

	it('marks a word heard only on the track as track', () => {
		const t = stream()
		t.splice(4, 0, w('really', 1.75))
		const m = stream()
		const cells = align(t, m)
		expect(cells.filter((c) => c.type === 'track').map((c) => c.track.w)).toEqual(['really'])
		expect(cells.filter((c) => c.type === 'match')).toHaveLength(words.length)
	})

	it('marks a word heard only in the mix as mix', () => {
		const m = stream()
		m.splice(4, 0, w('really', 1.75))
		const cells = align(stream(), m)
		const holes = cells.filter((c) => c.type === 'mix')
		expect(holes.map((c) => c.mix.w)).toEqual(['really'])
		expect(holes[0].track).toBeNull()
	})

	it('never pairs words more than 2 seconds apart, even unrelated ones, since two skips cost more than a diagonal', () => {
		const cells = align([w('planning', 0)], [w('planning', 2.5)])
		expect(types(cells).sort()).toEqual(['mix', 'track'])
	})

	it('pairs identical words close enough in time', () => {
		expect(types(align([w('planning', 0)], [w('planning', 1.5)]))).toEqual(['match'])
	})

	it('does not anchor on a token repeated on the track side', () => {
		const t = [w('budget', 0), w('budget', 0.3)]
		const m = [w('budget', 0.05)]
		const cells = align(t, m)
		expect(types(cells)).toEqual(['match', 'track'])
		expect(cells[0].track).toBe(t[0])
	})

	it('does not anchor on a token repeated on the mix side', () => {
		const t = [w('budget', 0.05)]
		const m = [w('budget', 0), w('budget', 0.3)]
		const cells = align(t, m)
		expect(types(cells)).toEqual(['match', 'mix'])
		expect(cells[0].mix).toBe(m[0])
	})

	it('does not anchor on a unique token more than 0.5 s apart', () => {
		const m = [w('budgets', 0.1), w('budget', 1)]
		const cells = align([w('budget', 0)], m)
		expect(types(cells)).toEqual(['sub', 'mix'])
		expect(cells[0].mix).toBe(m[0])
	})

	it('drops crossing anchors', () => {
		const t = [w('alpha', 0), w('bravo', 0.3)]
		const m = [w('bravo', 0), w('alpha', 0.3)]
		const cells = align(t, m)
		const matched = cells.filter((c) => c.track && c.mix)
		expect(matched).toHaveLength(1)
	})

	it('handles empty inputs', () => {
		expect(align([], [])).toEqual([])
		const m = stream0()
		expect(types(align([], m))).toEqual(['mix', 'mix'])
		expect(types(align(m, []))).toEqual(['track', 'track'])
	})

	it('aligns 300 words quickly with every word in exactly one cell', () => {
		const vocab = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel']
		const t = Array.from({ length: 300 }, (_, i) => w(vocab[i % 8], i * 0.3))
		const m = Array.from({ length: 300 }, (_, i) => w(i % 17 === 0 ? 'zulu' : vocab[i % 8], i * 0.3 + 0.05))
		const start = performance.now()
		const cells = align(t, m)
		expect(performance.now() - start).toBeLessThan(500)
		const seenTrack = cells.filter((c) => c.track).map((c) => c.track)
		const seenMix = cells.filter((c) => c.mix).map((c) => c.mix)
		expect(seenTrack).toEqual(t)
		expect(seenMix).toEqual(m)
	})
})

function stream0() {
	return [w('hello', 0), w('there', 0.5)]
}
