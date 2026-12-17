import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { del, getJson, patchJson, postJson } from './client'

export type PersonRecording = { sha256: string; name: string | null; runId: number; speaker: string }

export type Person = {
	id: number
	label: string
	name: string | null
	samples: number
	createdAt: string
	recordings: PersonRecording[]
}

export const usePeople = () => useQuery({ queryKey: ['people'], queryFn: () => getJson<Person[]>('/api/people') })

function useChange<V, R>(run: (v: V) => Promise<R>) {
	const qc = useQueryClient()
	return useMutation({
		mutationFn: run,
		onSuccess: () =>
			Promise.all([qc.invalidateQueries({ queryKey: ['people'] }), qc.invalidateQueries({ queryKey: ['recordings'] })]),
	})
}

export const useRenamePerson = () =>
	useChange(({ id, name }: { id: number; name: string }) => patchJson<Person>(`/api/people/${id}`, { name }))

export const useMergePerson = () =>
	useChange(({ id, into }: { id: number; into: number }) => postJson<Person>(`/api/people/${id}/merge`, { into }))

export const useDeletePerson = () => useChange((id: number) => del<{ ok: true }>(`/api/people/${id}`))
