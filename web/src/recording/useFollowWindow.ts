import { useCallback, useEffect } from 'react'
import { useWindow } from '../lib/useWindow'
import { useFollow } from './useFollow'

// A windowed transcript box that follows the playhead. When the playing turn (`playing`, -1 for none) is not drawn,
// the box first scrolls to it, and the turn then keeps its word in view. `show(i)` brings any turn in.
export function useFollowWindow(estimates: number[], playing: number) {
	const { box, setBox, follow, following, jump } = useFollow()
	const { span, reveal } = useWindow(box, estimates)
	const show = useCallback(
		(i: number) => {
			const top = reveal(i)
			if (top !== null) jump(top)
		},
		[reveal, jump],
	)

	useEffect(() => {
		if (playing >= 0 && following()) show(playing)
	}, [playing, following, show])

	return { setBox, follow, span, show }
}
