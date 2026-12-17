// The last index from 0 to n - 1 whose value is at or below `v`, for values that never decrease; -1 before the first.
export function lastAtOrBelow(n: number, valueAt: (i: number) => number, v: number): number {
	let lo = 0
	let hi = n - 1
	let found = -1
	while (lo <= hi) {
		const mid = (lo + hi) >> 1
		if (valueAt(mid) <= v) {
			found = mid
			lo = mid + 1
		} else {
			hi = mid - 1
		}
	}
	return found
}

// Index of the word playing at `t`: the last word that starts at or before it, or -1 before the first word.
export const wordAt = (words: { start: number }[], t: number) => lastAtOrBelow(words.length, (i) => words[i].start, t)
