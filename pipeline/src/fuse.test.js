import { describe, expect, it } from 'vitest'
import { assign, WORD_LAG_S } from './assign.js'
import { fuse } from './fuse.js'
import { normTok } from './lex.js'

const w = (word, start, speaker = 'speaker_1', p = 0.9, end = start + 0.3) => ({ w: word, start, end, p, speaker })
const count = (res, token) => res.words.filter((x) => normTok(x.w) === token).length
const find = (res, token) => res.words.find((x) => normTok(x.w) === token)
const reasons = (res, action) => res.edits.filter((e) => e.action === action).map((e) => e.reason)

// A second track speaking far away, so the repeat rule (which needs more than one track) runs.
const elsewhere = [w('meanwhile', 80, 'speaker_2')]

const phraseTwice = (gap = 0.2) => [
	w('moved', 30, 'speaker_1', 0.9),
	w('out', 30.3, 'speaker_1', 0.9),
	w('moved', 30.6 + gap, 'speaker_1', 0.9),
	w('out', 30.9 + gap, 'speaker_1', 0.9),
]
const phraseInMix = (times) => times.flatMap((t) => [w('moved', t), w('out', t + 0.3)])

// Each drop edit names a word that is in the input and not in the output; each add names a mix word now in the output.
function expectHonestEdits(res, trackWords, mixWords) {
	const same = (e) => (x) => x.w === e.w && x.start === e.start && x.speaker === e.speaker
	for (const e of res.edits) {
		expect(e.stage).toBe('fuse')
		if (e.action === 'drop') {
			expect([...trackWords, ...mixWords].some(same(e))).toBe(true)
			expect(res.words.some(same(e))).toBe(false)
		} else {
			expect(e.action).toBe('add')
			expect(mixWords.some(same(e))).toBe(true)
			expect(trackWords.some(same(e))).toBe(false)
			expect(res.words.some(same(e))).toBe(true)
		}
	}
}

describe('fuse: happy path', () => {
	it('keeps one copy of each word both sides heard, and returns the universe', () => {
		const tracks = [w('good', 12), w('morning', 12.3), w('right', 14, 'speaker_2')]
		const mix = [w('good', 12), w('morning', 12.3), w('right', 14, 'speaker_2')]
		const res = fuse(tracks, mix)
		expect(res.words.map((x) => x.w)).toEqual(['good', 'morning', 'right'])
		expect(res.edits).toEqual([])
		expect(res.universe).toHaveLength(6)
	})

	it('gives the same result for the same input', () => {
		const tracks = [w('the', 30, 'speaker_1', 0.6), w('garden', 30.3), w('absolutely', 30, 'speaker_2', 0.99, 30.6)]
		const mix = [w('the', 30), w('garden', 30.3)]
		expect(JSON.stringify(fuse(tracks, mix))).toBe(JSON.stringify(fuse(tracks, mix)))
	})

	it('keeps every track and mix word in the universe, unchanged, dropped ones included', () => {
		const tracks = [w('um', 30, 'speaker_1', 0.4, 30.4), w('absolutely', 30, 'speaker_2', 0.99, 30.6)]
		const mix = [w('Absolutely.', 30, 'speaker_2'), w('perhaps', 50, 'speaker_2', 0.5)]
		const res = fuse(tracks, mix)
		expect(count(res, 'um')).toBe(0)
		expect(res.universe.map((x) => x.w).sort()).toEqual(['Absolutely.', 'absolutely', 'perhaps', 'um'])
	})
})

describe('fuse: track words the mix did not confirm', () => {
	it('keeps a confident track word with no mix partner', () => {
		const res = fuse([w('budget', 30, 'speaker_1', 0.6)], [])
		expect(count(res, 'budget')).toBe(1)
	})

	it('drops a low-p word overlapped by a higher-p word on another track', () => {
		const tracks = [w('um', 30, 'speaker_1', 0.4, 30.4), w('absolutely', 30, 'speaker_2', 0.99, 30.6)]
		const res = fuse(tracks, [])
		expect(count(res, 'um')).toBe(0)
		expect(res.edits).toEqual([
			{ stage: 'fuse', action: 'drop', w: 'um', start: 30, speaker: 'speaker_1', reason: 'ghost of another track' },
		])
	})

	it('keeps the same ghost inside the opening window', () => {
		const tracks = [w('um', 4, 'speaker_1', 0.4, 4.4), w('absolutely', 4, 'speaker_2', 0.99, 4.6)]
		expect(count(fuse(tracks, []), 'um')).toBe(1)
	})

	it('keeps a low-p word when the overlapping word is on its own track', () => {
		const tracks = [w('um', 30, 'speaker_1', 0.4, 30.4), w('absolutely', 30.1, 'speaker_1', 0.99, 30.6)]
		expect(count(fuse(tracks, []), 'um')).toBe(1)
	})
})

