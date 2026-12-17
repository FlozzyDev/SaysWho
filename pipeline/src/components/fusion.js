import { arbitrate } from '../arbiter.js'
import { assign } from '../assign.js'
import { fuse } from '../fuse.js'
import { scrub } from '../hallucinations.js'
import { restore } from '../survivor.js'

async function transcribeTrack(engine, speaker, path, seconds) {
	try {
		return (await engine.transcribe(path, seconds)).words.map((w) => ({ ...w, speaker }))
	} catch (cause) {
		throw new Error(`transcribe failed for ${speaker} (${path}): ${cause.message}`, { cause })
	}
}

export async function fusion(found, { engine }) {
	if (found.kind === 'A') {
		const mix = await transcribeTrack(engine, 'speaker_1', found.mix, found.duration)
		return { ...scrub(mix), passes: 1 }
	}

	const trackWords = []
	for (const [speaker, path] of Object.entries(found.tracks)) {
		trackWords.push(...(await transcribeTrack(engine, speaker, path, found.duration)))
	}
	const mixWords = (await engine.transcribe(found.mix, found.duration)).words
	const passes = Object.keys(found.tracks).length + 1

	const { timeline, overlaps, dropped } = found
	const assigned = assign(mixWords, timeline, { overlaps, dropped })
	const fused = fuse(trackWords, assigned.words, { overlaps })
	const arbitrated = arbitrate(fused.words, timeline, { overlaps })
	const restored = restore(arbitrated.words, fused.universe, { overlaps })
	const scrubbed = scrub(restored.words)

	const edits = [assigned, fused, arbitrated, restored, scrubbed].flatMap((step) => step.edits)
	return { words: scrubbed.words, edits, passes }
}
