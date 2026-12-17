import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { FALLBACK_VIEW_PX, measuredHeight, offsetsOf, type Span, spanAt } from './windowing'

const NONE = new Map<number, number>()

// Draws only the items of a long list in `box` near what is visible. Each drawn item must be a direct child of the
// box with `data-index`, so its real height replaces the estimate once it has been drawn. `reveal(i)` draws an item that
// is not drawn as if the box were scrolled to it, and answers where the caller must scroll the box (null if drawn).
export function useWindow(box: HTMLElement | null, estimates: number[]) {
	const [measured, setMeasured] = useState({ of: estimates, heights: NONE })
	const heights = measured.of === estimates ? measured.heights : NONE
	const offsets = useMemo(() => offsetsOf(estimates.map((e, i) => heights.get(i) ?? e)), [estimates, heights])
	const [top, setTop] = useState(0)

	useEffect(() => {
		if (!box) return
		const scrolled = () => setTop(box.scrollTop)
		box.addEventListener('scroll', scrolled)
		return () => box.removeEventListener('scroll', scrolled)
	}, [box])

	const span: Span = spanAt(offsets, top, box?.clientHeight || FALLBACK_VIEW_PX)

	useLayoutEffect(() => {
		if (!box) return
		let next: Map<number, number> | null = null
		for (const el of Array.from(box.children)) {
			const index = el instanceof HTMLElement ? el.dataset.index : undefined
			if (index === undefined || (el as HTMLElement).offsetHeight <= 0) continue
			const px = measuredHeight((el as HTMLElement).offsetHeight)
			const i = Number(index)
			if (Math.abs((heights.get(i) ?? -1) - px) < 1) continue
			next ??= new Map(heights)
			next.set(i, px)
		}
		if (next) setMeasured({ of: estimates, heights: next })
	})

	const latest = useRef({ span, offsets })
	latest.current = { span, offsets }
	const reveal = useCallback((i: number): number | null => {
		const { span, offsets } = latest.current
		if (i < 0 || i >= offsets.length - 1 || (i >= span.first && i < span.last)) return null
		setTop(offsets[i])
		return offsets[i]
	}, [])

	return { span, reveal }
}
