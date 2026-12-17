// Parses one `Range: bytes=...` header against a file of `size` bytes. Returns {start, end} with `end` inclusive,
// undefined to send the whole file (no header, or one we do not support: bad syntax, several ranges, another unit),
// or null when the range is well formed but past the end (416).
export function parseRange(header, size) {
	const match = header == null ? null : /^bytes=(\d*)-(\d*)$/.exec(header.trim())
	if (!match) return undefined
	const [, from, to] = match
	if (from === '' && to === '') return undefined
	if (from === '') {
		const suffix = Number(to)
		if (suffix === 0 || size === 0) return null
		return { start: Math.max(size - suffix, 0), end: size - 1 }
	}
	const start = Number(from)
	if (to !== '' && Number(to) < start) return undefined
	if (start >= size) return null
	return { start, end: to === '' ? size - 1 : Math.min(Number(to), size - 1) }
}
