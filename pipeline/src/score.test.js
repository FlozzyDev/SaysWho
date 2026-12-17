import { describe, expect, it } from 'vitest'
import {
	diff,
	dropIgnored,
	ignoredStretches,
	mapSpeakers,
	newestSpeakersAnalysis,
	scoreIdentity,
	scoreNames,
	scoreRun,
	speakerCount,
	speakersIn,
} from './score.js'

const w = (word, start, speaker = 'speaker_1', more = {}) => ({ w: word, start, end: start + 0.4, speaker, ...more })
const sentence = (text, speaker, from = 0) => text.split(' ').map((x, i) => w(x, from + i * 0.5, speaker))
const same = (n) => Array.from({ length: n }, (_, i) => ({ type: 'same', ref: i, hyp: i }))
const shift = (words, by) => words.map((x) => ({ ...x, start: x.start + by, end: x.end + by }))

const fakeEngine = (alignment = (ref) => same(ref.length), counts = {}) => {
	const calls = []
	return {
		calls,
		wer: async (reference, hypothesis) => {
			calls.push({ route: 'wer', reference, hypothesis })
			return {
				wer: 0.25,
				hits: 6,
				substitutions: 1,
				deletions: 1,
				insertions: 0,
				reference_length: reference.length,
				alignment: alignment(reference, hypothesis),
				skipped: { reference: [], hypothesis: [] },
				...counts,
			}
		},
		cpwer: async (reference, hypothesis) => {
			calls.push({ route: 'cpwer', reference, hypothesis })
			return { cpwer: 0.375, assignment: { speaker_2: 'speaker_1' } }
		},
	}
}

describe('ignore', () => {
	it('merges consecutive ignored words into one padded stretch', () => {
		const golden = [w('a', 0), w('b', 1, 'speaker_1', { ignore: true }), w('c', 1.5, 'speaker_1', { ignore: true })]
		golden.push(w('d', 3), w('e', 4, 'speaker_1', { ignore: true }))
		const stretches = ignoredStretches(golden)
		expect(stretches).toHaveLength(2)
		expect(stretches[0].start).toBeCloseTo(0.8)
		expect(stretches[0].end).toBeCloseTo(2.1)
		expect(stretches[1].start).toBeCloseTo(3.8)
		expect(stretches[1].end).toBeCloseTo(4.6)
	})

	it('stops the padding at a counted golden word 0.05 s away, so its run word survives', () => {
		const golden = [
			{ w: 'keep', start: 0, end: 0.4, speaker: 'speaker_1' },
			{ w: 'hiss', start: 0.45, end: 0.85, speaker: 'speaker_1', ignore: true },
			{ w: 'also', start: 0.9, end: 1.3, speaker: 'speaker_1' },
		]
		const [s] = ignoredStretches(golden)
		expect(s.start).toBeCloseTo(0.4)
		expect(s.end).toBeCloseTo(0.9)
		const run = [
			{ w: 'keep', start: 0.05, end: 0.38, speaker: 'speaker_1' },
			{ w: 'hiss', start: 0.5, end: 0.8, speaker: 'speaker_1' },
			{ w: 'also', start: 0.87, end: 1.1, speaker: 'speaker_1' },
		]
		expect(dropIgnored(run, golden).run.map((x) => x.w)).toEqual(['keep', 'also'])
	})

	it('drops ignored golden words and run words whose midpoint is inside a stretch, keeping unassigned ones', () => {
		const golden = [w('hello', 0), w('mumble', 2, 'speaker_1', { ignore: true }), w('there', 4)]
		const run = [
			w('there', 4),
			w('hello', 0),
			w('mumbled', 2.1),
			{ w: 'edge', start: 2.4, end: 2.8, speaker: 'speaker_2' },
			{ w: 'past', start: 2.7, end: 3.0, speaker: 'speaker_2' },
			w('uh', 3.5, 'unassigned'),
		]
		const kept = dropIgnored(run, golden)
		expect(kept.golden.map((x) => x.w)).toEqual(['hello', 'there'])
		expect(kept.run.map((x) => x.w)).toEqual(['hello', 'past', 'uh', 'there'])
	})
})

