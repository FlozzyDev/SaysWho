import { describe, expect, it } from 'vitest'
import { createPeaks, WavError, wavLayout } from './peaks.js'
import { wav } from './testWav.js'

const peaksOf = (file, count, cut = file.length) => {
	const layout = wavLayout(file, file.length)
	const peaks = createPeaks(layout, count)
	const body = file.subarray(layout.dataStart)
	for (let at = 0; at < body.length; at += cut) peaks.add(body.subarray(at, at + cut))
	return peaks.result(layout.sampleRate)
}

const twentyFourBit = wav([0])
twentyFourBit.writeUInt16LE(24, 34)

describe('wavLayout', () => {
	it('finds the format and the data, past a chunk of odd length', () => {
		const file = wav([0, 0.5, -0.5], { channels: 1, extra: true })
		expect(wavLayout(file, file.length)).toEqual({
			format: 1,
			channels: 1,
			sampleRate: 16000,
			bits: 16,
			dataStart: 12 + 24 + 12 + 8,
			dataBytes: 6,
		})
	})

	it('bounds an unset data size by the end of the file', () => {
		const file = wav([0.1, 0.2])
		file.writeUInt32LE(0xffffffff, 40)
		expect(wavLayout(file, file.length).dataBytes).toBe(4)
	})

	it.each([
		['not a WAV file', Buffer.from('ID3 this is an mp3 file')],
		['unsupported WAV format 1/24', twentyFourBit],
		['no WAV data chunk', wav([0]).subarray(0, 36)],
		['the WAV format chunk is cut short', wav([0]).subarray(0, 30)],
	])('refuses with "%s"', (message, file) => {
		expect(() => wavLayout(file, file.length)).toThrow(new WavError(message))
	})
})

describe('createPeaks', () => {
	it('keeps the lowest and highest sample of each stretch, and the duration', () => {
		const samples = [0.1, -0.2, 0.3, 0.05, -0.6, 0.2, 0.9, -0.1]
		expect(peaksOf(wav(samples), 4)).toEqual({
			duration: 8 / 16000,
			peaks: [
				[0.1, 0.3, 0.2, 0.9],
				[-0.2, 0, -0.6, -0.1],
			],
		})
	})

	it('gives the same answer however the bytes are cut, even mid-sample', () => {
		const samples = Array.from({ length: 1001 }, (_, i) => Math.sin(i / 7) * (i / 1001))
		const whole = peaksOf(wav(samples), 50)
		expect(peaksOf(wav(samples), 50, 3)).toEqual(whole)
		expect(peaksOf(wav(samples), 50, 1)).toEqual(whole)
		expect(whole.peaks[0]).toHaveLength(50)
		expect(whole.peaks[0][49]).toBeCloseTo(Math.max(...samples.slice(981)), 3)
	})

	it('folds the channels of a frame together and counts frames, not samples', () => {
		const stereo = [0.5, -0.25, 0, 0, 0.1, -0.75, 0, 0]
		expect(peaksOf(wav(stereo, { channels: 2, rate: 2 }), 2)).toEqual({
			duration: 2,
			peaks: [
				[0.5, 0.1],
				[-0.25, -0.75],
			],
		})
	})

	it('reads float samples, and gives one pair per frame to a file shorter than the count', () => {
		expect(peaksOf(wav([0.25, -0.125], { float: true }), 4000).peaks).toEqual([
			[0.25, 0],
			[0, -0.125],
		])
	})

	it('draws an empty file as one silent pair', () => {
		expect(peaksOf(wav([]), 10)).toEqual({ duration: 0, peaks: [[0], [0]] })
	})
})
