import { describe, expect, it } from 'vitest'
import { MAX_SECONDS, run } from './run.js'

const report = {
	sha256: 'abc123',
	container: 'wav',
	codec: 'pcm_s16le',
	channels: 1,
	sample_rate: 16000,
	duration: 12.5,
	layout: 'mono',
	reason: 'The file has one channel.',
	files: { mix: 'audio/abc123/mix.wav', channels: [] },
}

const found = {
	kind: 'B',
	speakers: [
		{ id: 'speaker_1', seconds: 4, share: 0.5 },
		{ id: 'speaker_2', seconds: 4, share: 0.5 },
	],
	timeline: [
		{ speaker: 'speaker_1', start: 0, end: 4 },
		{ speaker: 'speaker_2', start: 5, end: 9 },
	],
	overlaps: [],
	dropped: [],
	duration: 12.5,
	tracks: { speaker_1: 'audio/abc123/tracks/speaker_1.wav', speaker_2: 'audio/abc123/tracks/speaker_2.wav' },
	mix: 'audio/abc123/mix.wav',
}

const words = [
	{ w: 'the', start: 0.2, end: 0.4, p: 0.9, speaker: 'speaker_1' },
	{ w: 'kettle', start: 0.5, end: 0.9, p: 0.9, speaker: 'speaker_1' },
	{ w: 'boiled', start: 5.1, end: 5.5, p: 0.9, speaker: 'speaker_2' },
]
const edits = [{ stage: 'scrub', action: 'drop', w: 'you', start: 11, speaker: 'speaker_2', reason: 'blocklist' }]

const VOICES = { [found.tracks.speaker_1]: [1, 0, 0], [found.tracks.speaker_2]: [0, 1, 0] }

function setup(probeResult = report, voices = VOICES) {
	const log = []
	const engine = {
		probe: async (...args) => {
			log.push(['probe', ...args])
			return probeResult
		},
		embedded: [],
		async embed(path) {
			this.embedded.push(path)
			return { vector: voices[path], seconds: 4 }
		},
	}
	const parts = {
		speakers: {
			auto: async (probe, options) => {
				log.push(['speakers', probe, options])
				return found
			},
		},
		transcript: {
			fusion: async (f, options) => {
				log.push(['fusion', f, options])
				return { words, edits, passes: 3 }
			},
			mixAssign: async (f, options) => {
				log.push(['mixAssign', f, options])
				return { words, edits: [], passes: 1 }
			},
		},
	}
	const registry = { get: (stage, name) => parts[stage][name] }

	const ticks = [0, 40, 40, 2000, 2000, 7500]
	const now = () => 1000 + ticks.shift()
	return { log, engine, registry, now }
}

describe('run', () => {
	it('probes, finds speakers, then transcribes, passing each the right arguments', async () => {
		const { log, engine, registry, now } = setup()
		const config = { transcript: 'fusion', maxSpeakers: 3, force: 'mixed' }
		await run('inbox/kettle.wav', config, { engine, registry, now })
		expect(log).toEqual([
			['probe', 'inbox/kettle.wav', 'mixed'],
			['speakers', report, { engine, maxSpeakers: 3, exact: undefined }],
			['fusion', found, { engine }],
		])
	})

	it('picks the transcript component the config names', async () => {
		const { log, engine, registry, now } = setup()
		const out = await run('inbox/kettle.wav', { transcript: 'mixAssign', exact: 2 }, { engine, registry, now })
		expect(log.map((step) => step[0])).toEqual(['probe', 'speakers', 'mixAssign'])
		expect(log[1][2].exact).toBe(2)
		expect(out.passes).toBe(1)
	})

	it('builds the run object from the probe, the speakers and the transcript', async () => {
		const { engine, registry, now } = setup()
		const config = { transcript: 'fusion' }
		const out = await run('inbox/kettle.wav', config, { engine, registry, now })
		expect(out).toEqual({
			sha256: 'abc123',
			config,
			report,
			kind: 'B',
			speakers: found.speakers,
			timeline: found.timeline,
			overlaps: [],
			dropped: [],
			duration: 12.5,
			tracks: found.tracks,
			words,
			turns: [
				{ speaker: 'speaker_1', start: 0.2, end: 0.9, text: 'the kettle', words: words.slice(0, 2) },
				{ speaker: 'speaker_2', start: 5.1, end: 5.5, text: 'boiled', words: words.slice(2) },
			],
			edits,
			timings: { probe: 40, speakers: 1960, transcript: 5500 },
			passes: 3,
		})
	})

	it('refuses a file over the length limit before finding speakers', async () => {
		const { log, engine, registry, now } = setup({ ...report, duration: MAX_SECONDS + 0.5 })
		await expect(run('inbox/long.wav', { transcript: 'fusion' }, { engine, registry, now })).rejects.toThrow(
			'inbox/long.wav is 7201 s long; the limit is 7200 s',
		)
		expect(log.map((step) => step[0])).toEqual(['probe'])
	})

	it.each([null, undefined, 'N/A'])('refuses a file whose length is %j before finding speakers', async (duration) => {
		const { log, engine, registry, now } = setup({ ...report, duration })
		await expect(run('inbox/odd.aac', { transcript: 'fusion' }, { engine, registry, now })).rejects.toThrow(
			'inbox/odd.aac: length unknown; the limit is 7200 s',
		)
		expect(log.map((step) => step[0])).toEqual(['probe'])
	})

	it('accepts a file exactly at the limit', async () => {
		const { engine, registry, now } = setup({ ...report, duration: MAX_SECONDS })
		const out = await run('inbox/edge.wav', { transcript: 'fusion' }, { engine, registry, now })
		expect(out.kind).toBe('B')
	})

	it('folds a speaker whose voice is an earlier one into it before building turns', async () => {
		const same = { [found.tracks.speaker_1]: [1, 0, 0], [found.tracks.speaker_2]: [0.99, 0.05, 0] }
		const { engine, registry, now } = setup(report, same)
		const out = await run('inbox/kettle.wav', { transcript: 'fusion' }, { engine, registry, now })
		expect(out.speakers).toEqual([{ id: 'speaker_1', seconds: 8, share: 1 }])
		expect(out.timeline.map((s) => s.speaker)).toEqual(['speaker_1', 'speaker_1'])
		expect(out.tracks).toEqual({ speaker_1: found.tracks.speaker_1 })
		expect(out.turns.map((t) => [t.speaker, t.text])).toEqual([
			['speaker_1', 'the kettle'],
			['speaker_1', 'boiled'],
		])
		expect(out.edits).toEqual([
			...edits,
			{
				stage: 'merge',
				action: 'relabel',
				w: 'boiled',
				start: 5.1,
				speaker: 'speaker_1',
				reason: 'speaker_2 has the voice of speaker_1 (sim 1.00)',
			},
		])
	})

	it('fails on an unknown method before calling the engine', async () => {
		const { log, engine, now } = setup()
		await expect(run('inbox/kettle.wav', { transcript: 'guess' }, { engine, now })).rejects.toThrow(
			'unknown transcript "guess"; known: fusion, mixAssign',
		)
		expect(log).toEqual([])
	})
})

