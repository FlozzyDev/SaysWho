import { type GoldenVersion, useGolden } from '../api/golden'
import { useRunScore } from '../api/score'

// The golden record and the run's score against it; the score is asked for only once a golden record exists.
export function useScoreView(sha256: string, runId: number) {
	const golden = useGolden(sha256)
	const score = useRunScore(runId, Boolean(golden.data))
	return {
		golden: golden.data,
		score: score.data,
		error: golden.error ?? score.error,
		pending: golden.isPending || (Boolean(golden.data) && score.isPending),
	}
}

export const NEEDS_GOLDEN = 'Scoring this run needs a golden record of the recording.'

export const goldenLabelOf = (golden: GoldenVersion, speaker: string) =>
	golden.doc.speakers.find((s) => s.speaker === speaker)?.label ?? `Speaker ${speaker.replace('speaker_', '')}`