describe('fuse: repeats within one track', () => {
	it('drops the extra copy when the mix heard the phrase once', () => {
		const tracks = [...phraseTwice(), ...elsewhere]
		const res = fuse(tracks, phraseInMix([30]))
		expect(count(res, 'moved')).toBe(1)
		expect(reasons(res, 'drop')).toEqual(['repeat the mix did not hear', 'repeat the mix did not hear'])
	})

	it('keeps both copies when the mix heard the phrase twice', () => {
		const res = fuse([...phraseTwice(), ...elsewhere], phraseInMix([30, 30.8]))
		expect(count(res, 'moved')).toBe(2)
		expect(res.edits).toEqual([])
	})

	it('keeps both copies when the mix heard the phrase twice, even if one copy looks looped', () => {
		const tracks = [...phraseTwice(), ...elsewhere]
		tracks[3] = w('out', 34.5)
		const res = fuse(tracks, phraseInMix([30, 30.8]))
		expect(count(res, 'moved')).toBe(2)
	})

	it('keeps both clean copies when the mix has no copy', () => {
		const res = fuse([...phraseTwice(), ...elsewhere], [w('okay', 50, 'speaker_2')])
		expect(count(res, 'moved')).toBe(2)
	})

	it('drops the copy with a broken inner gap when the mix has no copy', () => {
		const tracks = [...phraseTwice(), ...elsewhere]
		tracks[3] = w('out', 34.5)
		const res = fuse(tracks, [])
		expect(res.words.filter((x) => x.speaker === 'speaker_1').map((x) => x.start)).toEqual([30, 30.3])
	})

	it('counts only mix copies seated on the same speaker', () => {
		const loop = [w('you', 30), w('know', 30.3), w('you', 30.6), w('know', 30.9)]
		const other = [w('you', 31.5, 'speaker_2'), w('know', 31.8, 'speaker_2')]
		const mix = [w('you', 30), w('know', 30.3), ...other]
		const res = fuse([...loop, ...other], mix)
		expect(res.words.filter((x) => x.speaker === 'speaker_1').map((x) => x.start)).toEqual([30, 30.3])
		expect(res.words.filter((x) => x.speaker === 'speaker_2')).toHaveLength(2)
	})

	it('keeps both copies of an opening greeting', () => {
		const tracks = [w('hello', 1), w('hello', 1.5), ...elsewhere]
		expect(count(fuse(tracks, [w('hello', 1)]), 'hello')).toBe(2)
	})

	it('keeps both copies of a greeting that opens its track after the opening window', () => {
		const tracks = [w('hello', 20), w('hello', 20.5), ...elsewhere]
		expect(count(fuse(tracks, [w('hello', 20)]), 'hello')).toBe(2)
	})
})

describe('fuse: punctuation and capitals from the mix', () => {
	it('does not add a full stop after the track comma', () => {
		const res = fuse([w('sir,', 30)], [w('sir.', 30)])
		expect(find(res, 'sir').w).toBe('sir,')
	})

	it('adds the mix full stop and capital to a bare track word', () => {
		const res = fuse([w('hello', 30)], [w('Hello.', 30)])
		expect(find(res, 'hello').w).toBe('Hello.')
	})

	it('takes nothing from a mix word that only weakly resembles the track word', () => {
		const res = fuse([w('plan', 30)], [w('Blob.', 30)])
		expect(res.words.map((x) => x.w)).toEqual(['plan'])
	})
})

