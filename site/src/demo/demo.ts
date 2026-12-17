import raw from './panel.json'

export interface DemoTurn {
	speaker: string
	label: string
	start: number
	// [word, start, end]
	words: [string, number, number][]
}

export interface Demo {
	name: string
	duration: number
	method: string
	timings: Record<string, number>
	report: { container: string; codec: string; channels: number; sample_rate: number }
	lanes: { id: string; label: string; peaks: number[] }[]
	turns: DemoTurn[]
	people: {
		speaker: string
		label: string
		status: string
		sim: number
		margin: number
		rule: string | null
		seconds: number
	}[]
}

// A real run of the pipeline on a two-minute scripted call read by four text-to-speech voices.
export const demo = raw as unknown as Demo

export const wordCount = demo.turns.reduce((n, t) => n + t.words.length, 0)

export function turnAt(seconds: number): number {
	let at = 0
	for (let i = 0; i < demo.turns.length; i++) if (demo.turns[i].start <= seconds) at = i
	return at
}
