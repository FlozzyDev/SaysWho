import { describe, expect, it } from 'vitest'
import { importBeside, truthToGolden } from './importTruth.js'

const truth = {
	speakers: [
		{ id: 'speaker_2', source: '777' },
		{ id: 'speaker_1', source: 'QX9' },
	],
	turns: [{ speaker: 'speaker_1', start: 0, end: 1, text: 'ignored here' }],
	words: [
		{ w: 'tea', speaker: 'speaker_2', start: 1.2, end: 1.5, overlap: true },
		{ w: 'pass', speaker: 'speaker_1', start: 0.1, end: 0.4, overlap: false },
		{ w: 'the', speaker: 'speaker_1', start: 0.4, end: 0.6, overlap: false },
	],
}

describe('truthToGolden', () => {
	it('spreads the words of a turn evenly when the truth has no word times', () => {
		const { words, ...turnsOnly } = truth
		const doc = truthToGolden({ ...turnsOnly, turns: [{ speaker: 'speaker_1', start: 2, end: 3, text: 'pass  the' }] })
		expect(doc.words).toEqual([
			{ w: 'pass', start: 2, end: 2.5, speaker: 'speaker_1' },
			{ w: 'the', start: 2.5, end: 3, speaker: 'speaker_1' },
		])
	})

	it('keeps words in time order with only text, times and speaker, and marks the record complete', () => {
		const doc = truthToGolden(truth)
		expect(doc.words).toEqual([
			{ w: 'pass', start: 0.1, end: 0.4, speaker: 'speaker_1' },
			{ w: 'the', start: 0.4, end: 0.6, speaker: 'speaker_1' },
			{ w: 'tea', start: 1.2, end: 1.5, speaker: 'speaker_2' },
		])
		expect(doc.complete).toBe(true)
		expect(doc.note).not.toBe('')
	})

	it('gives an enrolled corpus speaker its entity and name, and leaves the rest unknown', () => {
		const doc = truthToGolden(truth, { entities: { QX9: { entityId: 41, name: 'Pell Ostrom' } } })
		expect(doc.speakers).toEqual([
			{ speaker: 'speaker_1', entityId: 41, name: 'Pell Ostrom' },
			{ speaker: 'speaker_2', entityId: null, name: null },
		])
	})

	it('does not take an entity from an inherited key', () => {
		const doc = truthToGolden({ ...truth, speakers: [{ id: 'speaker_1', source: 'toString' }, truth.speakers[0]] })
		expect(doc.speakers[0]).toEqual({ speaker: 'speaker_1', entityId: null, name: null })
	})

	it('refuses truth whose words name a speaker it does not list', () => {
		expect(() => truthToGolden({ ...truth, speakers: [truth.speakers[0]] })).toThrow(/not listed/)
	})
})

describe('importBeside', () => {
	const run = { sha256: 'abc', report: { duration: 2 } }
	const setup = (text, latest = null) => {
		const saved = []
		const goldens = { latest: () => latest, save: (sha, doc, meta) => saved.push({ sha, doc, meta }) }
		const read = async (path) => {
			if (text === null) throw Object.assign(new Error('missing'), { code: 'ENOENT' })
			expect(path.replaceAll('\\', '/')).toBe('calls/a/truth.json')
			return text
		}
		const bank = { byName: (name) => (name === '777' ? { id: 5, name: '777' } : undefined) }
		return { saved, deps: { goldens, bank, read } }
	}

	it('saves the truth as an imported record, linked to people enrolled under the source id', async () => {
		const { saved, deps } = setup(JSON.stringify(truth))
		expect(await importBeside('calls/a/mixed.wav', run, deps)).toEqual({ imported: true })
		expect(saved).toHaveLength(1)
		expect(saved[0]).toMatchObject({ sha: 'abc', meta: { origin: 'imported' } })
		expect(saved[0].doc.speakers).toEqual([
			{ speaker: 'speaker_1', entityId: null, name: null },
			{ speaker: 'speaker_2', entityId: 5, name: '777' },
		])
	})

	it('does nothing without a truth file, for an enrolment clip, or when the same record is already there', async () => {
		const none = setup(null)
		expect(await importBeside('calls/a/mixed.wav', run, none.deps)).toEqual({})
		const clip = setup(JSON.stringify(truth))
		expect(await importBeside('calls/a/enroll_777.wav', run, clip.deps)).toEqual({})
		const doc = truthToGolden(truth, { entities: { 777: { entityId: 5, name: '777' } } })
		const same = setup(JSON.stringify(truth), { origin: 'imported', doc })
		expect(await importBeside('calls/a/mixed.wav', run, same.deps)).toEqual({})
		expect([none.saved, clip.saved, same.saved]).toEqual([[], [], []])
	})

	it('replaces a hand-made record and an imported one that no longer matches', async () => {
		const byHand = setup(JSON.stringify(truth), { origin: 'review', doc: {} })
		expect(await importBeside('calls/a/mixed.wav', run, byHand.deps)).toEqual({ imported: true })
		const stale = setup(JSON.stringify(truth), { origin: 'imported', doc: { words: [] } })
		expect(await importBeside('calls/a/mixed.wav', run, stale.deps)).toEqual({ imported: true })
	})

	it('skips truth that is broken, empty, or longer than the recording, and says why', async () => {
		const cases = [
			['{ not json', /JSON/],
			['{"name": "something else"}', /not a transcript/],
			['{"speakers": [], "turns": [{"speaker": "speaker_1", "start": 0, "end": 1}]}', /not a transcript/],
			['{"speakers": [], "turns": []}', /no words/],
			[
				JSON.stringify({ ...truth, words: [{ w: 'late', speaker: 'speaker_1', start: 3.5, end: 3.9 }] }),
				/past the end/,
			],
		]
		for (const [text, reason] of cases) {
			const { saved, deps } = setup(text)
			const { skipped } = await importBeside('calls/a/mixed.wav', run, deps)
			expect(skipped, text).toMatch(reason)
			expect(saved).toEqual([])
		}
	})
})
