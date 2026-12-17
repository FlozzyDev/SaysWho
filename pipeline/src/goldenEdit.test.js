import { describe, expect, it } from 'vitest'
import { validate } from './golden.js'
import {
	addSpeaker,
	mergeSpeakers,
	respeak,
	retext,
	setComplete,
	setIdentity,
	setIgnore,
	setNote,
} from './goldenEdit.js'

const word = (w, start, end, speaker = 'speaker_1') => ({ w, start, end, speaker })

const makeDoc = () => ({
	words: [
		word('the', 0.0, 0.2),
		word('kettle', 0.2, 0.6),
		word('is', 0.6, 0.8),
		word('boiling', 0.8, 1.4),
		word('again', 1.5, 1.9, 'speaker_2'),
		word('today', 1.9, 2.3, 'speaker_2'),
	],
	speakers: [
		{ speaker: 'speaker_1', entityId: null, name: null },
		{ speaker: 'speaker_2', entityId: 7, name: 'Rowan' },
	],
	note: '',
	complete: false,
})

const texts = (doc) => doc.words.map((x) => x.w)
const times = (doc) => doc.words.map((x) => [x.start, x.end])

function expectOrdered(doc) {
	for (const [i, x] of doc.words.entries()) {
		expect(x.end).toBeGreaterThanOrEqual(x.start)
		if (i) expect(x.start).toBeGreaterThanOrEqual(doc.words[i - 1].start)
	}
}

