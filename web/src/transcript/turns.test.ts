import { turnRanges } from './turns'

const w = (speaker: string, start: number, end = start + 0.3) => ({ speaker, start, end })

describe('turnRanges', () => {
	it('is empty for no words', () => {
		expect(turnRanges([])).toEqual([])
	})

	it('starts a turn on a speaker change', () => {
		const turns = turnRanges([w('speaker_1', 0), w('speaker_1', 0.4), w('speaker_2', 0.8), w('speaker_1', 1.2)])
		expect(turns.map((t) => [t.speaker, t.from, t.to])).toEqual([
			['speaker_1', 0, 2],
			['speaker_2', 2, 3],
			['speaker_1', 3, 4],
		])
	})

	it('starts a turn after a gap over 0.8 s, measured from the latest end so far', () => {
		const turns = turnRanges([
			w('speaker_1', 0, 2),
			w('speaker_1', 0.5, 0.7),
			w('speaker_1', 2.8, 3.1),
			w('speaker_1', 3.91, 4.2),
		])
		expect(turns.map((t) => [t.from, t.to, t.start, t.end])).toEqual([
			[0, 3, 0, 3.1],
			[3, 4, 3.91, 4.2],
		])
	})
})