describe('speaker count', () => {
	it('counts a speaker only when a word of theirs is left, and never counts unassigned', () => {
		const golden = [w('hi', 0, 'speaker_1'), w('mm', 1, 'speaker_2', { ignore: true }), w('yo', 2, 'speaker_3')]
		const run = [w('hi', 0, 'speaker_1'), w('mm', 1, 'speaker_2'), w('yo', 2, 'unassigned')]
		const kept = dropIgnored(run, golden)
		expect(speakersIn(kept.golden)).toEqual(['speaker_1', 'speaker_3'])
		expect(speakersIn(kept.run)).toEqual(['speaker_1'])
		expect(speakerCount(kept.golden, kept.run)).toEqual({ golden: 2, run: 1, right: false })
	})
})

describe('mapSpeakers', () => {
	const golden = [...sentence('one two three four', 'speaker_1'), ...sentence('five six', 'speaker_2', 3)]
	const swapped = golden.map((x) => ({ ...x, speaker: x.speaker === 'speaker_1' ? 'speaker_2' : 'speaker_1' }))
	const pairsOf = (m) => m.pairs.map(({ run, golden }) => [run, golden])

	it('pairs swapped labels by words aligned as the same', () => {
		const m = mapSpeakers(golden, swapped, same(6))
		expect(pairsOf(m)).toEqual([
			['speaker_2', 'speaker_1'],
			['speaker_1', 'speaker_2'],
		])
		expect(m.pairs.map((p) => p.words)).toEqual([4, 2])
		expect(m.unmatchedRun).toEqual([])
		expect(m.unmatchedGolden).toEqual([])
	})

	it('does not look at times: a golden 3 s off still maps both speakers', () => {
		expect(pairsOf(mapSpeakers(shift(golden, 3), swapped, same(6)))).toEqual([
			['speaker_2', 'speaker_1'],
			['speaker_1', 'speaker_2'],
		])
	})

	it('maps a speaker whose words are all zero-length', () => {
		const run = swapped.map((x) => (x.speaker === 'speaker_1' ? { ...x, end: x.start } : x))
		expect(pairsOf(mapSpeakers(golden, run, same(6)))).toContainEqual(['speaker_1', 'speaker_2'])
	})

	it('counts only same cells, and is one to one', () => {
		const run = golden.map((x) => ({ ...x, speaker: 'speaker_1' }))
		const alignment = [...same(5), { type: 'wrong', ref: 5, hyp: 5 }]
		const m = mapSpeakers(golden, run, alignment)
		expect(pairsOf(m)).toEqual([['speaker_1', 'speaker_1']])
		expect(m.pairs[0].words).toBe(4)
		expect(m.unmatchedGolden).toEqual(['speaker_2'])
	})

	it('leaves unassigned words out of the mapping', () => {
		const run = golden.map((x) => ({ ...x, speaker: 'unassigned' }))
		const m = mapSpeakers(golden, run, same(6))
		expect(m.pairs).toEqual([])
		expect(m.unmatchedGolden).toEqual(['speaker_1', 'speaker_2'])
	})
})

