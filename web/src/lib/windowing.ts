import { lastAtOrBelow } from '../transcript/wordAt'

// How far past the visible part, above and below, items are still drawn (px).
export const OVERSCAN_PX = 600
// The visible height assumed before the box has a size (px).
export const FALLBACK_VIEW_PX = 600
// The guess for an item not drawn yet: a header line, wrapped text lines and the gap below (px).
const HEAD_PX = 20
const LINE_PX = 28
export const GAP_PX = 12
const CHARS_PER_LINE = 90

export const estimateHeight = (chars: number) =>
	HEAD_PX + LINE_PX * Math.max(1, Math.ceil(chars / CHARS_PER_LINE)) + GAP_PX

export const charsOf = (words: { w: string }[]) => words.reduce((sum, w) => sum + w.w.length + 1, 0)

export const measuredHeight = (px: number) => px + GAP_PX

// The last index whose value is at or below `v` in an ascending list, or -1 before the first.
export const indexAt = (sorted: number[], v: number) => lastAtOrBelow(sorted.length, (i) => sorted[i], v)

export function offsetsOf(heights: number[]): number[] {
	const out = [0]
	for (const h of heights) out.push(out[out.length - 1] + h)
	return out
}

export type Span = { first: number; last: number; before: number; after: number }

// The items to draw (`last` exclusive) for a box at `top` showing `view` px, and the space above and below them.
export function spanAt(offsets: number[], top: number, view: number, overscan = OVERSCAN_PX): Span {
	const n = offsets.length - 1
	if (n <= 0) return { first: 0, last: 0, before: 0, after: 0 }
	const first = Math.min(Math.max(indexAt(offsets, top - overscan), 0), n - 1)
	const last = Math.min(Math.max(indexAt(offsets, top + view + overscan) + 1, first + 1), n)
	return { first, last, before: offsets[first], after: offsets[n] - offsets[last] }
}
