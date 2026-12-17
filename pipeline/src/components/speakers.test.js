import { describe, expect, it } from 'vitest'
import { findSpeakers } from './speakers.js'

const seg = (speaker, start, end) => ({ speaker, start, end })

function fakeEngine(diarized) {
	const calls = []
	return {
		calls,
		diarize: async (path, options) => {
			calls.push({ route: 'diarize', path, options })
			return diarized[path]
		},
		split: async (path, timeline, outDir) => {
			calls.push({ route: 'split', path, timeline, outDir })
			const names = [...new Set(timeline.map((s) => s.speaker))]
			return { tracks: Object.fromEntries(names.map((n) => [n, `${outDir}/${n}.wav`])) }
		},
	}
}

const probe = (layout) => ({
	sha256: 'abc',
	layout,
	files: {
		mix: 'audio/abc/mix.wav',
		channels: layout === 'split' ? ['audio/abc/ch1.wav', 'audio/abc/ch2.wav'] : [],
	},
})

const result = (timeline, speakers, { dropped = [], overlaps = [], duration = 60 } = {}) => ({
	timeline,
	speakers,
	dropped,
	overlaps,
	duration,
})

describe('mono and mixed', () => {
	it('one speaker is kind A and the mix is the track', async () => {
		const engine = fakeEngine({
			'audio/abc/mix.wav': result([seg('speaker_1', 0, 9)], [{ id: 'speaker_1', seconds: 9, share: 1 }], {
				dropped: [{ seconds: 1, segments: [{ start: 10, end: 11 }] }],
			}),
		})
		const found = await findSpeakers(probe('mono'), { engine, maxSpeakers: 3, exact: 1 })
		expect(found.kind).toBe('A')
		expect(found.tracks).toEqual({ speaker_1: 'audio/abc/mix.wav' })
		expect(found.mix).toBe('audio/abc/mix.wav')
		expect(found.dropped).toEqual([{ seconds: 1, segments: [{ start: 10, end: 11 }] }])
		expect(found.duration).toBe(60)
		expect(engine.calls).toEqual([
			{ route: 'diarize', path: 'audio/abc/mix.wav', options: { maxSpeakers: 3, exact: 1 } },
		])
	})

	it('several speakers is kind B and the mix is split', async () => {
		const timeline = [seg('speaker_1', 0, 4), seg('speaker_2', 3, 8)]
		const overlaps = [{ start: 3, end: 4, speakers: ['speaker_1', 'speaker_2'] }]
		const engine = fakeEngine({
			'audio/abc/mix.wav': result(
				timeline,
				[
					{ id: 'speaker_1', seconds: 4, share: 0.44 },
					{ id: 'speaker_2', seconds: 5, share: 0.56 },
				],
				{ overlaps },
			),
		})
		const found = await findSpeakers(probe('mixed'), { engine })
		expect(found.kind).toBe('B')
		expect(found.timeline).toEqual(timeline)
		expect(found.overlaps).toEqual(overlaps)
		expect(found.tracks).toEqual({
			speaker_1: 'audio/abc/tracks/speaker_1.wav',
			speaker_2: 'audio/abc/tracks/speaker_2.wav',
		})
		expect(engine.calls[1]).toEqual({ route: 'split', path: 'audio/abc/mix.wav', timeline, outDir: 'audio/abc/tracks' })
		expect(engine.calls).toHaveLength(2)
	})
})

