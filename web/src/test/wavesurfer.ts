// A stand-in for wavesurfer.js in page tests: a mix that has loaded 8 seconds. Use it with
// vi.mock('wavesurfer.js', () => import('../test/wavesurfer')); the regions plugin goes with it.
export default {
	create: () => ({
		on: vi.fn(),
		un: vi.fn(),
		load: vi.fn(async () => {}),
		destroy: vi.fn(),
		registerPlugin: vi.fn(() => ({ addRegion: vi.fn(), destroy: vi.fn() })),
		getDuration: () => 8,
		getCurrentTime: () => 0,
		setPlaybackRate: vi.fn(),
		pause: vi.fn(),
		play: vi.fn(async () => {}),
		setTime: vi.fn(),
	}),
}