describe('scoreIdentity', () => {
	const golden = [
		{ speaker: 'speaker_1', entityId: 4, name: 'Ines' },
		{ speaker: 'speaker_2', entityId: 5, name: 'Tomas' },
		{ speaker: 'speaker_3', entityId: 6, name: 'Wren' },
		{ speaker: 'speaker_4', entityId: 7, name: 'Odile' },
		{ speaker: 'speaker_5', entityId: 8, name: null },
		{ speaker: 'speaker_6', entityId: null, name: null },
	]
	const counted = golden.map((s) => s.speaker)
	const mapping = {
		pairs: [
			{ run: 'speaker_2', golden: 'speaker_1' },
			{ run: 'speaker_1', golden: 'speaker_2' },
			{ run: 'speaker_3', golden: 'speaker_3' },
			{ run: 'speaker_5', golden: 'speaker_5' },
			{ run: 'speaker_4', golden: 'speaker_6' },
		],
	}
	const people = [
		{ speaker: 'speaker_1', entityId: 9, name: 'Pell' },
		{ speaker: 'speaker_2', entityId: 4, name: 'Ines' },
		{ speaker: 'speaker_3', entityId: 12, name: null },
		{ speaker: 'speaker_4', entityId: 8, name: 'Odile' },
		{ speaker: 'speaker_5', entityId: 8, name: null },
	]

	it('is right for the same entity, wrong for another named one, missed for an unnamed one or no mapping', () => {
		const id = scoreIdentity(golden, counted, mapping, people)
		expect(id.speakers.map((s) => [s.speaker, s.run, s.got, s.result])).toEqual([
			['speaker_1', 'speaker_2', 4, 'right'],
			['speaker_2', 'speaker_1', 9, 'wrong'],
			['speaker_3', 'speaker_3', 12, 'missed'],
			['speaker_4', null, null, 'missed'],
			['speaker_5', 'speaker_5', 8, 'right'],
		])
		expect([id.right, id.wrong, id.missed, id.total]).toEqual([2, 1, 2, 5])
	})

	it('counts a run with no identity at all as missed', () => {
		const id = scoreIdentity(golden, counted, mapping, [])
		expect([id.right, id.wrong, id.missed, id.total]).toEqual([0, 0, 5, 5])
	})

	it('leaves out golden speakers who have no words left', () => {
		expect(scoreIdentity(golden, ['speaker_1'], mapping, people).total).toBe(1)
	})
})

describe('diff', () => {
	const golden = sentence('we should book the room', 'speaker_1')
	const mapping = { pairs: [{ run: 'speaker_1', golden: 'speaker_1' }] }

	it('turns the alignment into cells with both sides, keeping the original words', () => {
		const run = [w('We', 0), w('should', 0.5), w('cook', 1), w('room', 2), w('today', 2.5)]
		const alignment = [
			{ type: 'same', ref: 0, hyp: 0 },
			{ type: 'same', ref: 1, hyp: 1 },
			{ type: 'wrong', ref: 2, hyp: 2 },
			{ type: 'missed', ref: 3, hyp: null },
			{ type: 'same', ref: 4, hyp: 3 },
			{ type: 'extra', ref: null, hyp: 4 },
		]
		const out = diff(golden, run, alignment, mapping)
		expect(out[0]).toEqual({
			type: 'same',
			golden: { w: 'we', start: 0, speaker: 'speaker_1' },
			run: { w: 'We', start: 0, speaker: 'speaker_1' },
		})
		expect(out[2]).toMatchObject({ type: 'wrong', golden: { w: 'book' }, run: { w: 'cook' } })
		expect(out[3]).toEqual({ type: 'missed', golden: { w: 'the', start: 1.5, speaker: 'speaker_1' } })
		expect(out[5]).toEqual({ type: 'extra', run: { w: 'today', start: 2.5, speaker: 'speaker_1' } })
		expect(out.some((c) => c.speakerWrong)).toBe(false)
	})

	it('flags a right word given to a speaker that maps to someone else, and an unassigned one', () => {
		const speakers = ['unassigned', 'speaker_1', 'speaker_1', 'speaker_2', 'speaker_1']
		const run = golden.map((x, i) => ({ ...x, speaker: speakers[i] }))
		const both = { pairs: [...mapping.pairs, { run: 'speaker_2', golden: 'speaker_2' }] }
		const out = diff(golden, run, same(5), both)
		expect(out.map((c) => Boolean(c.speakerWrong))).toEqual([true, false, false, true, false])
	})
})

