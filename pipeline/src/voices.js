import { join } from 'node:path'
import { embedSpeaker } from './components/identify.js'
import { findSpeakers } from './components/speakers.js'
import { ingest } from './data.js'
import { cosine } from './enroll.js'
import { enrolPlan, INBOX, recordingsOf } from './testset.js'

const overlap = (a, b) => Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start))

// The truth speaker whose turns cover most of a run speaker's segments; null when none overlap.
export function ownerOf(segments, turns) {
	const seconds = new Map()
	for (const seg of segments) {
		for (const t of turns) seconds.set(t.speaker, (seconds.get(t.speaker) ?? 0) + overlap(seg, t))
	}
	const [best] = [...seconds].filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1])
	return best?.[0] ?? null
}

const bandOf = (a, b) =>
	a.narrowband && b.narrowband ? 'narrowband' : !a.narrowband && !b.narrowband ? 'wideband' : 'mixed'

// Every run speaker against every clip and every other run speaker. A voice: {recording, call, speaker, source,
// narrowband, vector}; a clip: {source, call, enrolled, narrowband, vector}. `call` is the folder, so the mixed and
// split files of one call (the same speech), or a call's own enrolment clips, are told apart from the rest.
export function voicePairs(voices, clips) {
	const out = []
	for (const [i, v] of voices.entries()) {
		for (const c of clips) {
			out.push({
				band: bandOf(v, c),
				group: c.call === v.call ? 'own call clip' : c.enrolled ? 'enrolled clip' : 'withheld clip',
				same: v.source === c.source,
				sim: cosine(v.vector, c.vector),
				a: `${v.recording} ${v.speaker} (${v.source})`,
				b: `clip ${c.source}`,
			})
		}
		for (const w of voices.slice(i + 1)) {
			out.push({
				band: bandOf(v, w),
				group: w.recording === v.recording ? 'same recording' : w.call === v.call ? 'same call' : 'other call',
				same: v.source === w.source,
				sim: cosine(v.vector, w.vector),
				a: `${v.recording} ${v.speaker} (${v.source})`,
				b: `${w.recording} ${w.speaker} (${w.source})`,
			})
		}
	}
	return out
}

// Nearest-rank quartiles.
export function spread(xs) {
	const s = [...xs].sort((a, b) => a - b)
	const at = (q) => s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))]
	return { n: s.length, min: s[0], q1: at(0.25), median: at(0.5), q3: at(0.75), max: s.at(-1) }
}

const f2 = (x) => x.toFixed(2)

export function voiceTable(pairs) {
	const keys = [...new Set(pairs.map((p) => `${p.band}|${p.group}|${p.same ? 'same' : 'different'}`))].sort()
	const rows = [['band', 'compared with', 'person', 'n', 'min', 'q1', 'median', 'q3', 'max']]
	for (const key of keys) {
		const [band, group, person] = key.split('|')
		const some = pairs.filter((p) => p.band === band && p.group === group && (p.same ? 'same' : 'different') === person)
		const s = spread(some.map((p) => p.sim))
		rows.push([band, group, person, String(s.n), f2(s.min), f2(s.q1), f2(s.median), f2(s.q3), f2(s.max)])
	}
	const width = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)))
	return rows.map((r) =>
		r
			.map((c, i) => c.padEnd(width[i]))
			.join('  ')
			.trimEnd(),
	)
}

// The pairs that decide a threshold: the weakest same-person and the strongest different-person pairs per band.
export function edgePairs(pairs, n = 6) {
	const lines = []
	for (const band of [...new Set(pairs.map((p) => p.band))].sort()) {
		const some = pairs.filter((p) => p.band === band && p.group !== 'same recording' && p.group !== 'same call')
		const same = some.filter((p) => p.same).sort((a, b) => a.sim - b.sim)
		const different = some.filter((p) => !p.same).sort((a, b) => b.sim - a.sim)
		lines.push(`${band}, weakest same person:`, ...same.slice(0, n).map((p) => `  ${f2(p.sim)}  ${p.a} ~ ${p.b}`))
		lines.push(
			`${band}, strongest different person:`,
			...different.slice(0, n).map((p) => `  ${f2(p.sim)}  ${p.a} ~ ${p.b}`),
		)
	}
	const within = pairs.filter((p) => p.group === 'same recording')
	lines.push('two speakers of one recording:', ...within.map((p) => `  ${f2(p.sim)}  ${p.a} ~ ${p.b}`))
	return lines
}

// Finds and embeds the speakers of every test recording and every enrolment clip, the way a run and enrolment do.
export async function measureVoices(sets, { dataDir, engine, log = () => {} }) {
	const voices = []
	const clips = []
	for (const set of sets) {
		const setDir = join(dataDir, 'testset', set)
		const recordings = await recordingsOf(setDir).catch(() => null)
		if (!recordings) continue
		const { enrol } = enrolPlan(recordings.map((r) => r.truth))
		const clipFiles = new Map(recordings.flatMap((r) => Object.entries(r.truth.enrollment ?? {})))
		for (const [source, clip] of clipFiles) {
			log(`  clip ${source}`)
			const file = await ingest(join(setDir, clip), dataDir, `${INBOX}/${set}/${clip.split('/')[0]}`)
			const report = await engine.probe(file)
			const found = await findSpeakers(report, { engine })
			const { vector } = await engine.embed(found.mix)
			const call = clip.split('/')[0]
			clips.push({
				source,
				call,
				enrolled: enrol.some((e) => e.source === source),
				narrowband: !!report.narrowband,
				vector,
			})
		}
		for (const recording of recordings) {
			const sourceOf = new Map(recording.truth.speakers.map((s) => [s.id, s.source]))
			for (const file of recording.files) {
				const name = `${set}/${recording.dir}/${file.replace(/\.wav$/, '')}`
				log(`  ${name}`)
				const relative = await ingest(join(setDir, recording.dir, file), dataDir, `${INBOX}/${set}/${recording.dir}`)
				const report = await engine.probe(relative)
				const found = await findSpeakers(report, { engine })
				for (const { id } of found.speakers) {
					const segments = found.timeline.filter((seg) => seg.speaker === id)
					const owner = ownerOf(segments, recording.truth.turns)
					const embedded = await embedSpeaker(engine, found, id).catch((e) =>
						log(`    ${id} not embedded: ${e.message}`),
					)
					if (!embedded) continue
					const { vector, seconds } = embedded
					voices.push({
						recording: name,
						call: recording.dir,
						speaker: id,
						source: sourceOf.get(owner) ?? '-',
						seconds,
						narrowband: !!report.narrowband,
						vector,
					})
				}
			}
		}
	}
	return { voices, clips }
}
