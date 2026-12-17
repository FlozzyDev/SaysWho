import { useMemo, useState } from 'react'

// A range of the flat word list, `to` exclusive. `anchor` is the word a shift-click extends from.
export type Selection = { anchor: number; from: number; to: number }
export type Range = { from: number; to: number }

// A plain click inside a range keeps it, so the range can be double-clicked; a click outside starts a new one.
export function select(sel: Selection | null, i: number, shift: boolean): Selection {
	if (sel && shift) return { anchor: sel.anchor, from: Math.min(sel.anchor, i), to: Math.max(sel.anchor, i) + 1 }
	if (sel && i >= sel.from && i < sel.to) return sel
	return { anchor: i, from: i, to: i + 1 }
}

// The open text box over a range; `text` is what has been typed, null until the reader types.
export type Box = Range & { text: string | null }

const wordsIn = (words: { w: string }[], r: Range) =>
	words
		.slice(r.from, r.to)
		.map((x) => x.w)
		.join(' ')

export const boxText = (words: { w: string }[], box: Box) => box.text ?? wordsIn(words, box)

// The API splits the box on whitespace, so spacing alone is no change.
export const unchanged = (words: { w: string }[], r: Range, text: string) =>
	text.split(/\s+/).filter(Boolean).join(' ') === wordsIn(words, r)

type State = { sel: Selection | null; box: Box | null }

// The selection and the open text box. Every function is stable, so memoised turns can take them.
export function useSelection() {
	const [state, setState] = useState<State>({ sel: null, box: null })
	const fns = useMemo(
		() => ({
			pick: (i: number, shift: boolean) => setState((s) => ({ ...s, sel: select(s.sel, i, shift) })),
			clear: () => setState({ sel: null, box: null }),
			unselect: () => setState((s) => ({ ...s, sel: null })),
			openBox: () => setState((s) => (s.sel ? { ...s, box: { from: s.sel.from, to: s.sel.to, text: null } } : s)),
			insertAt: (i: number) => setState((s) => ({ ...s, box: { from: i, to: i, text: null } })),
			type: (text: string) => setState((s) => (s.box ? { ...s, box: { ...s.box, text } } : s)),
			closeBox: () => setState((s) => ({ ...s, box: null })),
		}),
		[],
	)
	return { ...state, ...fns }
}