describe('fuse: mix-only words', () => {
	it('drops a mix-only word a track word already covers', () => {
		const res = fuse(
			[w('house', 30, 'speaker_1', 0.9, 30.4)],
			[w('house', 30, 'speaker_1', 0.9, 30.4), w('sold', 30.5)],
		)
		expect(count(res, 'sold')).toBe(0)
		expect(reasons(res, 'drop')).toEqual(['mix-only word covered by a track'])
	})

	it('adds a covered mix-only word inside an overlap region', () => {
		const tracks = [w('house', 30, 'speaker_1', 0.9, 30.4)]
		const mix = [w('house', 30, 'speaker_1', 0.9, 30.4), w('sold', 30.5, 'speaker_2')]
		const res = fuse(tracks, mix, { overlaps: [{ start: 30, end: 31 }] })
		expect(find(res, 'sold').speaker).toBe('speaker_2')
		expect(reasons(res, 'add')).toEqual(['mix-only word in an overlap'])
	})

	it('drops a low-p mix-only word in a hole', () => {
		const res = fuse([w('okay', 30)], [w('maybe', 50, 'speaker_2', 0.5)])
		expect(count(res, 'maybe')).toBe(0)
		expect(reasons(res, 'drop')).toEqual(['low p mix-only word'])
	})

	it('adds a low-p mix-only word in the opening window', () => {
		const res = fuse([w('hi', 1)], [w('Northwind', 4, 'speaker_2', 0.5)])
		expect(count(res, 'northwind')).toBe(1)
	})

	it('adds a covered mix-only word in the opening window', () => {
		const res = fuse([w('house', 4, 'speaker_1', 0.9, 4.4)], [w('house', 4, 'speaker_1', 0.9, 4.4), w('sold', 4.5)])
		expect(reasons(res, 'add')).toEqual(['mix-only word in the opening'])
	})

	it('adds a run of four low-p mix-only words as a phrase', () => {
		const run = [w('this', 30, 'speaker_2', 0.55), w('is', 30.35, 'speaker_2', 0.5)]
		run.push(w('mara', 30.65, 'speaker_2', 0.6), w('quill', 30.95, 'speaker_2', 0.5))
		const res = fuse([w('okay', 60)], run)
		expect(res.words.map((x) => x.w)).toEqual(['this', 'is', 'mara', 'quill', 'okay'])
		expect(reasons(res, 'add')).toEqual(Array(4).fill('low p run in a hole'))
	})

	it('keeps the speaker assign gave a rescued word, whatever speaker is on both sides', () => {
		const tracks = [w('one', 28, 'speaker_2'), w('two', 32, 'speaker_2')]
		const mix = [w('one', 28, 'speaker_2'), w('absolutely', 30, 'speaker_1'), w('two', 32, 'speaker_2')]
		const res = fuse(tracks, mix)
		expect(find(res, 'absolutely').speaker).toBe('speaker_1')
		expect(reasons(res, 'add')).toEqual(['mix-only word in a hole'])
	})
})

describe('fuse: overlap flag', () => {
	it('flags a track word whose mix partner was crosstalk, and only that one', () => {
		const tracks = [w('wait', 30), w('there', 30.3)]
		const mix = [{ ...w('wait', 30), overlap: true }, w('there', 30.3)]
		const res = fuse(tracks, mix)
		expect(res.words.map((x) => x.overlap)).toEqual([true, undefined])
	})

	it('keeps the track flag', () => {
		const res = fuse([{ ...w('wait', 30), overlap: true }], [])
		expect(res.words[0].overlap).toBe(true)
	})
})

describe('fuse: one track', () => {
	it('keeps every track word, punctuated, and rescues mix-only words by the same rule', () => {
		const tracks = phraseTwice()
		const mix = [...phraseInMix([30]).slice(0, 1), w('out.', 30.3), w('finally', 40)]
		const res = fuse(tracks, mix)
		expect(res.words.map((x) => x.w)).toEqual(['moved', 'out.', 'moved', 'out', 'finally'])
		expect(res.edits).toEqual([
			{
				stage: 'fuse',
				action: 'add',
				w: 'finally',
				start: 40,
				speaker: 'speaker_1',
				reason: 'mix-only word in a hole',
			},
		])
	})
})