describe('split', () => {
	it('one speaker per channel: channels are the tracks, renumbered by first appearance', async () => {
		const engine = fakeEngine({
			'audio/abc/ch1.wav': result([seg('speaker_1', 2, 6)], [{ id: 'speaker_1', seconds: 4, share: 1 }], {
				duration: 30,
			}),
			'audio/abc/ch2.wav': result(
				[seg('speaker_1', 0, 3), seg('speaker_1', 7, 9)],
				[{ id: 'speaker_1', seconds: 5, share: 1 }],
				{ duration: 31, dropped: [{ seconds: 0.5, segments: [{ start: 20, end: 20.5 }] }] },
			),
		})
		const found = await findSpeakers(probe('split'), { engine, exact: 2 })
		expect(found.kind).toBe('C')
		expect(found.tracks).toEqual({ speaker_1: 'audio/abc/ch2.wav', speaker_2: 'audio/abc/ch1.wav' })
		expect(found.timeline).toEqual([seg('speaker_1', 0, 3), seg('speaker_2', 2, 6), seg('speaker_1', 7, 9)])
		expect(found.overlaps).toEqual([{ start: 2, end: 3, speakers: ['speaker_1', 'speaker_2'] }])
		expect(found.speakers).toEqual([
			{ id: 'speaker_1', seconds: 5, share: 0.53 },
			{ id: 'speaker_2', seconds: 4, share: 0.42 },
		])
		expect(found.dropped).toEqual([{ seconds: 0.5, segments: [{ start: 20, end: 20.5 }] }])
		expect(found.duration).toBe(31)
		expect(found.mix).toBe('audio/abc/mix.wav')
		expect(engine.calls).toEqual([
			{ route: 'diarize', path: 'audio/abc/ch1.wav', options: { maxSpeakers: 3 } },
			{ route: 'diarize', path: 'audio/abc/ch2.wav', options: { maxSpeakers: 3 } },
		])
	})

	it('a channel with two speakers is split with the recording-wide names', async () => {
		const engine = fakeEngine({
			'audio/abc/ch1.wav': result(
				[seg('speaker_1', 1, 5), seg('speaker_2', 6, 10)],
				[
					{ id: 'speaker_1', seconds: 4, share: 0.5 },
					{ id: 'speaker_2', seconds: 4, share: 0.5 },
				],
			),
			'audio/abc/ch2.wav': result([seg('speaker_1', 0, 2)], [{ id: 'speaker_1', seconds: 2, share: 1 }]),
		})
		const found = await findSpeakers(probe('split'), { engine })
		expect(found.timeline).toEqual([seg('speaker_1', 0, 2), seg('speaker_2', 1, 5), seg('speaker_3', 6, 10)])
		expect(found.speakers.map((s) => s.id)).toEqual(['speaker_1', 'speaker_2', 'speaker_3'])
		expect(found.overlaps).toEqual([{ start: 1, end: 2, speakers: ['speaker_1', 'speaker_2'] }])
		expect(engine.calls[2]).toEqual({
			route: 'split',
			path: 'audio/abc/ch1.wav',
			timeline: [seg('speaker_2', 1, 5), seg('speaker_3', 6, 10)],
			outDir: 'audio/abc/tracks',
		})
		expect(found.tracks).toEqual({
			speaker_1: 'audio/abc/ch2.wav',
			speaker_2: 'audio/abc/tracks/speaker_2.wav',
			speaker_3: 'audio/abc/tracks/speaker_3.wav',
		})
	})

	const crowded = () =>
		fakeEngine({
			'audio/abc/ch1.wav': result(
				[seg('speaker_1', 0, 30), seg('speaker_2', 31, 51), seg('speaker_3', 52, 68)],
				[
					{ id: 'speaker_1', seconds: 30, share: 0.45 },
					{ id: 'speaker_2', seconds: 20, share: 0.3 },
					{ id: 'speaker_3', seconds: 16, share: 0.24 },
				],
			),
			'audio/abc/ch2.wav': result(
				[seg('speaker_1', 5, 45), seg('speaker_2', 50, 70)],
				[
					{ id: 'speaker_1', seconds: 40, share: 0.67 },
					{ id: 'speaker_2', seconds: 20, share: 0.33 },
				],
			),
		})

	it('over four, the least talkative is dropped and reported', async () => {
		const engine = crowded()
		const found = await findSpeakers(probe('split'), { engine })
		expect(found.speakers).toEqual([
			{ id: 'speaker_1', seconds: 30, share: 0.24 },
			{ id: 'speaker_2', seconds: 40, share: 0.32 },
			{ id: 'speaker_3', seconds: 20, share: 0.16 },
			{ id: 'speaker_4', seconds: 20, share: 0.16 },
		])
		expect(found.dropped).toEqual([{ seconds: 16, segments: [{ start: 52, end: 68 }] }])
		expect(found.timeline.map((s) => s.speaker)).toEqual(['speaker_1', 'speaker_2', 'speaker_3', 'speaker_4'])
		const splits = engine.calls.filter((c) => c.route === 'split')
		expect(splits.map((c) => c.timeline)).toEqual([
			[seg('speaker_1', 0, 30), seg('speaker_3', 31, 51)],
			[seg('speaker_2', 5, 45), seg('speaker_4', 50, 70)],
		])
		expect(Object.keys(found.tracks)).toEqual(['speaker_1', 'speaker_2', 'speaker_3', 'speaker_4'])
	})

	it('maxSpeakers and exact set the total kept across channels', async () => {
		const capped = await findSpeakers(probe('split'), { engine: crowded(), maxSpeakers: 2 })
		expect(capped.speakers.map((s) => s.seconds)).toEqual([30, 40])
		expect(capped.dropped.map((d) => d.seconds)).toEqual([20, 20, 16])
		expect(capped.tracks).toEqual({
			speaker_1: 'audio/abc/tracks/speaker_1.wav',
			speaker_2: 'audio/abc/tracks/speaker_2.wav',
		})

		const exact = await findSpeakers(probe('split'), { engine: crowded(), maxSpeakers: 1, exact: 3 })
		expect(exact.speakers).toHaveLength(3)
	})
})

describe('the recording length', () => {
	it('goes with every diarize and split call, so the engine client can wait long enough', async () => {
		const lengths = []
		const two = result(
			[seg('speaker_1', 0, 4), seg('speaker_2', 5, 8)],
			[
				{ id: 'speaker_1', seconds: 4, share: 0.57 },
				{ id: 'speaker_2', seconds: 3, share: 0.43 },
			],
		)
		const engine = {
			diarize: async (path, _options, seconds) => {
				lengths.push(['diarize', path, seconds])
				return two
			},
			split: async (path, _timeline, outDir, seconds) => {
				lengths.push(['split', path, seconds])
				return { tracks: { speaker_1: `${outDir}/speaker_1.wav`, speaker_2: `${outDir}/speaker_2.wav` } }
			},
		}
		await findSpeakers({ ...probe('mixed'), duration: 3600 }, { engine })
		await findSpeakers({ ...probe('split'), duration: 1800 }, { engine })
		expect(lengths).toEqual([
			['diarize', 'audio/abc/mix.wav', 3600],
			['split', 'audio/abc/mix.wav', 3600],
			['diarize', 'audio/abc/ch1.wav', 1800],
			['diarize', 'audio/abc/ch2.wav', 1800],
			['split', 'audio/abc/ch1.wav', 1800],
			['split', 'audio/abc/ch2.wav', 1800],
		])
	})
})