describe('scoreRun', () => {
	const golden = {
		words: [
			...sentence('good morning all', 'speaker_1'),
			w('static', 1.5, 'speaker_1', { ignore: true }),
			...sentence('hi there', 'speaker_2', 2.5),
		],
		speakers: [
			{ speaker: 'speaker_1', entityId: 3, name: 'Ines' },
			{ speaker: 'speaker_2', entityId: null, name: null },
		],
	}

	it('sends both engines the words left after ignoring, in time order, and shapes the answer', async () => {
		const run = {
			words: [
				...sentence('hi there', 'speaker_1', 2.5),
				w('statics', 1.5, 'speaker_2'),
				...sentence('good morning all', 'speaker_2'),
			],
		}
		const engine = fakeEngine()
		const s = await scoreRun(run, golden, { engine, people: [{ speaker: 'speaker_2', entityId: 3, name: 'Ines' }] })

		const texts = (route, key) => engine.calls.find((c) => c.route === route)[key].map((x) => x.w)
		expect(texts('wer', 'reference')).toEqual(['good', 'morning', 'all', 'hi', 'there'])
		expect(texts('wer', 'hypothesis')).toEqual(['good', 'morning', 'all', 'hi', 'there'])
		expect(texts('cpwer', 'hypothesis')).toEqual(['good', 'morning', 'all', 'hi', 'there'])
		expect(engine.calls.find((c) => c.route === 'cpwer').hypothesis[0]).toEqual({ w: 'good', speaker: 'speaker_2' })

		expect(s.words).toEqual({ wer: 0.25, hits: 6, substitutions: 1, deletions: 1, insertions: 0, words: 5 })
		expect(s.speakers).toEqual({ cpwer: 0.375, assignment: { speaker_2: 'speaker_1' } })
		expect(s.count).toEqual({ golden: 2, run: 2, right: true })
		expect(s.mapping.pairs).toEqual([
			{ run: 'speaker_2', golden: 'speaker_1', words: 3 },
			{ run: 'speaker_1', golden: 'speaker_2', words: 2 },
		])
		expect(s.identity).toMatchObject({ right: 1, wrong: 0, missed: 0, total: 1 })
		expect(s.diff).toHaveLength(5)
		expect(s.diff.every((c) => c.type === 'same' && !c.speakerWrong)).toBe(true)
		expect(s).not.toHaveProperty('names')
	})

	it('scores the given speakers analysis as names, through the word mapping', async () => {
		const run = { words: [...sentence('good morning all', 'speaker_2'), ...sentence('hi there', 'speaker_1', 2.5)] }
		const analysis = {
			id: 7,
			task: 'speakers',
			result: { speakers: [{ speaker: 'speaker_2', name: 'Ines', evidence: null }] },
		}
		const s = await scoreRun(run, golden, { engine: fakeEngine(), people: [], analysis })
		expect(s.names).toEqual({
			analysisId: 7,
			right: 1,
			wrong: 0,
			silent: 0,
			speakers: [{ speaker: 'speaker_1', expected: 'Ines', run: 'speaker_2', name: 'Ines', result: 'right' }],
		})
	})

	it('says there is nothing to score when every golden word is ignored', async () => {
		const all = { ...golden, words: golden.words.map((x) => ({ ...x, ignore: true })) }
		const s = await scoreRun({ words: sentence('good morning', 'speaker_1') }, all, {
			engine: fakeEngine(() => [], { wer: 1, reference_length: 0 }),
			people: [],
		})
		expect(s.words.words).toBe(0)
		expect(s.words.wer).toBeNull()
		expect(s.speakers.cpwer).toBeNull()
		expect(s.count.golden).toBe(0)
	})

	it('scores a golden with more speakers than the run', async () => {
		const three = {
			words: [
				...sentence('one two three', 'speaker_1'),
				...sentence('four five', 'speaker_2', 2),
				...sentence('six', 'speaker_3', 4),
			],
			speakers: [
				{ speaker: 'speaker_1', entityId: 1, name: 'A' },
				{ speaker: 'speaker_2', entityId: 2, name: 'B' },
				{ speaker: 'speaker_3', entityId: 3, name: 'C' },
			],
		}
		const run = { words: three.words.map((x) => ({ ...x, speaker: x.start < 2 ? 'speaker_1' : 'speaker_2' })) }
		const people = [
			{ speaker: 'speaker_1', entityId: 1, name: 'A' },
			{ speaker: 'speaker_2', entityId: 2, name: 'B' },
		]
		const s = await scoreRun(run, three, { engine: fakeEngine(), people })
		expect(s.count).toEqual({ golden: 3, run: 2, right: false })
		expect(s.mapping.unmatchedGolden).toEqual(['speaker_3'])
		expect(s.identity.speakers.map((x) => x.result)).toEqual(['right', 'right', 'missed'])
		expect(s.diff.filter((c) => c.speakerWrong).map((c) => c.golden.w)).toEqual(['six'])
	})
})

