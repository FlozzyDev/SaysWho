import { label } from '../bank.js'
import { identify } from '../identity.js'
import { matchSpeakers } from '../match.js'
import { nameConfirms, selfIntros } from '../names.js'

// Seconds of speech a track needs before its voice is saved to the bank; shorter tracks are labelled only.
export const SAVE_MIN_SECONDS = 8
// Least similarity for a voice match to add a sample to the entity it matched. Test set (053): different people reach
// 0.79 (two calls through the same codec).
export const SAVE_MIN_SIM = 0.85
// Least similarity to a sample from this same recording that counts as the same voice; the same audio gives about 1.
export const SAME_RECORDING_SIM = 0.9

const overlapsOf = (overlaps, speaker) =>
	overlaps.filter((o) => o.speakers.includes(speaker)).map(({ start, end }) => ({ start, end }))

// A speaker's voice from its own track, leaving out the stretches where someone else talks over it.
export const embedSpeaker = (engine, found, speaker) =>
	engine.embed(found.tracks[speaker], overlapsOf(found.kind === 'A' ? [] : found.overlaps, speaker))

// `created` collects the entities made for names the bank did not have.
function person(bank, name, created) {
	const found = bank.byName(name)
	if (found) return { entityId: found.id, name: found.name }
	const entityId = bank.createEntity(name)
	created.push(entityId)
	return { entityId, name }
}

function people(bank, names, created) {
	if (!names) return null
	const out = []
	for (const name of names) {
		const p = person(bank, name, created)
		if (!out.some((q) => q.entityId === p.entityId)) out.push(p)
	}
	return out
}

// The held-out search cannot find a speaker through this recording's own samples, so a speaker who comes out new or
// unsure is looked for among them: first by voice, strongest first; then, for a stranger too short to have a sample,
// by speaker id, when the earlier run had as many speakers. Never an entity another speaker of this run has.
function carryOver(decided, voices, bank, sha256) {
	const out = [...decided]
	const taken = new Set(decided.filter((d) => d.status === 'known').map((d) => d.entityId))
	const open = new Set(decided.flatMap((d, i) => (d.status === 'known' ? [] : [i])))
	const take = (i, entityId, rule, note, carriedSim = null) => {
		taken.add(entityId)
		open.delete(i)
		out[i] = { ...out[i], status: out[i].status === 'new' ? 'known' : 'unsure', entityId, rule, note, carriedSim }
	}

	const heard = [...open]
		.flatMap((i) => bank.searchRecording(voices[i].vector, sha256).map((hit) => ({ i, ...hit })))
		.filter((hit) => hit.sim >= SAME_RECORDING_SIM)
		.sort((a, b) => b.sim - a.sim)
	for (const { i, entityId, sim } of heard) {
		if (open.has(i) && !taken.has(entityId)) {
			take(i, entityId, 'same recording', `sim ${sim.toFixed(2)} to its sample from an earlier run`, sim)
		}
	}

	const earlier = bank.earlierSpeakers(sha256)
	if (earlier.length !== decided.length) return out
	for (const i of [...open]) {
		const before = earlier.find((e) => e.speaker === decided[i].speaker)?.entityId
		if (before == null || taken.has(before) || bank.samplesFrom(before, sha256) > 0) continue
		take(i, before, 'earlier run', 'same speaker in an earlier run with as many speakers')
	}
	return out
}

// A new voice's own entity gets its sample; an existing entity only from a match at SAVE_MIN_SIM or above, or when a
// hint other than the voice placed the speaker.
function earnsSample(d, match, entityId, named) {
	if (d.status === 'new') return true
	if (d.status !== 'known') return false
	if (d.rule === 'same recording') return d.carriedSim >= SAVE_MIN_SIM
	if (d.rule === 'earlier run') return false
	if (d.rule === 'voice') return match.status === 'known' && match.entityId === entityId && match.sim >= SAVE_MIN_SIM
	return named.has(entityId)
}

// Decides who each speaker is and creates the entities that needs. An unsure speaker gets a new entity and keeps its
// best match as `candidate`. Samples are returned, not saved: they are saved with the run id (data.keepRun).
// `embedded` holds each speaker's voice ({speaker, vector, seconds}, as embedSpeaker gives it).
export async function identifySpeakers(run, { bank, hints = {}, voices: embedded }) {
	const speakers = run.speakers.map((s) => s.id)
	const voices = speakers.map((speaker) => {
		const { vector, seconds } = embedded.find((v) => v.speaker === speaker)
		return { speaker, vector, seconds, hits: bank.search(vector, { exclude: run.sha256 }) }
	})

	const created = []
	const hinted = people(bank, hints.people, created)
	const first = hints.first ? person(bank, hints.first, created).entityId : null
	const matches = matchSpeakers(voices, { allowed: hinted?.map((p) => p.entityId) ?? null })
	const names = hinted?.map((p) => p.name) ?? null
	const decided = identify({
		speakers,
		matches,
		voices,
		intros: selfIntros(run.turns, { names }),
		confirms: nameConfirms(run.turns, { names }),
		hints: { people: hinted, first },
	})
	const resolved = carryOver(
		decided.map((d) =>
			d.status === 'unsure'
				? { ...d, entityId: null, candidate: d.entityId, note: null }
				: { ...d, candidate: null, note: null },
		),
		voices,
		bank,
		run.sha256,
	)

	const named = new Set([...(hinted ?? []).map((p) => p.entityId), first])
	const out = { people: [], suggestions: [], samples: [] }
	for (const [i, d] of resolved.entries()) {
		const { speaker, vector, seconds } = voices[i]
		const match = matches[i]
		const entityId = d.entityId ?? bank.createEntity()
		const saved = seconds >= SAVE_MIN_SECONDS && earnsSample(d, match, entityId, named)
		out.people.push({
			speaker,
			entityId,
			label: label(bank.entity(entityId)),
			status: d.status,
			sim: match.sim,
			margin: match.margin,
			rule: d.rule,
			trail: d.trail,
			saved,
			seconds,
			candidate: d.candidate,
			note: d.note,
		})
		if (d.suggestion) out.suggestions.push({ speaker, entityId, ...d.suggestion })
		if (saved) {
			out.samples.push({
				entityId,
				vector,
				meta: { sha256: run.sha256, speaker, seconds, narrowband: !!run.report.narrowband, origin: 'pipeline' },
			})
		}
	}
	for (const id of created) if (!out.people.some((p) => p.entityId === id)) bank.deleteEntity(id)
	return out
}
