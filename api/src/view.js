import { label, runLabels, speakerLabel } from 'pipeline/bank'
import { tasks } from 'pipeline/tasks'

// Null once the entity has been merged away or deleted.
const entityLabel = (bank, id) => {
	const e = bank.entity(id)
	return e ? label(e) : null
}

export const labelsFor = (bank, runId, count) =>
	runLabels(
		bank,
		runId,
		Array.from({ length: count }, (_, i) => `speaker_${i + 1}`),
	)

// A stored run as the browser sees it. Fields are named, so nothing new in a run is sent by default.
export function runView(run, bank) {
	const r = run.result
	const live = new Map(bank.runSpeakers(run.id).map((p) => [p.speaker, p]))
	const shown = new Set([...(r.turns ?? []), ...(r.people ?? [])].map((x) => x.speaker))
	const labels = runLabels(bank, run.id, [...shown])
	const labelOf = (speaker) => labels[speaker]
	return {
		id: run.id,
		method: run.method,
		createdAt: run.createdAt,
		sha256: run.sha256,
		kind: r.kind,
		duration: r.duration,
		speakers: r.speakers,
		timeline: r.timeline,
		overlaps: r.overlaps,
		dropped: r.dropped,
		turns: (r.turns ?? []).map((t) => ({ ...t, label: labelOf(t.speaker) })),
		people: (r.people ?? []).map((p) => {
			const now = live.get(p.speaker)
			return {
				speaker: p.speaker,
				entityId: now?.entityId ?? null,
				label: labelOf(p.speaker),
				status: now?.status ?? p.status,
				sim: p.sim,
				margin: p.margin,
				rule: p.rule,
				trail: (p.trail ?? []).map((t) => ({
					signal: t.signal,
					weight: t.weight,
					fired: t.fired,
					entityId: t.entityId,
					evidence: t.evidence,
					...(t.entityId != null && { label: entityLabel(bank, t.entityId) }),
				})),
				saved: p.saved,
				seconds: p.seconds,
				candidate: p.candidate,
				...(p.candidate != null && { candidateLabel: entityLabel(bank, p.candidate) }),
				note: p.note,
			}
		}),
		suggestions: r.suggestions ?? [],
		timings: r.timings,
		tracks: Object.keys(r.tracks ?? {}),
		unassigned: (r.words ?? []).filter((w) => w.speaker === 'unassigned').length,
	}
}

export const runSummary = (run) => ({
	id: run.id,
	method: run.method,
	createdAt: run.createdAt,
	speakers: run.result.speakers?.length ?? 0,
})

const publicReport = ({ files, ...report }) => report

export const recordingView = (r) => ({
	sha256: r.sha256,
	name: r.name,
	createdAt: r.created_at,
	duration: r.duration,
	kind: r.kind,
	report: publicReport(r.report),
})

export const listItem = (r, bank) => ({
	sha256: r.sha256,
	name: r.name,
	createdAt: r.created_at,
	runCount: r.run_count,
	kind: r.kind,
	duration: r.duration,
	narrowband: r.report.narrowband,
	latest: r.latest && { ...r.latest, labels: labelsFor(bank, r.latest.runId, r.latest.speakers) },
})

export const goldenView = (v, bank) => ({
	id: v.id,
	createdAt: v.createdAt,
	fromRunId: v.fromRunId,
	origin: v.origin,
	complete: v.complete,
	doc: {
		...v.doc,
		speakers: v.doc.speakers.map((s) => ({
			...s,
			label: (s.entityId == null ? null : entityLabel(bank, s.entityId)) ?? s.name ?? speakerLabel(s.speaker),
		})),
	},
})

export function analysisView(a, bank) {
	const labels =
		a.task === 'speakers' && a.result?.speakers
			? runLabels(
					bank,
					a.runId,
					a.result.speakers.map((s) => s.speaker),
				)
			: null
	return {
		id: a.id,
		task: a.task,
		title: tasks[a.task]?.title ?? a.task,
		input: a.input,
		model: a.model,
		createdAt: a.createdAt,
		seconds: a.seconds,
		prompt: a.prompt,
		result: labels
			? { ...a.result, speakers: a.result.speakers.map((s) => ({ ...s, label: labels[s.speaker] })) }
			: a.result,
		...(a.result == null && { output: a.output }),
	}
}
