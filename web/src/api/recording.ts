import { useQuery } from '@tanstack/react-query'
import { getJson } from './client'
import type { Kind } from './recordings'

export type Word = { w: string; start: number; end: number; p: number; speaker: string; overlap?: boolean }

export type Turn = { speaker: string; label: string; start: number; end: number; text: string; words: Word[] }

// `label` is sent when `entityId` is set; null once that entity is gone from the bank.
export type Signal = {
	signal: string
	weight: number
	fired: boolean
	entityId: number | null
	evidence: string | null
	label?: string | null
}

export type RunPerson = {
	speaker: string
	entityId: number | null
	label: string
	status: 'known' | 'new' | 'unsure'
	sim: number | null
	margin: number | null
	rule: string | null
	trail: Signal[]
	saved: boolean
	seconds: number
	candidate: number | null
	candidateLabel?: string | null
	note: string | null
}

export type Suggestion = { speaker: string; entityId: number; name: string; source: string; evidence: string }

export type Segment = { speaker: string; start: number; end: number }

export type Run = {
	id: number
	method: string
	createdAt: string
	sha256: string
	kind: Kind
	duration: number
	speakers: { id: string; seconds: number; share: number }[]
	timeline: Segment[]
	overlaps: { start: number; end: number; speakers: string[] }[]
	dropped: { seconds: number }[]
	turns: Turn[]
	// Empty for a run made with identity off.
	people: RunPerson[]
	suggestions: Suggestion[]
	// Milliseconds per stage.
	timings: Record<string, number>
	tracks: string[]
	unassigned: number
}

export type FileReport = {
	container: string
	codec: string
	channels: number
	sample_rate: number
	duration: number
	reason: string
	narrowband: boolean
}

export type RecordingDetail = {
	recording: {
		sha256: string
		name: string | null
		createdAt: string
		duration: number
		kind: Kind | null
		report: FileReport
	}
	runs: { id: number; method: string; createdAt: string; speakers: number }[]
	run: Run | null
}

// Switching runs keeps the shown run until the next arrives, so the players stay mounted; another recording does not.
export const useRecording = (sha256: string, runId?: number) =>
	useQuery({
		queryKey: ['recordings', sha256, runId ?? 'latest'],
		queryFn: () => getJson<RecordingDetail>(`/api/recordings/${sha256}${runId === undefined ? '' : `?run=${runId}`}`),
		placeholderData: (previous, query) => (query?.queryKey[1] === sha256 ? previous : undefined),
	})

export const recordingName = (r: RecordingDetail['recording']) => r.name ?? r.sha256.slice(0, 8)

export const mixUrl = (sha256: string) => `/api/recordings/${sha256}/audio`
export const trackUrl = (runId: number, speaker: string) => `/api/runs/${runId}/tracks/${speaker}`
export const mixPeaksUrl = (sha256: string) => `/api/recordings/${sha256}/peaks`
export const trackPeaksUrl = (runId: number, speaker: string) => `${trackUrl(runId, speaker)}/peaks`

// Live label for a speaker: from the people when identity ran, else from the turns, else "Speaker N".
export const labelOf = (run: Run, speaker: string) =>
	run.people.find((p) => p.speaker === speaker)?.label ??
	run.turns.find((t) => t.speaker === speaker)?.label ??
	`Speaker ${speaker.replace('speaker_', '')}`
