import type { DiffCell } from '../api/score'

// goldenSpeaker is null only for a row with no golden word in it, which happens when the diff holds nothing but extras.
export type DiffRow = { goldenSpeaker: string | null; cells: DiffCell[] }

// A new row starts at each change of golden speaker. Extra words have no golden side, so they join the row they fall
// in; extras before the first golden word open the first row, which takes the speaker of the golden word that follows.
export function diffRows(diff: DiffCell[]): DiffRow[] {
	const rows: DiffRow[] = []
	for (const cell of diff) {
		const row = rows.at(-1)
		const speaker = cell.golden?.speaker
		if (!row) rows.push({ goldenSpeaker: speaker ?? null, cells: [cell] })
		else if (speaker === undefined || speaker === row.goldenSpeaker) row.cells.push(cell)
		else if (row.goldenSpeaker === null) {
			row.goldenSpeaker = speaker
			row.cells.push(cell)
		} else rows.push({ goldenSpeaker: speaker, cells: [cell] })
	}
	return rows
}

export const isDifference = (cell: DiffCell) => cell.type !== 'same' || Boolean(cell.speakerWrong)

export const hasDifference = (row: DiffRow) => row.cells.some(isDifference)

// The run speakers heard in a row, in order of first word.
export const runSpeakersOf = (row: DiffRow) => [...new Set(row.cells.flatMap((c) => (c.run ? [c.run.speaker] : [])))]
