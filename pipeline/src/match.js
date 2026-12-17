// Lowest best-hit similarity for a known match. Test set (053): strangers' best 0.56 at most, true matches 0.65 up.
export const SIM_FLOOR = 0.6
// Lead over the runner-up entity a known match needs. Test set (053): the closest true match led by 0.09.
export const SIM_MARGIN = 0.08
// Below this best-hit similarity the speaker is someone new. The old two-way floor, kept as a start for whole-bank search.
export const NEW_BELOW = 0.35

// Rounded so that 0.45 - 0.40 counts as a 0.05 lead.
const round = (x) => Math.round(x * 1e4) / 1e4

// Best sim per entity, best first, with anyone outside `allowed` left out.
function entityHits(hits, allowed) {
	const best = new Map()
	for (const { entityId, sim } of hits ?? []) {
		if (allowed && !allowed.includes(entityId)) continue
		if (!best.has(entityId) || sim > best.get(entityId)) best.set(entityId, sim)
	}
	return [...best].map(([entityId, sim]) => ({ entityId, sim })).sort((a, b) => b.sim - a.sim)
}

// The best free entity, with its lead over the best other entity among all the speaker's hits, held or not: a speaker
// whose first choice went to someone else leads by less than nothing and stays unsure.
function judge(speaker, free, all) {
	const [best] = free
	if (!best) return { speaker, status: 'new', entityId: null, sim: null, margin: null, runnerUp: null }
	const rival = all.find((hit) => hit.entityId !== best.entityId)
	const margin = round(best.sim - (rival?.sim ?? 0))
	const runnerUp = rival?.entityId ?? null
	if (best.sim < NEW_BELOW) return { speaker, status: 'new', entityId: null, sim: best.sim, margin, runnerUp }
	const status = best.sim >= SIM_FLOOR && margin >= SIM_MARGIN ? 'known' : 'unsure'
	return { speaker, status, entityId: best.entityId, sim: best.sim, margin, runnerUp }
}

// Each speaker becomes known, new or unsure; no two known speakers of one recording share an entity. In each round
// the strongest known speaker takes its entity. Unsure speakers hold nothing and may share a candidate.
export function matchSpeakers(speakers, { allowed = null } = {}) {
	const hitsOf = speakers.map((s) => entityHits(s.hits, allowed))
	const held = new Set()
	const results = new Array(speakers.length)
	const judgeFree = (i) =>
		judge(
			speakers[i].speaker,
			hitsOf[i].filter((hit) => !held.has(hit.entityId)),
			hitsOf[i],
		)
	for (;;) {
		let winner = null
		for (let i = 0; i < speakers.length; i++) {
			if (results[i]) continue
			const result = judgeFree(i)
			if (result.status === 'known' && (!winner || result.sim > winner.result.sim)) winner = { i, result }
		}
		if (!winner) break
		results[winner.i] = winner.result
		held.add(winner.result.entityId)
	}
	return speakers.map((_, i) => results[i] ?? judgeFree(i))
}