describe('retext', () => {
	it('keeps the times of unchanged words and gives a changed word its own slot', () => {
		const doc = makeDoc()
		const next = retext(doc, 1, 4, 'kettle was boiling')
		expect(texts(next)).toEqual(['the', 'kettle', 'was', 'boiling', 'again', 'today'])
		expect(times(next)).toEqual(times(doc))
		expect(doc.words[2].w).toBe('is')
	})

	it('keeps times when only case or punctuation changes', () => {
		const next = retext(makeDoc(), 0, 2, 'The kettle,')
		expect(next.words.slice(0, 2)).toEqual([word('The', 0.0, 0.2), word('kettle,', 0.2, 0.6)])
	})

	it('splits the replaced span evenly when the text grows', () => {
		const next = retext(makeDoc(), 3, 4, 'bubbling and hissing')
		expect(texts(next)).toEqual(['the', 'kettle', 'is', 'bubbling', 'and', 'hissing', 'again', 'today'])
		const added = next.words.slice(3, 6)
		expect(added.map((x) => x.start)).toEqual([0.8, expect.closeTo(1.0), expect.closeTo(1.2)])
		expect(added.map((x) => x.end)).toEqual([expect.closeTo(1.0), expect.closeTo(1.2), 1.4])
		expect(added.every((x) => x.speaker === 'speaker_1')).toBe(true)
	})

	it('gives a shrinking edit the whole span of the words it replaces', () => {
		const next = retext(makeDoc(), 1, 4, 'pot')
		expect(next.words).toEqual([
			word('the', 0.0, 0.2),
			word('pot', 0.2, 1.4),
			word('again', 1.5, 1.9, 'speaker_2'),
			word('today', 1.9, 2.3, 'speaker_2'),
		])
	})

	it('deletes on empty text', () => {
		expect(texts(retext(makeDoc(), 2, 4, '  '))).toEqual(['the', 'kettle', 'again', 'today'])
		expect(retext(makeDoc(), 0, 6, '').words).toEqual([])
	})

	it('puts a pure insertion in a zero-length slot at the end of the word before', () => {
		const next = retext(makeDoc(), 1, 2, 'old kettle')
		expect(next.words[1]).toEqual(word('old', 0.2, 0.2))
		expect(next.words[2]).toEqual(word('kettle', 0.2, 0.6))
	})

	it('inserts with an empty range, taking the speaker of the word before', () => {
		const next = retext(makeDoc(), 4, 4, 'well')
		expect(next.words[4]).toEqual(word('well', 1.4, 1.4, 'speaker_1'))
	})

	it('edits the first word, inserting at the start of the word after when there is none before', () => {
		const next = retext(makeDoc(), 0, 1, 'oh the')
		expect(next.words.slice(0, 2)).toEqual([word('oh', 0.0, 0.0), word('the', 0.0, 0.2)])
		expect(retext(makeDoc(), 0, 0, 'so').words[0]).toEqual(word('so', 0.0, 0.0))
	})

	it('edits the last word', () => {
		const next = retext(makeDoc(), 5, 6, 'today then')
		expect(next.words.slice(-2)).toEqual([word('today', 1.9, 2.3, 'speaker_2'), word('then', 2.3, 2.3, 'speaker_2')])
		expect(texts(retext(makeDoc(), 5, 6, 'tonight'))).toEqual(['the', 'kettle', 'is', 'boiling', 'again', 'tonight'])
	})

	it('leaves kept words with their own speaker and gives new words the first replaced word speaker', () => {
		const next = retext(makeDoc(), 3, 5, 'boiling over again')
		expect(next.words.slice(3, 6).map((x) => x.speaker)).toEqual(['speaker_1', 'speaker_1', 'speaker_2'])
		const swapped = retext(makeDoc(), 4, 6, 'and again')
		expect(swapped.words.slice(4).map((x) => [x.w, x.speaker])).toEqual([
			['and', 'speaker_2'],
			['again', 'speaker_2'],
		])
		const crossing = retext(makeDoc(), 3, 5, 'bubbling again')
		expect(crossing.words.slice(3, 5).map((x) => x.speaker)).toEqual(['speaker_1', 'speaker_2'])
	})

	it('keeps the ignore flag of kept words', () => {
		const doc = setIgnore(makeDoc(), 1, 2, true)
		expect(retext(doc, 0, 3, 'a kettle is').words[1]).toEqual({ ...word('kettle', 0.2, 0.6), ignore: true })
	})

	it('ignores a word typed inside an ignored stretch', () => {
		const doc = setIgnore(makeDoc(), 1, 4, true)
		const next = retext(doc, 2, 2, 'still')
		expect(next.words[2]).toEqual({ ...word('still', 0.6, 0.6), ignore: true })
	})

	it('does not ignore a word typed at the edge of an ignored stretch', () => {
		const doc = setIgnore(makeDoc(), 1, 4, true)
		expect(retext(doc, 1, 1, 'old').words[1].ignore).toBeUndefined()
		expect(retext(doc, 4, 4, 'and').words[4].ignore).toBeUndefined()
	})

	it('ignores a word that replaces only ignored words', () => {
		const doc = setIgnore(makeDoc(), 1, 2, true)
		expect(retext(doc, 1, 2, 'kennel').words[1]).toEqual({ ...word('kennel', 0.2, 0.6), ignore: true })
	})

	it('does not spread ignore when a counted word next to a stretch is fixed', () => {
		const doc = setIgnore(makeDoc(), 0, 2, true)
		const next = retext(doc, 2, 3, 'was')
		expect(next.words[2]).toEqual(word('was', 0.6, 0.8))
		expect(next.words.map((x) => x.ignore === true)).toEqual([true, true, false, false, false, false])
	})

	it('changes nothing in a frozen document', () => {
		const freeze = (x) => {
			if (x && typeof x === 'object') for (const v of Object.values(x)) freeze(v)
			return Object.freeze(x)
		}
		const doc = freeze(setIgnore(makeDoc(), 1, 2, true))
		const copy = structuredClone(doc)
		retext(doc, 0, 4, 'the old kettle boils')
		respeak(doc, 0, 2, 'speaker_3')
		setIgnore(doc, 0, 6, false)
		mergeSpeakers(doc, 'speaker_1', 'speaker_2')
		addSpeaker(doc)
		setIdentity(doc, 'speaker_1', { entityId: 2, name: 'Imogen' })
		setNote(doc, 'x')
		setComplete(doc, true)
		expect(doc).toEqual(copy)
	})

	it('inserts into an empty document at zero', () => {
		const empty = { ...makeDoc(), words: [] }
		expect(retext(empty, 0, 0, 'hello').words).toEqual([word('hello', 0, 0, 'unassigned')])
	})

	it('stays in time order when the next word starts before the replaced one ends', () => {
		const doc = makeDoc()
		doc.words[4] = word('again', 1.0, 1.9, 'speaker_2')
		const next = retext(doc, 3, 4, 'boiling over now')
		expectOrdered(next)
		expect(next.words[5].start).toBeLessThanOrEqual(1.0)
	})

	it('refuses a range outside the words', () => {
		expect(() => retext(makeDoc(), 4, 2, 'x')).toThrow(/range/)
		expect(() => retext(makeDoc(), 0, 7, 'x')).toThrow(/range/)
	})

	it('keeps the word count and time order over random edits', () => {
		let seed = 42
		const rand = () => {
			seed = (seed * 1103515245 + 12345) % 2147483648
			return seed / 2147483648
		}
		const pick = (list) => list[Math.floor(rand() * list.length)]
		const vocab = ['the', 'kettle', 'is', 'boiling', 'again', 'pot', 'oh', 'well', 'and', '...']
		// Zero gaps, zero-length words, words running past the next start, and ignored stretches.
		const randomDoc = () => {
			let t = 0
			const words = Array.from({ length: 1 + Math.floor(rand() * 12) }, () => {
				t += pick([0, 0, 0.1, 0.3])
				const x = word(pick(vocab), t, t + pick([0, 0, 0.2, 0.9]), pick(['speaker_1', 'speaker_2', 'unassigned']))
				return rand() < 0.3 ? { ...x, ignore: true } : x
			})
			return { ...makeDoc(), words }
		}
		let current = randomDoc()
		for (let round = 0; round < 2000; round++) {
			const n = current.words.length
			const from = Math.floor(rand() * (n + 1))
			const to = from + Math.floor(rand() * (n - from + 1))
			const old = current.words.slice(from, to)
			// Typed words never share a token with the range, so the kept words are exactly those carried over.
			const fresh = vocab.filter((v) => !old.some((x) => x.w === v))
			const toks = []
			for (const x of old) {
				if (rand() < 0.5) toks.push(x.w)
				if (fresh.length && rand() < 0.3) toks.push(pick(fresh))
			}
			if (fresh.length && rand() < 0.3) toks.unshift(pick(fresh))
			const next = retext(current, from, to, toks.join(' '))
			expect(next.words).toHaveLength(n - (to - from) + toks.length)
			expectOrdered(next)
			expect(texts(next).slice(from, from + toks.length)).toEqual(toks)
			expect(next.words.slice(0, from)).toEqual(current.words.slice(0, from))
			expect(next.words.slice(from + toks.length)).toEqual(current.words.slice(to))
			for (const x of next.words.slice(from, from + toks.length)) {
				if (fresh.includes(x.w)) continue
				expect(old.some((o) => o.w === x.w && o.start === x.start && o.end === x.end)).toBe(true)
			}
			expect(() => validate(next)).not.toThrow()
			current = next.words.length > 30 || next.words.length === 0 ? randomDoc() : next
		}
	})
})

