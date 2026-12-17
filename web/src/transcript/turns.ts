// The pipeline's rule (pipeline/src/words.js turns): a silence longer than this (seconds) starts a new turn.
export const TURN_GAP = 0.8

export type TurnRange = { speaker: string; from: number; to: number; start: number; end: number }

// Groups a flat word list, in its own order, into turns of one speaker; `from` and `to` (exclusive) index the list.
export function turnRanges(words: { speaker: string; start: number; end: number }[]): TurnRange[] {
	const out: TurnRange[] = []
	words.forEach((w, i) => {
		const cur = out.at(-1)
		if (cur && cur.speaker === w.speaker && w.start - cur.end <= TURN_GAP) {
			cur.to = i + 1
			cur.end = Math.max(cur.end, w.end)
		} else {
			out.push({ speaker: w.speaker, from: i, to: i + 1, start: w.start, end: w.end })
		}
	})
	return out
}
