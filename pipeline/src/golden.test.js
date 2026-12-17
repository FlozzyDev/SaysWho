import Database from 'better-sqlite3'
import { beforeEach, describe, expect, it } from 'vitest'
import { draftFrom, openGoldens, sortSpeakers, validate } from './golden.js'

const run = {
	id: 4,
	words: [
		{ w: 'shall', start: 0.1, end: 0.4, p: 0.91, speaker: 'speaker_1' },
		{ w: 'we', start: 0.4, end: 0.5, p: 0.88, speaker: 'speaker_1' },
		{ w: 'start', start: 0.5, end: 0.9, p: 0.95, speaker: 'speaker_2', overlap: true },
		{ w: 'mm', start: 1.0, end: 1.1, p: 0.4, speaker: 'unassigned' },
		{ w: 'yes', start: 1.2, end: 1.4, p: 0.97, speaker: 'speaker_3' },
	],
}
const people = [
	{ speaker: 'speaker_1', entityId: 12, name: 'Marisol' },
	{ speaker: 'speaker_2', entityId: 13, name: null },
]

const doc = (extra = {}) => ({ ...draftFrom(run, people), ...extra })

describe('draftFrom', () => {
	it('copies text, times and speaker, and who each speaker is when known', () => {
		expect(draftFrom(run, people)).toEqual({
			words: [
				{ w: 'shall', start: 0.1, end: 0.4, speaker: 'speaker_1' },
				{ w: 'we', start: 0.4, end: 0.5, speaker: 'speaker_1' },
				{ w: 'start', start: 0.5, end: 0.9, speaker: 'speaker_2' },
				{ w: 'mm', start: 1.0, end: 1.1, speaker: 'unassigned' },
				{ w: 'yes', start: 1.2, end: 1.4, speaker: 'speaker_3' },
			],
			speakers: [
				{ speaker: 'speaker_1', entityId: 12, name: 'Marisol' },
				{ speaker: 'speaker_2', entityId: 13, name: null },
				{ speaker: 'speaker_3', entityId: null, name: null },
			],
			note: '',
			complete: false,
		})
	})

	it('leaves the run untouched', () => {
		draftFrom(run, people)
		expect(run.words[2]).toMatchObject({ p: 0.95, overlap: true })
	})
})

describe('validate', () => {
	const refuses = (d, message) => expect(() => validate(d)).toThrow(message)

	it('accepts a draft', () => {
		expect(validate(doc())).toBeTruthy()
	})

	it('refuses words out of time order', () => {
		const d = doc()
		d.words[1] = { ...d.words[1], start: 0.05 }
		refuses(d, /Word 2 \("we"\) is out of time order/)
	})

	it('refuses a word that ends before it starts', () => {
		const d = doc()
		d.words[0] = { ...d.words[0], end: 0.0 }
		refuses(d, /ends before it starts/)
	})

	it('refuses an empty word', () => {
		const d = doc()
		d.words[3] = { ...d.words[3], w: ' ' }
		refuses(d, /Word 4 is empty/)
	})

	it('refuses an unknown speaker id', () => {
		refuses(
			doc({ speakers: [{ speaker: 'speaker_9', entityId: null, name: null }] }),
			/"speaker_9" is not a speaker id/,
		)
		refuses(doc({ speakers: [{ speaker: 'host', entityId: null, name: null }] }), /not a speaker id/)
	})

	it('refuses a word whose speaker is not listed', () => {
		const d = doc()
		d.speakers = d.speakers.slice(0, 2)
		refuses(d, /speaker "speaker_3", which is not listed/)
	})

	it('refuses more than 8 speakers and a speaker listed twice', () => {
		const many = Array.from({ length: 9 }, (_, i) => ({
			speaker: `speaker_${(i % 8) + 1}`,
			entityId: null,
			name: null,
		}))
		refuses(doc({ speakers: many }), /at most 8/)
		refuses(doc({ speakers: [...doc().speakers, doc().speakers[0]] }), /listed twice/)
	})

	it('refuses a bad note or complete flag', () => {
		refuses(doc({ note: null }), /note/)
		refuses(doc({ complete: 'yes' }), /Complete/)
	})

	const withWord = (i, change) => {
		const d = doc()
		d.words[i] = { ...d.words[i], ...change }
		return d
	}

	it('refuses a word that starts before zero', () => {
		refuses(withWord(0, { start: -0.1 }), /Word 1 \("shall"\) starts before zero/)
	})

	it('refuses a space inside a word', () => {
		refuses(withWord(1, { w: 'we are' }), /Word 2 \("we are"\) has a space inside it/)
		refuses(withWord(1, { w: 'we\tare' }), /space inside/)
	})

	it('accepts ignore only as true', () => {
		expect(validate(withWord(2, { ignore: true }))).toBeTruthy()
		refuses(withWord(2, { ignore: false }), /Word 3 \("start"\) has a bad ignore flag/)
		refuses(withWord(2, { ignore: 1 }), /bad ignore flag/)
	})

	it('refuses a word that is not a plain object', () => {
		const d = doc()
		d.words[4] = null
		refuses(d, /Word 5 must be an object/)
		d.words[4] = ['yes', 1.2, 1.4]
		refuses(d, /Word 5 must be an object/)
	})

	it('refuses a speaker that is not a plain object', () => {
		refuses(doc({ speakers: [...doc().speakers.slice(0, 2), 'speaker_3'] }), /Each speaker must be an object/)
	})

	it('refuses a bad person id or name', () => {
		const speakers = (change) => doc().speakers.map((s, i) => (i ? s : { ...s, ...change }))
		refuses(doc({ speakers: speakers({ entityId: 1.5 }) }), /speaker_1 has a bad person id/)
		refuses(doc({ speakers: speakers({ name: undefined }) }), /speaker_1 has a bad name/)
	})
})