describe('respeak', () => {
	it('moves words to a listed speaker', () => {
		const next = respeak(makeDoc(), 0, 2, 'speaker_2')
		expect(next.words.map((x) => x.speaker)).toEqual([
			'speaker_2',
			'speaker_2',
			'speaker_1',
			'speaker_1',
			'speaker_2',
			'speaker_2',
		])
		expect(next.speakers).toHaveLength(2)
	})

	it('adds a new speaker to the list', () => {
		const next = respeak(makeDoc(), 2, 3, 'speaker_3')
		expect(next.words[2].speaker).toBe('speaker_3')
		expect(next.speakers.at(-1)).toEqual({ speaker: 'speaker_3', entityId: null, name: null })
	})

	it('can move words to unassigned without listing it', () => {
		const next = respeak(makeDoc(), 0, 1, 'unassigned')
		expect(next.words[0].speaker).toBe('unassigned')
		expect(next.speakers.map((s) => s.speaker)).toEqual(['speaker_1', 'speaker_2'])
	})

	it('returns the document unchanged for an empty range', () => {
		const doc = makeDoc()
		expect(respeak(doc, 2, 2, 'speaker_4')).toBe(doc)
	})

	it('refuses an unknown speaker id', () => {
		expect(() => respeak(makeDoc(), 0, 1, 'speaker_9')).toThrow(/speaker/)
		expect(() => respeak(makeDoc(), 0, 1, 'Rowan')).toThrow(/speaker/)
	})
})

