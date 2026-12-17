// A WAV file of 16-bit samples (or 32-bit float), with an extra chunk before the data as some writers add.
export function wav(samples, { channels = 1, rate = 16000, float = false, extra = false } = {}) {
	const width = float ? 4 : 2
	const data = Buffer.alloc(samples.length * width)
	samples.forEach((v, i) => {
		if (float) data.writeFloatLE(v, i * 4)
		else data.writeInt16LE(Math.round(v * 32767), i * 2)
	})
	const fmt = Buffer.alloc(24)
	fmt.write('fmt ', 0, 'ascii')
	fmt.writeUInt32LE(16, 4)
	fmt.writeUInt16LE(float ? 3 : 1, 8)
	fmt.writeUInt16LE(channels, 10)
	fmt.writeUInt32LE(rate, 12)
	fmt.writeUInt32LE(rate * channels * width, 16)
	fmt.writeUInt16LE(channels * width, 20)
	fmt.writeUInt16LE(width * 8, 22)
	const list = extra ? Buffer.from('LIST\x03\x00\x00\x00abc\x00', 'binary') : Buffer.alloc(0)
	const head = Buffer.alloc(8)
	head.write('data', 0, 'ascii')
	head.writeUInt32LE(data.length, 4)
	const riff = Buffer.alloc(12)
	riff.write('RIFF', 0, 'ascii')
	riff.writeUInt32LE(4 + fmt.length + list.length + head.length + data.length, 4)
	riff.write('WAVE', 8, 'ascii')
	return Buffer.concat([riff, fmt, list, head, data])
}