describe('scoreNames', () => {
	const golden = {
		speakers: [
			{ speaker: 'speaker_1', entityId: 1, name: 'Margaret Quill' },
			{ speaker: 'speaker_2', entityId: 2, name: 'Tobias Fenn' },
			{ speaker: 'speaker_3', entityId: 3, name: 'Ivo Marsh' },
			{ speaker: 'speaker_4', entityId: null, name: null },
		],
	}
	const mapping = {
		pairs: [
			{ run: 'speaker_2', golden: 'speaker_1', words: 9 },
			{ run: 'speaker_1', golden: 'speaker_2', words: 7 },
			{ run: 'speaker_3', golden: 'speaker_3', words: 5 },
			{ run: 'speaker_4', golden: 'speaker_4', words: 3 },
		],
	}
	const said = (...names) => ({
		speakers: names.map((name, i) => ({ speaker: `speaker_${i + 1}`, name, evidence: null })),
	})

	it('marks each named golden speaker right, wrong or silent through the mapping', () => {
		const out = scoreNames(said('Tobias', 'Margaret Quill', null, 'Lena'), golden, mapping)
		expect(out).toEqual({
			right: 2,
			wrong: 0,
			silent: 1,
			speakers: [
				{ speaker: 'speaker_1', expected: 'Margaret Quill', run: 'speaker_2', name: 'Margaret Quill', result: 'right' },
				{ speaker: 'speaker_2', expected: 'Tobias Fenn', run: 'speaker_1', name: 'Tobias', result: 'right' },
				{ speaker: 'speaker_3', expected: 'Ivo Marsh', run: 'speaker_3', name: null, result: 'silent' },
			],
		})
	})

	it('counts a name for someone else as wrong', () => {
		const out = scoreNames(said('Ivo', 'Tobias Fenn', 'Ivo Stone'), golden, mapping)
		expect(out.speakers.map((s) => s.result)).toEqual(['wrong', 'wrong', 'wrong'])
		expect(out).toMatchObject({ right: 0, wrong: 3, silent: 0 })
	})

	it('counts a nickname as right when the name comparison does', () => {
		const out = scoreNames(said(null, 'Maggie'), golden, mapping)
		expect(out.speakers[0]).toMatchObject({ speaker: 'speaker_1', name: 'Maggie', result: 'right' })
	})

	it('leaves out golden speakers with no name and golden speakers no run speaker maps to', () => {
		const one = { pairs: [mapping.pairs[0], mapping.pairs[3]] }
		const out = scoreNames(said(null, 'Margaret', null, 'Lena'), golden, one)
		expect(out.speakers.map((s) => s.speaker)).toEqual(['speaker_1'])
		expect(out).toMatchObject({ right: 1, wrong: 0, silent: 0 })
	})

	it('treats a result the model gave no readable answer for as silent', () => {
		expect(scoreNames(null, golden, mapping)).toMatchObject({ right: 0, wrong: 0, silent: 3 })
	})
})

describe('newestSpeakersAnalysis', () => {
	it('picks the last speakers analysis of a list in id order, or none', () => {
		const list = [
			{ id: 1, task: 'speakers' },
			{ id: 2, task: 'speakers' },
			{ id: 3, task: 'summary' },
		]
		expect(newestSpeakersAnalysis(list).id).toBe(2)
		expect(newestSpeakersAnalysis([{ id: 3, task: 'ask' }])).toBeUndefined()
	})
})
