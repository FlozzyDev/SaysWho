import { CANVAS_COLORS } from './colors'

export interface Segment {
	speaker: string
	start: number
	end: number
}

export interface Region extends Segment {
	color: string
}

// speaker_1 to speaker_8: a run has at most four, a golden record up to eight.
export const colorOf = (speaker: string): string =>
	/^speaker_[1-8]$/.test(speaker)
		? CANVAS_COLORS[speaker.replace('_', '-') as keyof typeof CANVAS_COLORS]
		: CANVAS_COLORS.unassigned

// Translucent so the waveform stays visible under a region.
const REGION_ALPHA = '40'
// A track's unplayed bars: its speaker's colour at about 55%.
export const UNPLAYED_ALPHA = '8c'
// Segments of one speaker closer than this (seconds) become one region.
const MERGE_GAP = 0.05

export function speakerRegions(timeline: Segment[]): Region[] {
	const out: Region[] = []
	const last = new Map<string, Region>()
	for (const seg of [...timeline].sort((a, b) => a.start - b.start)) {
		const prev = last.get(seg.speaker)
		if (prev && seg.start - prev.end <= MERGE_GAP) {
			prev.end = Math.max(prev.end, seg.end)
			continue
		}
		const region = { speaker: seg.speaker, start: seg.start, end: seg.end, color: colorOf(seg.speaker) + REGION_ALPHA }
		last.set(seg.speaker, region)
		out.push(region)
	}
	return out
}