describe('fuse: three and four tracks', () => {
	it('drops a ghost on track 3 of a word spoken on track 1', () => {
		const tracks = [
			w('we', 29.5),
			w('absolutely', 30, 'speaker_1', 0.95, 30.4),
			w('agree', 30.4),
			w('absolute', 30.05, 'speaker_3', 0.3, 30.4),
			w('fine', 40, 'speaker_2'),
		]
		const mix = [
			w('we', 29.5),
			w('absolutely', 30, 'speaker_1', 0.9, 30.4),
			w('agree', 30.4),
			w('fine', 40, 'speaker_2'),
		]
		const res = fuse(tracks, mix)
		expect(res.words.map((x) => x.w)).toEqual(['we', 'absolutely', 'agree', 'fine'])
		expect(res.edits.map((e) => [e.w, e.speaker, e.reason])).toEqual([
			['absolute', 'speaker_3', 'ghost of another track'],
		])
		expectHonestEdits(res, tracks, mix)
	})

	it('resolves a repeat within track 4 and leaves the other tracks alone', () => {
		const loop = [w('see', 50, 'speaker_4'), w('you', 50.3, 'speaker_4'), w('there', 50.6, 'speaker_4')]
		const again = loop.map((x) => ({ ...x, start: x.start + 1, end: x.end + 1 }))
		const others = [w('right', 20, 'speaker_1'), w('okay', 30, 'speaker_2'), w('sure', 40, 'speaker_3')]
		const tracks = [...others, ...loop, ...again]
		const mix = [...others, ...loop]
		const res = fuse(tracks, mix)
		expect(res.words.map((x) => x.w)).toEqual(['right', 'okay', 'sure', 'see', 'you', 'there'])
		expect(res.words.filter((x) => x.speaker === 'speaker_4').map((x) => x.start)).toEqual([50, 50.3, 50.6])
		expect(res.edits.map((e) => [e.w, e.start])).toEqual([
			['see', 51],
			['you', 51.3],
			['there', 51.6],
		])
		expectHonestEdits(res, tracks, mix)
	})

	describe('with mix words given speakers by assign', () => {
		// Segments sit WORD_LAG_S after the words, as assign expects of Sortformer against Whisper.
		const span = (start, end) => ({ start: start + WORD_LAG_S, end: end + WORD_LAG_S })
		const timeline = [
			{ speaker: 'speaker_1', ...span(12, 14.5) },
			{ speaker: 'speaker_2', ...span(15, 20) },
			{ speaker: 'speaker_3', ...span(26, 29) },
			{ speaker: 'speaker_4', ...span(50, 52) },
		]
		const tracks = [
			w('first', 12),
			w('point', 12.3),
			w('second', 15, 'speaker_2'),
			w('point', 19.6, 'speaker_2'),
			w('third', 26, 'speaker_3'),
			w('point', 26.3, 'speaker_3'),
			w('fourth', 50, 'speaker_4'),
		]
		const holeWords = [w('indeed', 21), w('agreed', 24.7), w('unheard', 42)]
		const dropped = [{ seconds: 5, segments: [span(40, 45)] }]
		const bare = [...tracks, ...holeWords].map(({ speaker, ...rest }) => rest)
		const mix = assign(bare, timeline, { dropped }).words
		const res = fuse(tracks, mix)

		it('seats a mix-only word in the hole between speakers 2 and 3 on the nearer one', () => {
			expect(find(res, 'indeed').speaker).toBe('speaker_2')
			expect(find(res, 'agreed').speaker).toBe('speaker_3')
		})

		it('marks a mix-only word inside a dropped speaker segment unassigned', () => {
			expect(find(res, 'unheard').speaker).toBe('unassigned')
		})

		it('returns the words sorted by time', () => {
			const starts = res.words.map((x) => x.start)
			expect(starts).toEqual([...starts].sort((a, b) => a - b))
			expect(res.words).toHaveLength(tracks.length + holeWords.length)
		})

		it('logs an edit for each added word, and each one is honest', () => {
			expect(res.edits.map((e) => e.w)).toEqual(['indeed', 'agreed', 'unheard'])
			expectHonestEdits(res, tracks, mix)
		})
	})
})
