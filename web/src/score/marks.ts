// Wrong: wavy underline. Missed: struck through on the golden side. Extra: double underline on the run side.
// Right word, wrong speaker: dashed outline.
export const MARK = {
	wrong: 'text-diff-wrong underline decoration-wavy decoration-diff-wrong underline-offset-4',
	missed: 'text-diff-missed line-through decoration-2 decoration-diff-missed',
	extra: 'text-diff-extra underline decoration-double decoration-diff-extra underline-offset-4',
	speaker: 'rounded-sm outline-1 outline-dashed outline-diff-speaker text-diff-speaker',
	gap: 'inline-block min-w-8 border-b border-dashed border-diff-missed/60 align-baseline',
}
