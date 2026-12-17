import { create } from 'zustand'

// The part of a WaveSurfer instance the transport drives.
export interface Source {
	play(): Promise<void>
	pause(): void
	playPause(): Promise<void>
	stop(): void
	setTime(seconds: number): void
	getCurrentTime(): number
	getDuration(): number
	setPlaybackRate(rate: number): void
}

export const RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]
const FINE_KEY = 'audio.fineMs'
const COARSE_KEY = 'audio.coarseSec'
const DEFAULT_FINE_MS = 500
const DEFAULT_COARSE_SEC = 5

const clampFine = (ms: number) => Math.max(1, Math.round(ms))
const clampCoarse = (sec: number) => Math.min(59, Math.max(1, Math.round(sec)))

const saved = (key: string, fallback: number, clamp: (n: number) => number) => {
	try {
		const n = Number(localStorage.getItem(key))
		return Number.isFinite(n) && n > 0 ? clamp(n) : fallback
	} catch {
		return fallback
	}
}

export type Patch = Partial<Pick<Transport, 'playing' | 'currentTime' | 'duration'>>

interface Transport {
	source: Source | null
	// The page's mix player, which a click on a transcript word plays.
	mix: Source | null
	// Where playAt should start once the mix has loaded.
	pending: number | null
	playing: boolean
	currentTime: number
	duration: number
	rate: number
	fineMs: number
	coarseSec: number
	claim: (source: Source) => void
	release: (source: Source) => void
	sync: (p: Patch) => void
	toggle: () => void
	stop: () => void
	seek: (seconds: number) => void
	setMix: (source: Source | null) => void
	playAt: (seconds: number) => void
	skipFine: (dir: 1 | -1) => void
	skipCoarse: (dir: 1 | -1) => void
	setFineMs: (ms: number) => void
	setCoarseSec: (sec: number) => void
	stepRate: (dir: 1 | -1) => void
	resetRate: () => void
}

// A source reports 0 until its audio has loaded; that is not a length.
const known = (duration: number) => (duration > 0 ? { duration } : {})
const start = (source: Source) => source.play().catch(() => {})

export const useTransport = create<Transport>((set, get) => {
	const setRate = (rate: number) => {
		get().source?.setPlaybackRate(rate)
		set({ rate })
	}
	return {
		source: null,
		mix: null,
		pending: null,
		playing: false,
		currentTime: 0,
		duration: 0,
		rate: 1,
		fineMs: saved(FINE_KEY, DEFAULT_FINE_MS, clampFine),
		coarseSec: saved(COARSE_KEY, DEFAULT_COARSE_SEC, clampCoarse),
		claim: (source) => {
			const prev = get().source
			if (prev === source) return
			prev?.pause()
			source.setPlaybackRate(get().rate)
			set({
				source,
				playing: false,
				pending: null,
				currentTime: source.getCurrentTime(),
				...known(source.getDuration()),
			})
		},
		release: (source) => {
			if (get().source === source) set({ source: null, playing: false })
		},
		sync: ({ duration, ...p }) => {
			set({ ...p, ...known(duration ?? 0) })
			const { pending, source } = get()
			if (pending === null || !source || !(duration && duration > 0)) return
			set({ pending: null })
			get().seek(pending)
			start(source)
		},
		toggle: () => {
			void get().source?.playPause()
		},
		stop: () => {
			get().source?.stop()
			set({ playing: false, pending: null, currentTime: 0 })
		},
		seek: (seconds) => {
			const { source, duration } = get()
			if (!source) return
			const t = Math.max(0, duration > 0 ? Math.min(duration, seconds) : seconds)
			source.setTime(t)
			set({ currentTime: t })
		},
		setMix: (mix) => set({ mix }),
		playAt: (seconds) => {
			const { mix } = get()
			if (mix) get().claim(mix)
			const { source } = get()
			if (!source) return
			if (source.getDuration() > 0) {
				get().seek(seconds)
				start(source)
			} else {
				set({ pending: seconds, currentTime: seconds })
			}
		},
		skipFine: (dir) => get().seek(get().currentTime + (dir * get().fineMs) / 1000),
		skipCoarse: (dir) => get().seek(get().currentTime + dir * get().coarseSec),
		setFineMs: (ms) => {
			const fineMs = clampFine(ms)
			localStorage.setItem(FINE_KEY, String(fineMs))
			set({ fineMs })
		},
		setCoarseSec: (sec) => {
			const coarseSec = clampCoarse(sec)
			localStorage.setItem(COARSE_KEY, String(coarseSec))
			set({ coarseSec })
		},
		stepRate: (dir) => {
			const i = RATES.indexOf(get().rate)
			setRate(RATES[Math.min(RATES.length - 1, Math.max(0, i + dir))])
		},
		resetRate: () => setRate(1),
	}
})
