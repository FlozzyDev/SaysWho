import { arbitrate } from '../arbiter.js'
import { assign } from '../assign.js'
import { scrub } from '../hallucinations.js'

export async function mixAssign(found, { engine }) {
	const { timeline, overlaps, dropped } = found
	const mixWords = (await engine.transcribe(found.mix, found.duration)).words
	const assigned = assign(mixWords, timeline, { overlaps, dropped })
	const arbitrated = arbitrate(assigned.words, timeline, { overlaps })
	const scrubbed = scrub(arbitrated.words)

	const edits = [assigned, arbitrated, scrubbed].flatMap((step) => step.edits)
	return { words: scrubbed.words, edits, passes: 1 }
}
