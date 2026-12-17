import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getJson, HttpError, postJson } from './client'

export type GoldenWord = { w: string; start: number; end: number; speaker: string; ignore?: boolean }

// `label` is the live label: the person's from the bank, else the typed name, else "Speaker N".
export type GoldenSpeaker = { speaker: string; entityId: number | null; name: string | null; label: string }

export type GoldenVersion = {
	id: number
	createdAt: string
	fromRunId: number
	origin: string
	complete: boolean
	doc: { words: GoldenWord[]; speakers: GoldenSpeaker[]; note: string; complete: boolean }
}

export type GoldenHistoryItem = { id: number; createdAt: string; complete: boolean; origin: string }

// `from` and `to` index doc.words; `to` is exclusive.
export type GoldenEdit =
	| { op: 'retext'; from: number; to: number; text: string }
	| { op: 'respeak'; from: number; to: number; speaker: string }
	| { op: 'setIgnore'; from: number; to: number; on: boolean }
	| { op: 'mergeSpeakers'; from: string; into: string }
	| { op: 'addSpeaker' }
	| { op: 'setIdentity'; speaker: string; entityId: number | null; name: string | null }
	| { op: 'setNote'; note: string }
	| { op: 'setComplete'; complete: boolean }
	// Saves a copy of an earlier version as the newest.
	| { op: 'restore'; version: number }

// The API allows this many speakers in a record.
export const MAX_SPEAKERS = 8

// The first speaker id the record does not list yet, as the API's addSpeaker picks it.
export function freeSpeaker(listed: string[]) {
	for (let n = 1; n <= MAX_SPEAKERS; n++) if (!listed.includes(`speaker_${n}`)) return `speaker_${n}`
	return null
}

const base = (sha256: string) => `/api/recordings/${sha256}/golden`
const goldenKey = (sha256: string) => ['golden', sha256]
const historyKey = (sha256: string) => ['golden', sha256, 'history']

// null when the recording has no golden record yet.
export const useGolden = (sha256: string) =>
	useQuery({
		queryKey: goldenKey(sha256),
		queryFn: () =>
			getJson<GoldenVersion>(base(sha256)).catch((err) => {
				if (err instanceof HttpError && err.status === 404) return null
				throw err
			}),
	})

// A version's number counted from the first (history is newest first), or null when it is not listed.
export function versionNumber(history: { id: number }[], id: number) {
	const at = history.findIndex((h) => h.id === id)
	return at < 0 ? null : history.length - at
}

export const useGoldenHistory = (sha256: string) =>
	useQuery({ queryKey: historyKey(sha256), queryFn: () => getJson<GoldenHistoryItem[]>(`${base(sha256)}/history`) })

function show(qc: QueryClient, sha256: string, version: GoldenVersion) {
	qc.setQueryData(goldenKey(sha256), version)
	return Promise.all([
		qc.invalidateQueries({ queryKey: historyKey(sha256) }),
		qc.invalidateQueries({ queryKey: ['recordings'] }),
		qc.invalidateQueries({ queryKey: ['scores'] }),
		qc.invalidateQueries({ queryKey: ['score'] }),
	])
}

export function useCreateGolden(sha256: string) {
	const qc = useQueryClient()
	return useMutation({
		mutationFn: (runId: number) => postJson<GoldenVersion>(base(sha256), { runId }),
		onSuccess: (version) => show(qc, sha256, version),
	})
}

// A transcript the user already has (speakers and turns) becomes the golden record as it stands.
export function useImportGolden(sha256: string) {
	const qc = useQueryClient()
	return useMutation({
		mutationFn: async ({ runId, file }: { runId: number; file: File }) => {
			let truth: unknown
			try {
				truth = JSON.parse(await file.text())
			} catch {
				throw new Error('That file is not a JSON transcript.')
			}
			return postJson<GoldenVersion>(base(sha256), { runId, truth })
		},
		onSuccess: (version) => show(qc, sha256, version),
	})
}

export const isStale = (err: unknown) => err instanceof HttpError && err.status === 409

// Each edit is based on the version on screen. A 409 means someone saved since; the page then shows theirs.
export function useGoldenEdit(sha256: string) {
	const qc = useQueryClient()
	return useMutation({
		mutationFn: (edit: GoldenEdit) => {
			const current = qc.getQueryData<GoldenVersion | null>(goldenKey(sha256))
			return postJson<GoldenVersion>(`${base(sha256)}/edits`, { base: current?.id, ...edit })
		},
		onSuccess: (version) => show(qc, sha256, version),
		onError: (err) => {
			if (!isStale(err)) return
			const latest = ((err as HttpError).body as { latest?: GoldenVersion } | null)?.latest
			return latest ? show(qc, sha256, latest) : qc.invalidateQueries({ queryKey: goldenKey(sha256) })
		},
	})
}
