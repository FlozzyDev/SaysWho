import { colorOf, speakerRegions } from './regions'

describe('colorOf', () => {
	it('maps each speaker and falls back for anything else', () => {
		expect(colorOf('speaker_1')).toBe('#35e0ff')
		expect(colorOf('speaker_4')).toBe('#ff5fa8')
		expect(colorOf('speaker_8')).toBe('#ff7a7a')
		expect(colorOf('speaker_9')).toBe('#6b7280')
		expect(colorOf('unassigned')).toBe('#6b7280')
	})
})

describe('speakerRegions', () => {
	it('merges touching and overlapping segments of one speaker', () => {
		const r = speakerRegions([
			{ speaker: 'speaker_1', start: 0, end: 2 },
			{ speaker: 'speaker_1', start: 2, end: 3.5 },
			{ speaker: 'speaker_2', start: 3, end: 4 },
			{ speaker: 'speaker_1', start: 3.2, end: 3.4 },
		])
		expect(r.map(({ speaker, start, end }) => [speaker, start, end])).toEqual([
			['speaker_1', 0, 3.5],
			['speaker_2', 3, 4],
		])
	})

	it('keeps a gap as two regions and colours by speaker', () => {
		const r = speakerRegions([
			{ speaker: 'speaker_3', start: 0, end: 1 },
			{ speaker: 'speaker_3', start: 1.5, end: 2 },
		])
		expect(r).toHaveLength(2)
		expect(r[0].color.startsWith(colorOf('speaker_3'))).toBe(true)
	})

	it('returns nothing for an empty timeline', () => {
		expect(speakerRegions([])).toEqual([])
	})

	it('sorts a copy of unsorted input and leaves the input alone', () => {
		const input = [
			{ speaker: 'speaker_1', start: 5, end: 6 },
			{ speaker: 'speaker_1', start: 0, end: 1 },
			{ speaker: 'speaker_1', start: 1, end: 2 },
		]
		const r = speakerRegions(input)
		expect(r.map(({ start, end }) => [start, end])).toEqual([
			[0, 2],
			[5, 6],
		])
		expect(input[0].start).toBe(5)
	})

	it('merges across a gap of 0.05 s but not more', () => {
		const r = speakerRegions([
			{ speaker: 'speaker_1', start: 0, end: 1 },
			{ speaker: 'speaker_1', start: 1.04, end: 2 },
			{ speaker: 'speaker_1', start: 2.2, end: 3 },
		])
		expect(r.map(({ start, end }) => [start, end])).toEqual([
			[0, 2],
			[2.2, 3],
		])
	})
})
