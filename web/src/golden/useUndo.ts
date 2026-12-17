import { useState } from 'react'
import { type GoldenVersion, useGoldenHistory } from '../api/golden'

// Undo restores the version before the one on screen. Undoing again, before any other edit, steps further back
// from the version last restored, not back and forth between two.
export function useUndo(sha256: string, version: GoldenVersion) {
	const { data: history = [], isFetching } = useGoldenHistory(sha256)
	const [back, setBack] = useState<{ at: number; to: number } | null>(null)
	const stepping = back !== null && back.at === version.id
	const from = stepping ? history.findIndex((h) => h.id === back.to) : 0
	// Only once the history lists the version on screen, so the target is never stale.
	const fresh = !isFetching && history[0]?.id === version.id
	const target = fresh && from >= 0 ? history[from + 1] : undefined
	const numberOf = (id: number) => history.length - history.findIndex((h) => h.id === id)
	return {
		target,
		notice: stepping ? `Went back to version ${numberOf(back.to)}.` : null,
		restored: (to: number) => (v: GoldenVersion) => setBack({ at: v.id, to }),
	}
}
