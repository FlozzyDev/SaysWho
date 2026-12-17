import { describe, expect, it } from 'vitest'
import { formatHeads, gainedFromOthers, lostHeads, whereLost } from './heads.js'

const word = (w, start, speaker, extra = {}) => ({ w, start, end: start + 0.3, speaker, ...extra })
const golden = word('lantern', 5.0, 'speaker_1')
const none = { owner: 'speaker_1', mix: [], tracks: {}, run: [], edits: [] }

describe('whereLost', () => {
	it('is nowhere when no pass has the word near its time', () => {
		const mix = [word('lantern', 9.0), word('candle', 5.0)]
		expect(whereLost(golden, { ...none, mix })).toEqual({ cause: 'nowhere' })
	})

	it('names the stage that dropped a word the mix heard', () => {
		const mix = [word('Lantern,', 4.6)]
		const edits = [
			{ stage: 'scrub', action: 'drop', w: 'lantern', start: 9.0, reason: 'other' },
			{ stage: 'arbiter', action: 'drop', w: 'Lantern,', start: 4.6, reason: 'bleed' },
		]
		expect(whereLost(golden, { ...none, mix, edits })).toEqual({ cause: 'dropped', detail: 'arbiter: bleed' })
	})

	it('says who took a word kept under another speaker, and which stage moved it', () => {
		const run = [word('lantern', 4.7, 'speaker_2')]
		const relabel = { stage: 'assign', action: 'relabel', w: 'lantern', start: 4.7, reason: 'smoothed' }
		expect(whereLost(golden, { ...none, mix: run, run, edits: [relabel] })).toEqual({
			cause: 'other speaker',
			detail: 'assign gave it to speaker_2',
		})
	})

	it('for fusion, finds a word the mix heard that its own track did not', () => {
		const mix = [word('lantern', 4.8)]
		const tracks = { speaker_1: [word('candle', 4.8)], speaker_2: [word('lantern', 4.9)] }
		const edits = [{ stage: 'fuse', action: 'drop', w: 'lantern', start: 4.8, reason: 'covered' }]
		expect(whereLost(golden, { ...none, mix, tracks, edits })).toEqual({
			cause: 'not on its track',
			detail: 'on speaker_2; fuse: covered',
		})
		expect(whereLost(golden, { ...none, mix, tracks: { speaker_1: [] } })).toEqual({
			cause: 'not on its track',
			detail: 'on no track',
		})
	})

	it('for fusion, a word on its own track that a stage dropped is dropped, even when the mix missed it', () => {
		const tracks = { speaker_1: [word('lantern', 5.1)] }
		const edits = [{ stage: 'fuse', action: 'drop', w: 'lantern', start: 5.1, reason: 'ghost' }]
		expect(whereLost(golden, { ...none, tracks, edits })).toEqual({ cause: 'dropped', detail: 'fuse: ghost' })
		expect(whereLost(golden, { ...none, tracks })).toEqual({ cause: 'unexplained' })
	})

	it('is kept when its speaker has it in the run and only the alignment missed it', () => {
		const run = [word('lantern', 5.2, 'speaker_1')]
		expect(whereLost(golden, { ...none, mix: run, run })).toEqual({ cause: 'kept' })
	})
})

describe('lostHeads', () => {
	it('takes only deleted words at turn heads, maps their speaker and marks crosstalk', () => {
		const g = [
			word('one', 0, 'speaker_1'),
			word('two', 0.4, 'speaker_1'),
			word('three', 0.8, 'speaker_1'),
			word('four', 1.2, 'speaker_1'),
			word('yes', 1.3, 'speaker_2'),
		]
		const cell = (x, type) => ({ type, golden: { w: x.w, start: x.start, speaker: x.speaker } })
		const score = {
			mapping: { pairs: [{ golden: 'speaker_2', run: 'speaker_1' }] },
			diff: [cell(g[0], 'same'), cell(g[1], 'missed'), cell(g[2], 'same'), cell(g[3], 'missed'), cell(g[4], 'missed')],
		}
		const lost = lostHeads(score, g, { mix: [], tracks: {} }, { words: [], edits: [] })
		expect(lost).toEqual([
			{ w: 'two', start: 0.4, overlap: false, cause: 'nowhere' },
			{ w: 'yes', start: 1.3, overlap: true, cause: 'nowhere' },
		])
	})
})

describe('formatHeads', () => {
	it('counts causes per set and method and lists the details', () => {
		const lines = formatHeads([
			{ set: 'phone', method: 'fusion', lost: [{ cause: 'nowhere', overlap: true }], gained: 4 },
			{
				set: 'phone',
				method: 'fusion',
				lost: [
					{ cause: 'dropped', detail: 'fuse: ghost', overlap: false },
					{ cause: 'dropped', detail: 'fuse: ghost', overlap: true },
				],
				gained: 1,
			},
		])
		expect(lines[0].split(/\s{2,}/)).toEqual([
			'set',
			'method',
			'lost',
			'nowhere',
			'not on its track',
			'other speaker',
			'dropped',
			'kept',
			'unexplained',
			'in overlap',
			'gained',
		])
		expect(lines[2].split(/\s+/)).toEqual(['phone', 'fusion', '3', '1', '0', '0', '2', '0', '0', '2', '5'])
		expect(lines.at(-1)).toBe('phone fusion  2  dropped: fuse: ghost')
	})
})

describe('gainedFromOthers', () => {
	it('counts extra run words another golden speaker said near that time', () => {
		const g = [word('lantern', 5.0, 'speaker_1'), word('candle', 8.0, 'speaker_2')]
		const extra = (w, start, speaker) => ({ type: 'extra', run: { w, start, speaker } })
		const score = {
			mapping: {
				pairs: [
					{ golden: 'speaker_1', run: 'speaker_2' },
					{ golden: 'speaker_2', run: 'speaker_1' },
				],
			},
			diff: [
				extra('lantern', 5.1, 'speaker_1'),
				extra('lantern', 5.1, 'speaker_2'),
				extra('candle', 3.0, 'speaker_2'),
				extra('lantern', 5.1, 'unassigned'),
				{ type: 'same', run: { w: 'candle', start: 8.0, speaker: 'speaker_2' } },
			],
		}
		expect(gainedFromOthers(score, g)).toBe(1)
	})
})
