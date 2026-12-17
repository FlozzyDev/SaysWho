import { useQuery } from '@tanstack/react-query'
import { getJson } from './client'

export type DiffSide = { w: string; start: number; speaker: string }

export type DiffCell = {
	type: 'same' | 'wrong' | 'missed' | 'extra'
	golden?: DiffSide
	run?: DiffSide
	speakerWrong?: true
}

// A right or wrong result always has the run speaker it came from; a missed one may have none.
export type IdentitySpeaker = { speaker: string; entityId: number; got: number | null } & (
	| { result: 'right' | 'wrong'; run: string }
	| { result: 'missed'; run: string | null }
)

export type NameSpeaker = {
	speaker: string
	expected: string
	run: string
	name: string | null
	result: 'right' | 'wrong' | 'silent'
}

export type RunScore = {
	// Both rates are null when no golden word is left to score.
	words: {
		wer: number | null
		hits: number
		substitutions: number
		deletions: number
		insertions: number
		words: number
	}
	speakers: { cpwer: number | null }
	count: { golden: number; run: number; right: boolean }
	mapping: {
		pairs: { run: string; golden: string; words: number }[]
		unmatchedRun: string[]
		unmatchedGolden: string[]
	}
	identity: {
		right: number
		wrong: number
		missed: number
		total: number
		speakers: IdentitySpeaker[]
	}
	diff: DiffCell[]
	// The language model's names against the golden names; only when the run has a speakers analysis.
	names?: { analysisId: number; right: number; wrong: number; silent: number; speakers: NameSpeaker[] }
	goldenVersion: number
}

// Under ['scores'] so that every golden edit, which invalidates the scoreboard, also refreshes this.
export const useRunScore = (runId: number, enabled: boolean) =>
	useQuery({
		queryKey: ['scores', 'run', runId],
		queryFn: () => getJson<RunScore>(`/api/runs/${runId}/score`),
		enabled,
	})
