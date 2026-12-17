import { type Source, useTransport } from './store'

const fake = (time = 0, duration = 60) =>
	({
		play: vi.fn(async () => {}),
		pause: vi.fn(),
		playPause: vi.fn(async () => {}),
		stop: vi.fn(),
		setTime: vi.fn(),
		getCurrentTime: () => time,
		getDuration: () => duration,
		setPlaybackRate: vi.fn(),
	}) satisfies Source

beforeEach(() => {
	localStorage.clear()
	useTransport.setState({
		source: null,
		mix: null,
		pending: null,
		playing: false,
		currentTime: 0,
		duration: 0,
		rate: 1,
		fineMs: 500,
		coarseSec: 5,
	})
})

describe('transport', () => {
	it('steps the rate within its limits and resets to 1', () => {
		const s = fake()
		useTransport.getState().claim(s)
		useTransport.getState().stepRate(1)
		expect(useTransport.getState().rate).toBe(1.25)
		expect(s.setPlaybackRate).toHaveBeenLastCalledWith(1.25)
		for (let i = 0; i < 10; i++) useTransport.getState().stepRate(1)
		expect(useTransport.getState().rate).toBe(2)
		for (let i = 0; i < 10; i++) useTransport.getState().stepRate(-1)
		expect(useTransport.getState().rate).toBe(0.5)
		useTransport.getState().resetRate()
		expect(useTransport.getState().rate).toBe(1)
	})

	it('claim pauses the previous source and gives the new one the rate', () => {
		const a = fake()
		const b = fake(3, 20)
		useTransport.getState().claim(a)
		useTransport.getState().stepRate(1)
		useTransport.getState().claim(b)
		expect(a.pause).toHaveBeenCalledTimes(1)
		expect(b.setPlaybackRate).toHaveBeenLastCalledWith(1.25)
		expect(useTransport.getState()).toMatchObject({ source: b, currentTime: 3, duration: 20 })
	})

	it('claiming the same source again does not pause it', () => {
		const a = fake()
		useTransport.getState().claim(a)
		useTransport.getState().claim(a)
		expect(a.pause).not.toHaveBeenCalled()
	})

	it('release only clears the source that holds the transport', () => {
		const a = fake()
		const b = fake()
		useTransport.getState().claim(a)
		useTransport.getState().release(b)
		expect(useTransport.getState().source).toBe(a)
		useTransport.getState().release(a)
		expect(useTransport.getState().source).toBeNull()
	})

	it('seek clamps to the recording and moves the claimed source', () => {
		const s = fake(0, 60)
		useTransport.getState().claim(s)
		useTransport.getState().seek(12.5)
		expect(s.setTime).toHaveBeenLastCalledWith(12.5)
		useTransport.getState().seek(500)
		expect(s.setTime).toHaveBeenLastCalledWith(60)
		useTransport.getState().seek(-4)
		expect(s.setTime).toHaveBeenLastCalledWith(0)
	})

	it('seek does nothing with no source', () => {
		useTransport.getState().seek(5)
		expect(useTransport.getState().currentTime).toBe(0)
	})

	it('fine and coarse skips use the saved sizes', () => {
		const s = fake(0, 60)
		useTransport.getState().claim(s)
		useTransport.getState().sync({ currentTime: 10 })
		useTransport.getState().skipFine(1)
		expect(s.setTime).toHaveBeenLastCalledWith(10.5)
		useTransport.getState().skipCoarse(-1)
		expect(s.setTime).toHaveBeenLastCalledWith(5.5)
		useTransport.getState().setFineMs(250)
		useTransport.getState().setCoarseSec(100)
		expect(useTransport.getState()).toMatchObject({ fineMs: 250, coarseSec: 59 })
		expect(localStorage.getItem('audio.fineMs')).toBe('250')
		expect(localStorage.getItem('audio.coarseSec')).toBe('59')
	})

	it('toggle and stop drive the claimed source', () => {
		const s = fake()
		useTransport.getState().claim(s)
		useTransport.getState().toggle()
		expect(s.playPause).toHaveBeenCalledTimes(1)
		useTransport.getState().sync({ playing: true, currentTime: 9 })
		useTransport.getState().stop()
		expect(s.stop).toHaveBeenCalledTimes(1)
		expect(useTransport.getState()).toMatchObject({ playing: false, currentTime: 0 })
	})

	it('playAt takes the transport for the mix, seeks and plays it', () => {
		const track = fake()
		const mix = fake()
		useTransport.getState().claim(track)
		useTransport.getState().setMix(mix)
		useTransport.getState().playAt(12.5)
		expect(useTransport.getState().source).toBe(mix)
		expect(track.pause).toHaveBeenCalled()
		expect(mix.setTime).toHaveBeenCalledWith(12.5)
		expect(mix.play).toHaveBeenCalledTimes(1)
		expect(useTransport.getState().currentTime).toBe(12.5)
	})

	it('playAt before the mix has loaded starts there once the mix reports ready', () => {
		const mix = fake(0, 0)
		useTransport.setState({ duration: 30 })
		useTransport.getState().setMix(mix)
		useTransport.getState().playAt(12.5)
		expect(mix.setTime).not.toHaveBeenCalled()
		expect(mix.play).not.toHaveBeenCalled()
		expect(useTransport.getState()).toMatchObject({ source: mix, pending: 12.5, currentTime: 12.5, duration: 30 })
		useTransport.getState().sync({ currentTime: 0 })
		expect(mix.play).not.toHaveBeenCalled()
		useTransport.getState().sync({ duration: 60 })
		expect(mix.setTime).toHaveBeenCalledWith(12.5)
		expect(mix.play).toHaveBeenCalledTimes(1)
		expect(useTransport.getState()).toMatchObject({ pending: null, duration: 60 })
	})

	it('never takes 0 as a duration', () => {
		useTransport.getState().claim(fake(0, 45))
		useTransport.getState().claim(fake(0, 0))
		useTransport.getState().sync({ duration: 0 })
		expect(useTransport.getState().duration).toBe(45)
	})

	it('claiming another source drops a pending start', () => {
		const mix = fake(0, 0)
		useTransport.getState().setMix(mix)
		useTransport.getState().playAt(5)
		useTransport.getState().claim(fake())
		expect(useTransport.getState().pending).toBeNull()
	})

	it('catches a refused play', async () => {
		const mix = { ...fake(), play: vi.fn(() => Promise.reject(new Error('NotAllowedError'))) }
		useTransport.getState().setMix(mix)
		useTransport.getState().playAt(2)
		expect(mix.play).toHaveBeenCalledTimes(1)
		await Promise.resolve()
	})

	it('playAt with no mix plays whatever holds the transport', () => {
		const track = fake()
		useTransport.setState({ mix: null })
		useTransport.getState().claim(track)
		useTransport.getState().playAt(3)
		expect(track.setTime).toHaveBeenCalledWith(3)
		expect(track.play).toHaveBeenCalledTimes(1)
	})
})
