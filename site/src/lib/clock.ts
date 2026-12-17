import { useSyncExternalStore } from 'react'

// A clock that replays a recording's timeline in a loop, with nothing to listen to.
export interface Clock {
	now: () => number
	playing: () => boolean
	toggle: () => void
	seek: (seconds: number) => void
	subscribe: (fn: () => void) => () => void
	// Runs only while something on screen is using it.
	hold: () => () => void
}

export function createClock(duration: number, startAt = 0): Clock {
	let time = startAt
	let playing = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
	let holders = 0
	let frame = 0
	let last = 0
	const subs = new Set<() => void>()
	const tell = () => {
		for (const fn of subs) fn()
	}
	const tick = (t: number) => {
		if (!playing) return
		frame = requestAnimationFrame(tick)
		const dt = Math.min(0.1, (t - last) / 1000)
		last = t
		if (document.hidden) return
		time = (time + dt) % duration
		tell()
	}
	const run = () => {
		cancelAnimationFrame(frame)
		if (holders > 0) {
			last = performance.now()
			frame = requestAnimationFrame(tick)
		}
	}
	return {
		now: () => time,
		playing: () => playing,
		toggle() {
			playing = !playing
			run()
			tell()
		},
		seek(seconds) {
			time = Math.min(Math.max(0, seconds), duration - 0.01)
			tell()
		},
		subscribe(fn) {
			subs.add(fn)
			return () => subs.delete(fn)
		},
		hold() {
			holders++
			run()
			return () => {
				holders--
				run()
			}
		},
	}
}

// Re-renders when the picked value changes, not on every frame.
export function useClock<T>(clock: Clock, pick: (seconds: number, playing: boolean) => T): T {
	return useSyncExternalStore(clock.subscribe, () => pick(clock.now(), clock.playing()))
}