describe('run onStep', () => {
	const steps = async (bank) => {
		const { engine } = setup()
		const seen = []
		const parts = {
			speakers: { auto: async () => found },
			transcript: { fusion: async () => ({ words }) },
			identity: { bank: async () => ({ people: [], suggestions: [], samples: [] }) },
		}
		await run(
			'inbox/kettle.wav',
			{ transcript: 'fusion' },
			{ engine, registry: { get: (stage, name) => parts[stage][name] }, bank, onStep: (s) => seen.push(s) },
		)
		return seen
	}

	it('names each step as it begins', async () => {
		expect(await steps(null)).toEqual(['probe', 'speakers', 'transcript'])
	})

	it('adds identity when there is a bank', async () => {
		expect(await steps({})).toEqual(['probe', 'speakers', 'transcript', 'identity'])
	})
})

describe('run with a bank', () => {
	it('runs identity after the transcript with the hints, and labels the turns', async () => {
		const { log, engine } = setup()
		const bank = { name: 'bank' }
		const people = [
			{ speaker: 'speaker_1', label: 'Ann' },
			{ speaker: 'speaker_2', label: 'Unknown 4' },
		]
		const suggestions = [{ speaker: 'speaker_2', name: 'Gus' }]
		const samples = [{ entityId: 4 }]
		const parts = {
			speakers: { auto: async () => found },
			transcript: { fusion: async () => ({ words: [...words, { ...words[2], start: 11, speaker: 'unassigned' }] }) },
			identity: {
				bank: async (r, options) => {
					log.push(['identity', r.words.length, options])
					return { people, suggestions, samples }
				},
			},
		}
		const registry = { get: (stage, name) => parts[stage][name] }
		const ticks = [0, 1, 2, 3, 4, 5, 6, 30]
		const now = () => ticks.shift()
		const config = { transcript: 'fusion', people: ['Ann'], first: 'Ann' }
		const out = await run('inbox/kettle.wav', config, { engine, registry, bank, now })
		expect(engine.embedded).toEqual([found.tracks.speaker_1, found.tracks.speaker_2])
		expect(log.at(-1)).toEqual([
			'identity',
			4,
			{
				bank,
				hints: { people: ['Ann'], first: 'Ann' },
				voices: [
					{ speaker: 'speaker_1', vector: VOICES[found.tracks.speaker_1], seconds: 4 },
					{ speaker: 'speaker_2', vector: VOICES[found.tracks.speaker_2], seconds: 4 },
				],
			},
		])
		expect(out.turns.map((t) => [t.speaker, t.label])).toEqual([
			['speaker_1', 'Ann'],
			['speaker_2', 'Unknown 4'],
			['unassigned', 'Unassigned'],
		])
		expect(out).toMatchObject({ people, suggestions, samples })
		expect(out.timings.identity).toBe(24)
	})

	it('leaves the run without people when no bank is passed', async () => {
		const { engine, registry, now } = setup()
		const out = await run('inbox/kettle.wav', { transcript: 'fusion' }, { engine, registry, now })
		expect(out.people).toBeUndefined()
		expect(out.turns[0].label).toBeUndefined()
	})
})
