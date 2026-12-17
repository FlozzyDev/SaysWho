import { useQuery } from '@tanstack/react-query'
import { getJson } from './client'

export type MethodScore = {
	runId: number
	wer: number | null
	cpwer: number | null
	countRight: boolean
	identityRight: number
	identityTotal: number
}

export type Average = {
	recordings: number
	wer: number | null
	cpwer: number | null
	countRight: number
	identityRight: number
	identityTotal: number
}

export type Scores = {
	recordings: {
		sha256: string
		name: string | null
		kind: string | null
		duration: number | null
		complete: boolean
		methods: Record<string, MethodScore>
	}[]
	averages: Record<string, Average>
}

export const useScores = () => useQuery({ queryKey: ['scores'], queryFn: () => getJson<Scores>('/api/scores') })