describe('sortSpeakers', () => {
	it('orders by number, not text', () => {
		const ids = (list) => sortSpeakers(list).map((s) => s.speaker)
		expect(ids([{ speaker: 'speaker_3' }, { speaker: 'speaker_1' }, { speaker: 'speaker_2' }])).toEqual([
			'speaker_1',
			'speaker_2',
			'speaker_3',
		])
	})
})

describe('openGoldens', () => {
	let db
	let goldens
	let tick
	beforeEach(() => {
		db = new Database(':memory:')
		tick = 0
		goldens = openGoldens(db, { now: () => `2026-12-14T10:00:0${tick++}Z` })
	})

	it('keeps every save and returns the newest as latest', () => {
		const first = goldens.save('aa11', doc(), { fromRunId: 4 })
		const second = goldens.save('aa11', doc({ note: 'Fixed the second word.', complete: true }), { fromRunId: 4 })
		expect(second).toBeGreaterThan(first)
		expect(goldens.latest('aa11')).toMatchObject({
			id: second,
			sha256: 'aa11',
			fromRunId: 4,
			origin: 'review',
			complete: true,
			createdAt: '2026-12-14T10:00:01Z',
			doc: { note: 'Fixed the second word.' },
		})
		expect(goldens.history('aa11').map((v) => v.id)).toEqual([second, first])
		expect(goldens.version(first).doc).toEqual(doc())
	})

	it('stores an imported record with no run', () => {
		const id = goldens.save('bb22', doc(), { origin: 'imported' })
		expect(goldens.version(id)).toMatchObject({ fromRunId: null, origin: 'imported', complete: false })
		expect(() => goldens.save('bb22', doc(), { origin: 'guess' })).toThrow(/origin/)
	})

	it('saves nothing when the document is invalid', () => {
		expect(() => goldens.save('aa11', doc({ note: 3 }))).toThrow(/note/)
		expect(goldens.history('aa11')).toEqual([])
		expect(goldens.latest('aa11')).toBeUndefined()
		expect(goldens.version(99)).toBeUndefined()
	})

	it('refuses to update or delete a version', () => {
		const id = goldens.save('aa11', doc())
		expect(() => db.prepare('update golden_versions set complete = 1 where id = ?').run(id)).toThrow(/append-only/)
		expect(() => db.prepare('delete from golden_versions where id = ?').run(id)).toThrow(/append-only/)
		expect(goldens.history('aa11')).toHaveLength(1)
	})

	it('lists one row per recording with its version count and latest state', () => {
		goldens.save('aa11', doc())
		goldens.save('bb22', doc())
		goldens.save('aa11', doc({ complete: true }))
		expect(goldens.list()).toEqual([
			{ sha256: 'aa11', versions: 2, complete: true, updated: '2026-12-14T10:00:02Z' },
			{ sha256: 'bb22', versions: 1, complete: false, updated: '2026-12-14T10:00:01Z' },
		])
	})

	it('opens twice on the same database', () => {
		goldens.save('aa11', doc())
		expect(openGoldens(db).history('aa11')).toHaveLength(1)
	})
})
