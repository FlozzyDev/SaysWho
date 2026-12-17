export function PlayIcon({ playing }: { playing: boolean }) {
	return (
		<svg viewBox="0 0 10 10" aria-hidden="true">
			{playing ? <path d="M1 0h3v10H1zM6 0h3v10H6z" /> : <path d="M1.5 0 10 5 1.5 10z" />}
		</svg>
	)
}

// Four bars, one per speaker colour: the mark in the top bar.
export function Mark() {
	const bars = [
		['var(--color-speaker-1)', 6],
		['var(--color-speaker-2)', 14],
		['var(--color-speaker-3)', 9],
		['var(--color-speaker-4)', 12],
	] as const
	return (
		<svg viewBox="0 0 18 16" width="18" height="16" aria-hidden="true">
			{bars.map(([fill, h], i) => (
				<rect key={fill} x={i * 5} y={(16 - h) / 2} width="3" height={h} fill={fill} />
			))}
		</svg>
	)
}
