// Vote weights (0-100); the highest total for a (speaker, entity) pair wins.
export const WEIGHTS = { self_intro: 85, name_confirm: 75, first_speaker: 100 }

// Voice weight grows with the match margin and with how many samples the entity has.
export const marginTier = (m) => (m >= 0.6 ? 80 : m >= 0.4 ? 60 : m >= 0.25 ? 40 : m >= 0.1 ? 20 : 5)
export const enrollFactor = (n) => (n >= 10 ? 1 : n >= 5 ? 0.85 : n >= 3 ? 0.65 : n >= 1 ? 0.4 : 0)

const NAME_SIGNALS = [
	['self_intro', 'intros'],
	['name_confirm', 'confirms'],
]

function votesFor(speaker, i, { matches, voices, hints, ...heard }) {
	const people = hints?.people ?? null
	const match = matches.find((m) => m.speaker === speaker)
	const hit = voices.find((v) => v.speaker === speaker)?.hits?.find((h) => h.entityId === match?.entityId)
	const known = match?.status === 'known'
	const samples = hit?.samples ?? 0
	const trail = [
		{
			signal: 'voice',
			weight: known ? Math.floor(marginTier(match.margin ?? 0) * enrollFactor(samples)) : 0,
			fired: known,
			entityId: known ? match.entityId : null,
			evidence: match ? `${match.status}: sim ${match.sim}, margin ${match.margin}, samples ${samples}` : null,
		},
	]
	const suggestions = []
	for (const [signal, key] of NAME_SIGNALS) {
		const said = heard[key]?.find((h) => h.speaker === speaker)
		const person = said && people?.find((p) => p.name === said.name)
		if (said && !person) suggestions.push({ name: said.name, source: signal, evidence: said.evidence })
		trail.push({
			signal,
			weight: WEIGHTS[signal],
			fired: !!person,
			entityId: person?.entityId ?? null,
			evidence: said?.evidence ?? null,
		})
	}
	const first = i === 0 && hints?.first != null
	trail.push({
		signal: 'first_speaker',
		weight: WEIGHTS.first_speaker,
		fired: first,
		entityId: first ? hints.first : null,
		evidence: first ? 'hinted to speak first' : null,
	})
	const totals = new Map()
	for (const t of trail) if (t.fired) totals.set(t.entityId, (totals.get(t.entityId) ?? 0) + t.weight)
	const ranked = [...totals].sort((a, b) => b[1] - a[1])
	return { speaker, match, trail, ranked, suggestion: suggestions[0] ?? null }
}

// Each speaker takes its best-voted entity; when two want one, the higher total keeps it and the other falls to
// its next entity. Ties go to the earlier speaker.
function settle(votes) {
	const won = new Map()
	const taken = new Set()
	for (;;) {
		let best = null
		for (const v of votes) {
			if (won.has(v.speaker)) continue
			const top = v.ranked.find(([entityId]) => !taken.has(entityId))
			if (top && (!best || top[1] > best.top[1])) best = { v, top }
		}
		if (!best) return won
		const [entityId, score] = best.top
		const why = best.v.trail.filter((t) => t.fired && t.entityId === entityId)
		const rule = why.reduce((a, b) => (b.weight > a.weight ? b : a)).signal
		won.set(best.v.speaker, { entityId, score, rule })
		taken.add(entityId)
	}
}

export function identify({ speakers, matches = [], voices = [], intros = [], confirms = [], hints = null }) {
	const votes = speakers.map((s, i) => votesFor(s, i, { matches, voices, hints, intros, confirms }))
	const won = settle(votes)
	const people = hints?.people ?? null
	const free = people?.filter((p) => ![...won.values()].some((w) => w.entityId === p.entityId)) ?? []
	const open = speakers.filter((s) => !won.has(s))
	if (free.length === 1 && open.length === 1) {
		won.set(open[0], { entityId: free[0].entityId, score: 0, rule: 'last one left' })
	}
	const nameOf = (speaker, entityId) =>
		people?.find((p) => p.entityId === entityId)?.name ??
		voices.find((v) => v.speaker === speaker)?.hits?.find((h) => h.entityId === entityId)?.name ??
		null
	return votes.map(({ speaker, match, trail, suggestion }) => {
		const w = won.get(speaker)
		if (w) return { speaker, status: 'known', ...w, name: nameOf(speaker, w.entityId), trail, suggestion }
		const unsure = match?.status === 'unsure' || match?.status === 'known'
		const entityId = unsure ? match.entityId : null
		return {
			speaker,
			status: unsure ? 'unsure' : 'new',
			entityId,
			name: entityId == null ? null : nameOf(speaker, entityId),
			score: null,
			rule: null,
			trail,
			suggestion,
		}
	})
}
