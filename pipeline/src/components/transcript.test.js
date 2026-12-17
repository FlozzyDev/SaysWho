import { describe, expect, it } from 'vitest'
import { arbitrate } from '../arbiter.js'
import { assign } from '../assign.js'
import { fuse } from '../fuse.js'
import { scrub } from '../hallucinations.js'
import { restore } from '../survivor.js'
import { fusion } from './fusion.js'
import { mixAssign } from './mixAssign.js'

const said = (text, start, p = 0.9, step = 0.4) =>
	text.split(' ').map((w, i) => ({ w, start: start + i * step, end: start + i * step + 0.3, p }))

function fakeEngine(byPath, failOn) {
	const calls = []
	return {
		calls,
		transcribe: async (path) => {
			calls.push(path)
			if (path === failOn) throw new Error('out of memory')
			return { words: byPath[path], text: '' }
		},
	}
}

const twoSpeakers = {
	kind: 'B',
	timeline: [
		{ speaker: 'speaker_1', start: 12, end: 15 },
		{ speaker: 'speaker_2', start: 16, end: 20 },
	],
	overlaps: [],
	dropped: [],
	tracks: { speaker_1: 't/speaker_1.wav', speaker_2: 't/speaker_2.wav' },
	mix: 'mix.wav',
}

const audio = {
	't/speaker_1.wav': [...said('the river runs north', 12), ...said('um', 16.05, 0.2)],
	't/speaker_2.wav': [
		...said('river runs north', 12.45, 0.5),
		...said('we packed the tent', 16),
		...said('you', 19.5, 0.9),
	],
	'mix.wav': [...said('the river runs north', 12), ...said('we packed a tent tonight', 16)],
}

describe('fusion', () => {
	it('transcribes every track, then the mix, one call each', async () => {
		const engine = fakeEngine(audio)
		const out = await fusion(twoSpeakers, { engine })
		expect(engine.calls).toEqual(['t/speaker_1.wav', 't/speaker_2.wav', 'mix.wav'])
		expect(out.passes).toBe(3)
	})

	it('runs assign, fuse, arbitrate, restore and scrub, keeping every edit in order', async () => {
		const out = await fusion(twoSpeakers, { engine: fakeEngine(audio) })

		const tracks = [
			...audio['t/speaker_1.wav'].map((w) => ({ ...w, speaker: 'speaker_1' })),
			...audio['t/speaker_2.wav'].map((w) => ({ ...w, speaker: 'speaker_2' })),
		]
		const a = assign(audio['mix.wav'], twoSpeakers.timeline, { overlaps: [], dropped: [] })
		const f = fuse(tracks, a.words, { overlaps: [] })
		const r = arbitrate(f.words, twoSpeakers.timeline, { overlaps: [] })
		const s = restore(r.words, f.universe)
		const c = scrub(s.words)

		expect(out.words).toEqual(c.words)
		expect(out.edits).toEqual([...a.edits, ...f.edits, ...r.edits, ...s.edits, ...c.edits])
		expect(out.edits.map((e) => `${e.stage} ${e.w}`)).toEqual([
			'fuse um',
			'arbiter river',
			'arbiter runs',
			'arbiter north',
			'survivor tonight',
			'scrub you',
		])
		expect(out.words.map((w) => `${w.w}:${w.speaker.at(-1)}`).join(' ')).toBe(
			'the:1 river:1 runs:1 north:1 we:2 packed:2 the:2 tent:2 tonight:2',
		)
	})

	it('reports a track that fails to transcribe and stops', async () => {
		const engine = fakeEngine(audio, 't/speaker_2.wav')
		await expect(fusion(twoSpeakers, { engine })).rejects.toThrow(/speaker_2.*out of memory/)
		expect(engine.calls).toEqual(['t/speaker_1.wav', 't/speaker_2.wav'])
	})

	it('kind A: one pass on the mix, every word speaker_1, scrub only', async () => {
		const found = {
			kind: 'A',
			timeline: [],
			overlaps: [],
			dropped: [],
			tracks: { speaker_1: 'mix.wav' },
			mix: 'mix.wav',
		}
		const engine = fakeEngine({ 'mix.wav': [...said('notes for the morning', 1), ...said('you', 3)] })
		const out = await fusion(found, { engine })
		expect(engine.calls).toEqual(['mix.wav'])
		expect(out.passes).toBe(1)
		expect(out.words.map((w) => w.w)).toEqual(['notes', 'for', 'the', 'morning'])
		expect(new Set(out.words.map((w) => w.speaker))).toEqual(new Set(['speaker_1']))
		expect(out.edits).toEqual([
			{ stage: 'scrub', action: 'drop', w: 'you', start: 3, speaker: 'speaker_1', reason: 'trailing-you' },
		])
	})
})

describe('mixAssign', () => {
	const found = { ...twoSpeakers, timeline: [{ speaker: 'speaker_1', start: 10, end: 30 }] }

	it('one pass on the mix, then assign, arbitrate and scrub', async () => {
		const mix = [...said('pass the salt please', 12), ...said('you', 25)]
		const engine = fakeEngine({ 'mix.wav': mix })
		const out = await mixAssign(found, { engine })
		expect(engine.calls).toEqual(['mix.wav'])
		expect(out.passes).toBe(1)

		const a = assign(mix, found.timeline, { overlaps: [], dropped: [] })
		const r = arbitrate(a.words, found.timeline, { overlaps: [] })
		const c = scrub(r.words)
		expect(out.words).toEqual(c.words)
		expect(out.edits).toEqual([...a.edits, ...r.edits, ...c.edits])
		expect(out.words.every((w) => w.speaker === 'speaker_1')).toBe(true)
	})

	it('drops a decode loop through the arbiter repeat rule', async () => {
		const mix = [...said('turn left here', 12, 0.95), ...said('turn left here', 13.3, 0.1)]
		const out = await mixAssign(found, { engine: fakeEngine({ 'mix.wav': mix }) })
		expect(out.words.map((w) => w.w)).toEqual(['turn', 'left', 'here'])
		expect(out.edits.filter((e) => e.stage === 'arbiter' && e.action === 'drop')).toHaveLength(3)
	})
})

describe('the recording length', () => {
	it('goes with every transcribe call of both methods', async () => {
		const lengths = []
		const engine = {
			transcribe: async (path, seconds) => {
				lengths.push([path, seconds])
				return { words: audio[path], text: '' }
			},
		}
		const found = { ...twoSpeakers, duration: 3600 }
		await fusion(found, { engine })
		await mixAssign(found, { engine })
		await fusion({ ...found, kind: 'A', tracks: { speaker_1: 'mix.wav' } }, { engine })
		expect(lengths).toEqual([
			['t/speaker_1.wav', 3600],
			['t/speaker_2.wav', 3600],
			['mix.wav', 3600],
			['mix.wav', 3600],
			['mix.wav', 3600],
		])
	})
})
