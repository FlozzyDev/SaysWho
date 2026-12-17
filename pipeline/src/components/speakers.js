const MAX_SPEAKERS = 4
// Most speakers looked for on one channel of a split recording; the other channel holds at least one more.
const CHANNEL_MAX_SPEAKERS = 3

const round2 = (x) => Math.round(x * 100) / 100
const byStart = (a, b) => a.start - b.start || a.end - b.end

// Same rule as the engine's: a region where two or more speakers are active, merged while the set is unchanged.
function overlaps(timeline) {
	const edges = [...new Set(timeline.flatMap((s) => [s.start, s.end]))].sort((a, b) => a - b)
	const out = []
	for (let i = 0; i + 1 < edges.length; i++) {
		const [start, end] = [edges[i], edges[i + 1]]
		const active = [...new Set(timeline.filter((s) => s.start <= start && s.end >= end).map((s) => s.speaker))].sort()
		if (active.length < 2) continue
		const last = out.at(-1)
		if (last && last.end === start && last.speakers.join() === active.join()) last.end = end
		else out.push({ start, end, speakers: active })
	}
	return out
}

async function fromMix(probe, { engine, maxSpeakers, exact }, outDir) {
	const mix = probe.files.mix
	const found = await engine.diarize(mix, { maxSpeakers, exact }, probe.duration)
	const base = {
		timeline: found.timeline,
		overlaps: found.overlaps,
		dropped: found.dropped,
		duration: found.duration,
		speakers: found.speakers,
		mix,
	}
	if (found.speakers.length <= 1) return { kind: 'A', ...base, tracks: { speaker_1: mix } }
	const { tracks } = await engine.split(mix, found.timeline, outDir, probe.duration)
	return { kind: 'B', ...base, tracks }
}

async function fromChannels(probe, { engine, maxSpeakers, exact }, outDir) {
	const channels = []
	for (const path of probe.files.channels) {
		channels.push({ path, ...(await engine.diarize(path, { maxSpeakers: CHANNEL_MAX_SPEAKERS }, probe.duration)) })
	}

	const voices = channels.flatMap((ch, c) =>
		ch.speakers.map((s) => ({
			channel: c,
			id: s.id,
			seconds: s.seconds,
			first: Math.min(...ch.timeline.filter((seg) => seg.speaker === s.id).map((seg) => seg.start)),
		})),
	)
	const limit = Math.min(exact ?? maxSpeakers ?? MAX_SPEAKERS, MAX_SPEAKERS)
	const ranked = [...voices].sort((a, b) => b.seconds - a.seconds || a.first - b.first)
	const kept = ranked.slice(0, limit).sort((a, b) => a.first - b.first || a.channel - b.channel)
	for (const [i, v] of kept.entries()) v.name = `speaker_${i + 1}`
	const nameOf = (c, id) => kept.find((v) => v.channel === c && v.id === id)?.name

	const timeline = []
	const tracks = {}
	for (const [c, ch] of channels.entries()) {
		const own = ch.timeline
			.filter((seg) => nameOf(c, seg.speaker))
			.map((seg) => ({ ...seg, speaker: nameOf(c, seg.speaker) }))
		timeline.push(...own)
		if (!own.length) continue
		if (ch.speakers.length === 1) tracks[own[0].speaker] = ch.path
		else Object.assign(tracks, (await engine.split(ch.path, own, outDir, probe.duration)).tracks)
	}
	timeline.sort(byStart)

	const capped = ranked.slice(limit).map((v) => ({
		seconds: v.seconds,
		segments: channels[v.channel].timeline
			.filter((seg) => seg.speaker === v.id)
			.map(({ start, end }) => ({ start, end })),
	}))
	const quiet = channels.flatMap((ch) => ch.dropped)
	const dropped = [...quiet, ...capped].sort((a, b) => b.seconds - a.seconds)
	const everything = [...voices, ...quiet].reduce((sum, x) => sum + x.seconds, 0)
	const speakers = kept.map((v) => ({
		id: v.name,
		seconds: v.seconds,
		share: everything ? round2(v.seconds / everything) : 0,
	}))

	return {
		kind: 'C',
		timeline,
		overlaps: overlaps(timeline),
		dropped,
		duration: Math.max(...channels.map((ch) => ch.duration)),
		speakers,
		tracks: Object.fromEntries(Object.entries(tracks).sort(([a], [b]) => a.localeCompare(b))),
		mix: probe.files.mix,
	}
}

export function findSpeakers(probe, { engine, maxSpeakers, exact } = {}) {
	const outDir = `audio/${probe.sha256}/tracks`
	const options = { engine, maxSpeakers, exact }
	return probe.layout === 'split' ? fromChannels(probe, options, outDir) : fromMix(probe, options, outDir)
}