describe('setIgnore', () => {
	it('sets and clears the flag on a range', () => {
		const on = setIgnore(makeDoc(), 1, 3, true)
		expect(on.words.map((x) => x.ignore === true)).toEqual([false, true, true, false, false, false])
		const off = setIgnore(on, 2, 3, false)
		expect(off.words.map((x) => x.ignore === true)).toEqual([false, true, false, false, false, false])
		expect('ignore' in off.words[2]).toBe(false)
	})
})

describe('speakers', () => {
	it('merges one speaker into another', () => {
		const next = mergeSpeakers(makeDoc(), 'speaker_2', 'speaker_1')
		expect(new Set(next.words.map((x) => x.speaker))).toEqual(new Set(['speaker_1']))
		expect(next.speakers).toEqual([{ speaker: 'speaker_1', entityId: 7, name: 'Rowan' }])
	})

	it('keeps the identity of the speaker merged into when it has one', () => {
		const doc = setIdentity(makeDoc(), 'speaker_1', { entityId: 3, name: 'Imogen' })
		expect(mergeSpeakers(doc, 'speaker_2', 'speaker_1').speakers).toEqual([
			{ speaker: 'speaker_1', entityId: 3, name: 'Imogen' },
		])
		expect(mergeSpeakers(makeDoc(), 'speaker_1', 'speaker_2').speakers).toEqual([
			{ speaker: 'speaker_2', entityId: 7, name: 'Rowan' },
		])
	})

	it('refuses to merge a speaker into itself or an unlisted one', () => {
		expect(() => mergeSpeakers(makeDoc(), 'speaker_1', 'speaker_1')).toThrow()
		expect(() => mergeSpeakers(makeDoc(), 'speaker_1', 'speaker_4')).toThrow(/speaker_4/)
	})

	it('adds the lowest free number', () => {
		const doc = mergeSpeakers(addSpeaker(makeDoc()), 'speaker_1', 'speaker_3')
		expect(doc.speakers.map((s) => s.speaker)).toEqual(['speaker_2', 'speaker_3'])
		expect(addSpeaker(doc).speakers.map((s) => s.speaker)).toEqual(['speaker_1', 'speaker_2', 'speaker_3'])
	})

	it('refuses a ninth speaker', () => {
		let doc = makeDoc()
		for (let i = 0; i < 6; i++) doc = addSpeaker(doc)
		expect(doc.speakers).toHaveLength(8)
		expect(() => addSpeaker(doc)).toThrow(/8/)
	})

	it('sets who a speaker is', () => {
		const next = setIdentity(makeDoc(), 'speaker_1', { entityId: 3, name: 'Imogen' })
		expect(next.speakers[0]).toEqual({ speaker: 'speaker_1', entityId: 3, name: 'Imogen' })
		expect(() => setIdentity(makeDoc(), 'speaker_5', { entityId: null, name: null })).toThrow(/speaker_5/)
	})

	it('defaults missing identity fields to null and refuses wrong types', () => {
		expect(setIdentity(makeDoc(), 'speaker_2', { name: 'Rowan' }).speakers[1]).toEqual({
			speaker: 'speaker_2',
			entityId: null,
			name: 'Rowan',
		})
		expect(setIdentity(makeDoc(), 'speaker_2').speakers[1]).toEqual({
			speaker: 'speaker_2',
			entityId: null,
			name: null,
		})
		expect(() => setIdentity(makeDoc(), 'speaker_1', { entityId: '3' })).toThrow(/person id/)
		expect(() => setIdentity(makeDoc(), 'speaker_1', { name: 4 })).toThrow(/name/)
	})
})

describe('note and complete', () => {
	it('sets each without touching the words', () => {
		const doc = makeDoc()
		const next = setComplete(setNote(doc, 'Hum under the second half.'), true)
		expect(next).toMatchObject({ note: 'Hum under the second half.', complete: true, words: doc.words })
		expect(doc).toMatchObject({ note: '', complete: false })
	})
})
