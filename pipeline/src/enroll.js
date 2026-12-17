import { findSpeakers } from './components/speakers.js'

// Seconds of speech a sample needs.
export const MIN_SECONDS = 8
// Least similarity to a stored sample of the same person.
export const CONSISTENT = 0.35
// Least similarity between every two parts of a sample the diarizer split for it to count as one voice. Measured on
// clean corpus audio: two halves of one speaker 0.50, different speakers 0.11 to 0.35. A narrow gap.
export const SAME_VOICE = 0.45
// Parts with less speech are left out of the comparison: the engine will not embed under 1 s.
const PART_MIN_SECONDS = 1

export const cosine = (a, b) => {
	let dot = 0
	let na = 0
	let nb = 0
	for (let i = 0; i < a.length; i++) {
		dot += a[i] * b[i]
		na += a[i] * a[i]
		nb += b[i] * b[i]
	}
	return dot / Math.sqrt(na * nb)
}

// The user says the sample is one person; when the diarizer finds more, each part is embedded on its own and every
// pair must sound alike.
async function oneVoice(found, engine) {
	if (found.speakers.length <= 1) return true
	const parts = []
	for (const s of found.speakers) {
		if (s.seconds < PART_MIN_SECONDS) continue
		const others = found.timeline.filter((seg) => seg.speaker !== s.id).map(({ start, end }) => ({ start, end }))
		parts.push((await engine.embed(found.mix, others)).vector)
	}
	return parts.every((a, i) => parts.slice(i + 1).every((b) => cosine(a, b) >= SAME_VOICE))
}

export async function enroll(file, name, { engine, bank }) {
	const report = await engine.probe(file)
	const found = await findSpeakers(report, { engine })
	if (!(await oneVoice(found, engine))) {
		throw new Error(`the sample has ${found.speakers.length} voices; enrolment needs one`)
	}
	const { vector, seconds } = await engine.embed(found.mix)
	if (seconds < MIN_SECONDS) {
		throw new Error(`only ${seconds.toFixed(1)} s of speech found; enrolment needs at least ${MIN_SECONDS} s`)
	}

	const existing = bank.byName(name)
	let sim = null
	if (existing) {
		sim = bank.similarity(existing.id, vector, { exclude: report.sha256 })
		if (sim !== null && sim < CONSISTENT) {
			throw new Error(`the sample does not sound like the samples already stored for ${existing.name}`)
		}
	}

	const entityId = existing?.id ?? bank.createEntity(name)
	const sampleId = bank.addSample(entityId, vector, {
		sha256: report.sha256,
		seconds,
		narrowband: report.narrowband,
		origin: 'enrolled',
	})
	return { entityId, sampleId, seconds, sim }
}
