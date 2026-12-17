import { embedSpeaker } from './components/identify.js'
import * as defaultRegistry from './registry.js'
import { mergeSpeakers, sameVoices } from './sameVoice.js'
import { turns } from './words.js'

// Longest file accepted: the diarizer was measured to two hours.
export const MAX_SECONDS = 7200

export async function run(
	file,
	config,
	{ engine, registry = defaultRegistry, bank = null, now = Date.now, onStep = () => {} },
) {
	const timings = {}
	const timed = async (step, work) => {
		onStep(step)
		const start = now()
		const out = await work()
		timings[step] = now() - start
		return out
	}

	const findSpeakers = registry.get('speakers', 'auto')
	const transcribe = registry.get('transcript', config.transcript)

	const report = await timed('probe', () => engine.probe(file, config.force))
	if (!Number.isFinite(report.duration)) throw new Error(`${file}: length unknown; the limit is ${MAX_SECONDS} s`)
	if (report.duration > MAX_SECONDS)
		throw new Error(`${file} is ${Math.round(report.duration)} s long; the limit is ${MAX_SECONDS} s`)
	const diarized = await timed('speakers', () =>
		findSpeakers(report, { engine, maxSpeakers: config.maxSpeakers, exact: config.exact }),
	)
	// Part of the transcript step, so a one-voice-twice merge is in place before turns are built. Each speaker is
	// embedded once, for the merge and for identity.
	const { found, words, edits, passes, voices } = await timed('transcript', async () => {
		const heard = await transcribe(diarized, { engine })
		const embedded = []
		if (diarized.speakers.length > 1 || bank) {
			for (const { id } of diarized.speakers) {
				const { vector, seconds } = await embedSpeaker(engine, diarized, id)
				embedded.push({ speaker: id, vector, seconds })
			}
		}
		const merged = mergeSpeakers(diarized, heard.words, sameVoices(embedded), embedded)
		return { ...merged, edits: [...(heard.edits ?? []), ...merged.edits], passes: heard.passes }
	})

	const result = {
		sha256: report.sha256,
		config,
		report,
		kind: found.kind,
		speakers: found.speakers,
		timeline: found.timeline,
		overlaps: found.overlaps,
		dropped: found.dropped,
		duration: found.duration,
		tracks: found.tracks,
		words,
		turns: turns(words),
		edits,
		timings,
		passes,
	}
	if (!bank) return result

	const identifySpeakers = registry.get('identity', 'bank')
	const hints = { people: config.people, first: config.first }
	const { people, suggestions, samples } = await timed('identity', () =>
		identifySpeakers(result, { bank, hints, voices }),
	)
	const labels = new Map(people.map((p) => [p.speaker, p.label]))
	return {
		...result,
		turns: result.turns.map((t) => ({ ...t, label: labels.get(t.speaker) ?? 'Unassigned' })),
		people,
		suggestions,
		samples,
	}
}
