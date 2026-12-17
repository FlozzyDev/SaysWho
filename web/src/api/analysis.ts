import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getJson, postJson } from './client'

export const MAX_QUESTION = 500

export type Message = { role: string; content: string }

export type SpeakerFinding = {
	speaker: string
	label: string | null
	name: string | null
	evidence: string | null
}

export type Verdict = { speaker: string; name: string | null; known: string | null; verdict: string }

export type Analysis = {
	id: number
	task: 'summary' | 'speakers' | 'ask'
	title: string
	input: string | null
	model: string
	createdAt: string
	seconds: number
	// One message list, or one per call when the transcript was analysed in parts.
	prompt: Message[] | Message[][]
	result: (({ text: string } | { speakers: SpeakerFinding[]; verdicts: Verdict[] }) & { parts?: number }) | null
	output?: string
}

export type AnalysisRequest = { task: Analysis['task']; input?: string }

export const useAnalyses = (runId: number) =>
	useQuery({ queryKey: ['analyses', runId], queryFn: () => getJson<Analysis[]>(`/api/runs/${runId}/analyses`) })

export function useStartAnalysis(runId: number) {
	const qc = useQueryClient()
	return useMutation({
		mutationFn: (body: AnalysisRequest) => postJson<{ jobId: number }>(`/api/runs/${runId}/analyses`, body),
		onSuccess: () => qc.invalidateQueries({ queryKey: ['jobs'] }),
	})
}
