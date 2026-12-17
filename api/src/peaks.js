// Min/max pairs drawn by the waveform, so the page never decodes the audio itself.

// How many min/max pairs a file is folded into, whatever its length: about one per pixel of a wide screen, twice over.
export const PEAK_COUNT = 4000
// Bytes read before the samples to find the format and the data chunk.
export const HEAD_BYTES = 64 * 1024

export class WavError extends Error {}

const PCM = 1
const FLOAT = 3
const EXTENSIBLE = 0xfffe

// Where the samples of a WAV file sit and how they are stored, from its first bytes and its size on disk. Throws on
// anything that is not 16-bit PCM or 32-bit float.
export function wavLayout(head, fileSize) {
	if (head.length < 12 || head.toString('ascii', 0, 4) !== 'RIFF' || head.toString('ascii', 8, 12) !== 'WAVE') {
		throw new WavError('not a WAV file')
	}
	let fmt
	for (let at = 12; at + 8 <= head.length; ) {
		const id = head.toString('ascii', at, at + 4)
		const size = head.readUInt32LE(at + 4)
		const body = at + 8
		if (id === 'fmt ') {
			if (body + 16 > head.length) throw new WavError('the WAV format chunk is cut short')
			let format = head.readUInt16LE(body)
			if (format === EXTENSIBLE) {
				if (body + 26 > head.length) throw new WavError('the WAV format chunk is cut short')
				format = head.readUInt16LE(body + 24)
			}
			fmt = {
				format,
				channels: head.readUInt16LE(body + 2),
				sampleRate: head.readUInt32LE(body + 4),
				bits: head.readUInt16LE(body + 14),
			}
		} else if (id === 'data') {
			if (!fmt) throw new WavError('the WAV data comes before its format')
			const known = (fmt.format === PCM && fmt.bits === 16) || (fmt.format === FLOAT && fmt.bits === 32)
			if (!known || fmt.channels < 1) throw new WavError(`unsupported WAV format ${fmt.format}/${fmt.bits}`)
			// Files written to a pipe leave the size unset, so the end of the file bounds it.
			const dataBytes = Math.min(size, fileSize - body)
			return { ...fmt, dataStart: body, dataBytes }
		}
		at = body + size + (size % 2)
	}
	throw new WavError('no WAV data chunk')
}

// Folds a stream of sample bytes, cut anywhere, into `count` min/max pairs over the whole file (fewer when the file
// has fewer frames). Channels are folded together.
export function createPeaks({ format, bits, channels, dataBytes }, count = PEAK_COUNT) {
	const width = bits / 8
	const frames = Math.floor(dataBytes / (width * channels))
	const bins = Math.max(1, Math.min(count, frames))
	const max = new Float64Array(bins)
	const min = new Float64Array(bins)
	let frame = 0
	let channel = 0
	let rest = Buffer.alloc(0)

	const read = format === FLOAT ? (b, i) => b.readFloatLE(i) : (b, i) => b.readInt16LE(i) / 32768

	return {
		add(chunk) {
			const bytes = rest.length ? Buffer.concat([rest, chunk]) : chunk
			const usable = bytes.length - (bytes.length % width)
			for (let i = 0; i < usable && frame < frames; i += width) {
				const v = read(bytes, i)
				const bin = Math.floor((frame * bins) / frames)
				if (v > max[bin]) max[bin] = v
				if (v < min[bin]) min[bin] = v
				if (++channel === channels) {
					channel = 0
					frame++
				}
			}
			rest = bytes.subarray(usable)
		},
		result(sampleRate) {
			const round = (v) => Math.round(v * 1000) / 1000
			return { duration: frames / sampleRate, peaks: [Array.from(max, round), Array.from(min, round)] }
		},
	}
}
