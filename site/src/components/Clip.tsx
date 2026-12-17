import { useEffect, useRef, useState } from 'react'

interface Props {
	src: string
	poster: string
	// Seconds to skip at the start (the page loading).
	start?: number
	label: string
	caption?: string
}

// A silent screen recording that plays while it is on screen.
export default function Clip({ src, poster, start = 0, label, caption }: Props) {
	const ref = useRef<HTMLVideoElement>(null)
	const [playing, setPlaying] = useState(false)
	const [stopped, setStopped] = useState(false)

	useEffect(() => {
		const video = ref.current
		if (!video || stopped) return
		if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
		const seen = new IntersectionObserver(
			([entry]) => {
				if (entry.isIntersecting) video.play().catch(() => {})
				else video.pause()
			},
			{ threshold: 0.4 },
		)
		seen.observe(video)
		return () => seen.disconnect()
	}, [stopped])

	const toggle = () => {
		const video = ref.current
		if (!video) return
		if (video.paused) {
			setStopped(false)
			video.play().catch(() => {})
		} else {
			setStopped(true)
			video.pause()
		}
	}

	return (
		<figure className="hud border border-line bg-panel">
			<div className="relative">
				<video
					ref={ref}
					src={`${src}#t=${start}`}
					poster={poster}
					muted
					playsInline
					preload="none"
					aria-label={label}
					width={1280}
					height={720}
					className="block h-auto w-full"
					onPlay={() => setPlaying(true)}
					onPause={() => setPlaying(false)}
					onEnded={(e) => {
						e.currentTarget.currentTime = start
						e.currentTarget.play().catch(() => {})
					}}
				/>
				<button
					type="button"
					onClick={toggle}
					aria-label={playing ? 'Pause the recording' : 'Play the recording'}
					className="play absolute right-4 bottom-4 h-10 w-10 bg-bg/80 text-ink hover:bg-ink hover:text-bg"
				>
					<svg viewBox="0 0 10 10" aria-hidden="true">
						{playing ? <path d="M1 0h3v10H1zM6 0h3v10H6z" /> : <path d="M1.5 0 10 5 1.5 10z" />}
					</svg>
				</button>
			</div>
			{caption && <figcaption className="label border-t border-line px-4 py-3">{caption}</figcaption>}
		</figure>
	)
}
