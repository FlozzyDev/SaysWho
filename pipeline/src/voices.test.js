import { describe, expect, it } from 'vitest'
import { edgePairs, ownerOf, spread, voicePairs, voiceTable } from './voices.js'

describe('ownerOf', () => {
	const turns = [
		{ speaker: 'speaker_1', start: 0, end: 4 },
		{ speaker: 'speaker_2', start: 4, end: 10 },
		{ speaker: 'speaker_1', start: 10, end: 12 },
	]

	it('picks the truth speaker covering most of the segments', () => {
		expect(ownerOf([{ start: 3, end: 6 }], turns)).toBe('speaker_2')
		expect(
			ownerOf(
				[
					{ start: 0, end: 3 },
					{ start: 10, end: 12 },
					{ start: 5, end: 8 },
				],
				turns,
			),
		).toBe('speaker_1')
	})

	it('is null when nothing overlaps', () => {
		expect(ownerOf([{ start: 20, end: 22 }], turns)).toBeNull()
	})
})

describe('spread', () => {
	it('gives nearest-rank quartiles', () => {
		expect(spread([0.4, 0.1, 0.3, 0.2])).toEqual({ n: 4, min: 0.1, q1: 0.1, median: 0.2, q3: 0.3, max: 0.4 })
		expect(spread([0.5])).toEqual({ n: 1, min: 0.5, q1: 0.5, median: 0.5, q3: 0.5, max: 0.5 })
	})
})

describe('voicePairs', () => {
	const v = (recording, call, speaker, source, vector, narrowband = true) => ({
		recording,
		call,
		speaker,
		source,
		vector,
		narrowband,
	})
	const voices = [
		v('phone/a/mixed', 'a', 'speaker_1', 'ann', [1, 0]),
		v('phone/a/mixed', 'a', 'speaker_2', 'bo', [0, 1]),
		v('phone/a/split', 'a', 'speaker_1', 'ann', [1, 1]),
		v('meet/x/audio', 'x', 'speaker_1', 'cy', [1, 0], false),
	]
	const clips = [{ source: 'ann', call: 'a', enrolled: true, narrowband: true, vector: [1, 0] }]
	const pairs = voicePairs(voices, clips)
	const find = (a, b) => pairs.find((p) => p.a.startsWith(a) && p.b.startsWith(b))

	it('labels each pair by group, band and person', () => {
		expect(find('phone/a/mixed speaker_1', 'clip ann')).toMatchObject({
			group: 'own call clip',
			band: 'narrowband',
			same: true,
			sim: 1,
		})
		expect(find('phone/a/mixed speaker_1', 'phone/a/mixed speaker_2')).toMatchObject({
			group: 'same recording',
			same: false,
			sim: 0,
		})
		expect(find('phone/a/mixed speaker_2', 'phone/a/split')).toMatchObject({ group: 'same call', same: false })
		expect(find('phone/a/split', 'meet/x')).toMatchObject({ group: 'other call', band: 'mixed', same: false })
		expect(find('meet/x/audio', 'clip ann')).toMatchObject({ group: 'enrolled clip', band: 'mixed' })
		expect(find('phone/a/split', 'clip ann').sim).toBeCloseTo(Math.SQRT1_2)
	})

	it('makes one pair per two voices and per voice and clip', () => {
		expect(pairs).toHaveLength(6 + 4)
	})

	it('tables the distributions and lists the edges', () => {
		const table = voiceTable(pairs)
		expect(table[0]).toMatch(/^band\s+compared with\s+person\s+n\s+min/)
		expect(table.find((l) => l.startsWith('narrowband  same recording'))).toMatch(/different\s+1\s+0\.00/)
		const edges = edgePairs(pairs)
		expect(edges).toContain('two speakers of one recording:')
		expect(edges.at(-1)).toBe('  0.00  phone/a/mixed speaker_1 (ann) ~ phone/a/mixed speaker_2 (bo)')
	})
})
