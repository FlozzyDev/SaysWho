import type { DiffCell } from '../api/score'
import { diffRows, hasDifference, runSpeakersOf } from './rows'

const side = (w: string, start: number, speaker: string) => ({ w, start, speaker })
const same = (w: string, t: number, g: string, r = 'speaker_1'): DiffCell => ({
	type: 'same',
	golden: side(w, t, g),
	run: side(w, t, r),
})
const wrong = (gw: string, rw: string, t: number, g: string): DiffCell => ({
	type: 'wrong',
	golden: side(gw, t, g),
	run: side(rw, t, 'speaker_1'),
})
const missed = (w: string, t: number, g: string): DiffCell => ({ type: 'missed', golden: side(w, t, g) })
const extra = (w: string, t: number, r = 'speaker_2'): DiffCell => ({ type: 'extra', run: side(w, t, r) })

const shape = (cells: DiffCell[]) =>
	diffRows(cells).map((r) => ({
		speaker: r.goldenSpeaker,
		words: r.cells.map((c) => (c.golden ?? c.run)?.w),
	}))

describe('diffRows', () => {
	it('starts a row at each golden speaker change and keeps extras in the row they fall in', () => {
		const cells = [
			same('the', 0, 'speaker_1'),
			extra('uh', 0.2),
			wrong('kettle', 'cattle', 0.4, 'speaker_1'),
			same('is', 1, 'speaker_2', 'speaker_2'),
			extra('so', 1.2),
			missed('boiling', 1.5, 'speaker_2'),
			same('yes', 3, 'speaker_1'),
		]
		expect(shape(cells)).toEqual([
			{ speaker: 'speaker_1', words: ['the', 'uh', 'kettle'] },
			{ speaker: 'speaker_2', words: ['is', 'so', 'boiling'] },
			{ speaker: 'speaker_1', words: ['yes'] },
		])
	})

	it('puts extras at the start into the first row, under the golden speaker that follows', () => {
		const cells = [extra('hm', 0), extra('okay', 0.2), same('right', 0.5, 'speaker_2'), same('then', 1, 'speaker_1')]
		expect(shape(cells)).toEqual([
			{ speaker: 'speaker_2', words: ['hm', 'okay', 'right'] },
			{ speaker: 'speaker_1', words: ['then'] },
		])
	})

	it('keeps a long missed stretch by one speaker in one row', () => {
		const lost = ['we', 'never', 'heard', 'any', 'of', 'this'].map((w, i) => missed(w, 2 + i * 0.3, 'speaker_2'))
		const cells = [same('hello', 0, 'speaker_1'), ...lost, same('bye', 5, 'speaker_1')]
		const rows = diffRows(cells)
		expect(rows.map((r) => [r.goldenSpeaker, r.cells.length])).toEqual([
			['speaker_1', 1],
			['speaker_2', 6],
			['speaker_1', 1],
		])
		expect(rows[1].cells.every((c) => c.type === 'missed' && c.run === undefined)).toBe(true)
	})

	it('makes one row with no golden speaker from a diff of extras only, and none from an empty diff', () => {
		expect(shape([extra('a', 0), extra('b', 1)])).toEqual([{ speaker: null, words: ['a', 'b'] }])
		expect(diffRows([])).toEqual([])
	})
})

describe('hasDifference', () => {
	it('is false for a clean row and true for each kind of difference', () => {
		const clean = { goldenSpeaker: 'speaker_1', cells: [same('a', 0, 'speaker_1')] }
		expect(hasDifference(clean)).toBe(false)
		for (const cell of [
			wrong('a', 'b', 0, 'speaker_1'),
			missed('a', 0, 'speaker_1'),
			extra('a', 0),
			{ ...same('a', 0, 'speaker_1'), speakerWrong: true } as DiffCell,
		]) {
			expect(hasDifference({ goldenSpeaker: 'speaker_1', cells: [same('x', 0, 'speaker_1'), cell] })).toBe(true)
		}
	})
})

describe('runSpeakersOf', () => {
	it('lists the run speakers of a row once each, in order of first word', () => {
		const row = diffRows([
			same('a', 0, 'speaker_1', 'speaker_2'),
			extra('b', 1, 'speaker_1'),
			same('c', 2, 'speaker_1', 'speaker_2'),
		])[0]
		expect(runSpeakersOf(row)).toEqual(['speaker_2', 'speaker_1'])
	})
})
