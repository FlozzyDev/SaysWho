import { useCallback, useEffect, useRef, useState } from 'react'

// After the reader scrolls the transcript, it stops following the playhead for this long.
export const FOLLOW_PAUSE_MS = 4000

// Keeps a word in view by scrolling the box only, never the window. The box must be the words' offsetParent.
export function useFollow() {
	const [box, setBox] = useState<HTMLDivElement | null>(null)
	const pausedUntil = useRef(0)
	// Set while our own scrollTop change is waiting for its scroll event, so it is not taken for the reader's.
	const ours = useRef(false)

	useEffect(() => {
		if (!box) return
		const pause = () => {
			pausedUntil.current = Date.now() + FOLLOW_PAUSE_MS
		}
		const scrolled = () => {
			if (ours.current) ours.current = false
			else pause()
		}
		box.addEventListener('wheel', pause, { passive: true })
		box.addEventListener('scroll', scrolled)
		return () => {
			box.removeEventListener('wheel', pause)
			box.removeEventListener('scroll', scrolled)
		}
	}, [box])

	const following = useCallback(() => Date.now() >= pausedUntil.current, [])

	// Scrolls the box to `top`, as far as it goes, without pausing the follow.
	const jump = useCallback(
		(top: number) => {
			if (!box) return
			const target = Math.max(0, Math.min(top, box.scrollHeight - box.clientHeight))
			if (Math.round(target) === Math.round(box.scrollTop)) return
			ours.current = true
			box.scrollTop = target
		},
		[box],
	)

	const follow = useCallback(
		(word: HTMLElement) => {
			if (!box || !following()) return
			const top = word.offsetTop
			const bottom = top + word.offsetHeight
			const view = box.clientHeight
			let target = box.scrollTop
			if (top < target) target = top
			else if (bottom > target + view) target = bottom - view
			jump(target)
		},
		[box, following, jump],
	)

	return { box, setBox, follow, following, jump }
}
