export const byTime = (words) => [...words].sort((a, b) => a.start - b.start || a.end - b.end)

export const mid = (w) => (w.start + w.end) / 2

export const clock = (seconds) => {
	const s = Math.floor(seconds)
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export const text = (words) => words.map((x) => x.w).join(' ')

export function turns(words, gap = 0.8) {
	const out = []
	for (const word of byTime(words)) {
		const cur = out.at(-1)
		if (cur && cur.speaker === word.speaker && word.start - cur.end <= gap) {
			cur.words.push(word)
			cur.end = Math.max(cur.end, word.end)
			cur.text = text(cur.words)
		} else {
			out.push({ speaker: word.speaker, start: word.start, end: word.end, text: word.w, words: [word] })
		}
	}
	return out
}
