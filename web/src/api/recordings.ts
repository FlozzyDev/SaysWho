import { useMutation, useQuery } from '@tanstack/react-query'
import { getJson, postBody } from './client'

export type Kind = 'A' | 'B' | 'C'

export type Recording = {
	sha256: string
	name: string | null
	createdAt: string
	runCount: number
	kind: Kind | null
	duration: number | null
	narrowband: boolean
	golden: { complete: boolean } | null
	latest: {
		runId: number
		method: string
		createdAt: string
		speakers: number
		labels: Record<string, string>
	} | null
}

export type Job = {
	id: number
	kind: string
	state: 'queued' | 'running' | 'done' | 'error'
	step: 'probe' | 'speakers' | 'transcript' | 'identity' | null
	result: { sha256: string; runId: number } | null
	error: string | null
}

export type UploadFields = {
	method: 'fusion' | 'mixAssign'
	speakers: string
	maxSpeakers: string
	people: string
	first: string
	identity: boolean
}

export const useRecordings = () =>
	useQuery({ queryKey: ['recordings'], queryFn: () => getJson<Recording[]>('/api/recordings') })

// The one place that knows how a file is sent to the server.
export function sendUpload(file: File, fields: UploadFields) {
	const query = new URLSearchParams({ filename: file.name, method: fields.method })
	query.set('identity', fields.identity ? 'on' : 'off')
	for (const key of ['speakers', 'maxSpeakers', 'people', 'first'] as const) {
		if (fields[key].trim()) query.set(key, fields[key].trim())
	}
	return postBody<{ jobId: number }>(`/api/uploads?${query}`, file)
}

export const useUpload = () =>
	useMutation({ mutationFn: (v: { file: File; fields: UploadFields }) => sendUpload(v.file, v.fields) })

// A failed fetch (the network) is a TypeError and polling goes on; an answer from the server, such as 404 for a
// job the restarted API no longer knows, stops it.
export const isNetworkError = (e: unknown): boolean => e instanceof TypeError

export const useJob = (id: number | null) =>
	useQuery({
		queryKey: ['jobs', id],
		queryFn: () => getJson<Job>(`/api/jobs/${id}`),
		enabled: id !== null,
		retry: (count, e) => isNetworkError(e) && count < 3,
		refetchInterval: (q) => {
			const { data, error } = q.state
			if (error && !isNetworkError(error)) return false
			return data?.state === 'done' || data?.state === 'error' ? false : 1000
		},
	})

export const useJobs = () => useQuery({ queryKey: ['jobs'], queryFn: () => getJson<Job[]>('/api/jobs'), gcTime: 0 })
