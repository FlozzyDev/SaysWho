// Transcript characters per prompt. The engine takes 12000 tokens (MAX_PROMPT_TOKENS). Timed, labelled lines
// run about 3 characters a token, so 30000 characters is near 10000 tokens; the task's own text and a
// question of at most 500 characters add under 1500 characters (500 tokens), leaving 1500 tokens spare.
export const PART_BUDGET = 30000

// Consecutive runs of whole lines, each at most `budget` characters as joined with newlines. A line longer
// than the budget is a part of its own; a line is never split.
export function parts(lines, budget) {
	const out = []
	let current = []
	let size = 0
	for (const line of lines) {
		const added = current.length ? line.length + 1 : line.length
		if (current.length && size + added > budget) {
			out.push(current)
			current = []
			size = 0
		}
		size += current.length ? line.length + 1 : line.length
		current.push(line)
	}
	if (current.length || !out.length) out.push(current)
	return out
}
