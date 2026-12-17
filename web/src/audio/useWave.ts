import { useEffect, useRef, useState } from 'react'
import WaveSurfer from 'wavesurfer.js'
import { CANVAS_COLORS } from './colors'
import { type Patch, useTransport } from './store'

type Peaks = { duration: number; peaks: number[][] }

async function loadPeaks(url: string | undefined): Promise<Peaks | undefined> {
	if (!url) return undefined
	try {
		const res = await fetch(url)
		return res.ok ? ((await res.json()) as Peaks) : undefined
	} catch {
		return undefined
	}
}

interface Options {
	src: string
	// Where the API serves the file's min/max pairs; without them, or when they fail, wavesurfer decodes the file.
	peaks?: string
	height: number
	waveColor: string
	progressColor: string
}

// One wavesurfer instance per mount. Only the instance holding the transport reports its state to it.
export function useWave({ src, peaks, height, waveColor, progressColor }: Options) {
	const container = useRef<HTMLDivElement>(null)
	const [ws, setWs] = useState<WaveSurfer | null>(null)

	useEffect(() => {
		if (!container.current) return
		const w = WaveSurfer.create({
			container: container.current,
			height,
			waveColor,
			progressColor,
			cursorColor: CANVAS_COLORS.dim,
			barWidth: 1,
			barGap: 2,
		})
		const mine = () => useTransport.getState().source === w
		const sync = (p: Patch) => {
			if (mine()) useTransport.getState().sync(p)
		}
		w.on('ready', () => sync({ duration: w.getDuration() }))
		w.on('timeupdate', (t) => sync({ currentTime: t }))
		w.on('play', () => sync({ playing: true }))
		w.on('pause', () => sync({ playing: false }))
		w.on('finish', () => sync({ playing: false }))
		w.on('interaction', () => useTransport.getState().claim(w))
		let gone = false
		loadPeaks(peaks).then((drawn) => {
			if (!gone) w.load(src, drawn?.peaks, drawn?.duration).catch(() => {})
		})
		setWs(w)
		return () => {
			gone = true
			useTransport.getState().release(w)
			w.destroy()
			setWs(null)
		}
	}, [src, peaks, height, waveColor, progressColor])

	return { container, ws }
}
