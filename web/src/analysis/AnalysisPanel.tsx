import { useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useEffect, useState } from 'react'
import { type AnalysisRequest, MAX_QUESTION, useAnalyses, useStartAnalysis } from '../api/analysis'
import { isNetworkError, useJob, useJobs } from '../api/recordings'
import ResultCard from './ResultCard'

const button = 'btn'

export default function AnalysisPanel({ runId }: { runId: number }) {
	const qc = useQueryClient()
	const { data: analyses } = useAnalyses(runId)
	const start = useStartAnalysis(runId)
	const [jobId, setJobId] = useState<number | null>(null)
	// The job list does not say which run a job is for, so one found there is called another's.
	const [adopted, setAdopted] = useState(false)
	const [question, setQuestion] = useState('')
	const { data: job, error: jobError } = useJob(jobId)
	const { data: jobs } = useJobs()
	const lost = jobError && !isNetworkError(jobError)

	const busy = start.isPending || (!lost && jobId !== null && job?.state !== 'done' && job?.state !== 'error')
	const asked = question.trim()
	const refused = asked.length > MAX_QUESTION ? `A question is at most ${MAX_QUESTION} characters` : null

	useEffect(() => {
		if (jobId !== null || start.isPending) return
		const running = jobs?.find((j) => j.kind === 'analysis' && (j.state === 'queued' || j.state === 'running'))
		if (running) {
			setJobId(running.id)
			setAdopted(true)
		}
	}, [jobs, jobId, start.isPending])

	useEffect(() => {
		if (job?.state !== 'done') return
		qc.invalidateQueries({ queryKey: ['analyses', runId] })
		qc.invalidateQueries({ queryKey: ['scores', 'run', runId] })
	}, [job?.state, qc, runId])

	const run = (body: AnalysisRequest, then?: () => void) => {
		setJobId(null)
		setAdopted(false)
		start.mutate(body, {
			onSuccess: ({ jobId }) => {
				setJobId(jobId)
				then?.()
			},
		})
	}
	const ask = (e: FormEvent) => {
		e.preventDefault()
		if (busy || !asked || refused) return
		run({ task: 'ask', input: asked }, () => setQuestion(''))
	}

	const error = start.isError
		? start.error.message
		: lost
			? jobError.message
			: job?.state === 'error'
				? job.error
				: null

	return (
		<div className="flex flex-col gap-3">
			<div className="flex flex-wrap items-end gap-3">
				<button type="button" className={button} disabled={busy} onClick={() => run({ task: 'summary' })}>
					Summarize
				</button>
				<button type="button" className={button} disabled={busy} onClick={() => run({ task: 'speakers' })}>
					Check speakers
				</button>
				<form onSubmit={ask} className="flex flex-wrap items-end gap-2">
					<label className="flex w-full flex-col sm:w-auto text-sm text-dim">
						Ask about this recording
						<input
							className="w-full border sm:w-96 border-line bg-bg px-2 py-0.5 text-ink"
							value={question}
							onChange={(e) => setQuestion(e.target.value)}
							disabled={busy}
						/>
					</label>
					<button type="submit" className={button} disabled={busy || !asked || !!refused}>
						Ask
					</button>
				</form>
			</div>
			{refused && <p className="text-sm text-bad">{refused}</p>}
			{busy && (
				<p role="status" className="text-sm text-dim">
					{adopted
						? 'Another analysis is running.'
						: job?.state === 'queued'
							? 'Waiting for another job to finish.'
							: 'Working on it. The first analysis loads the language model and takes longer.'}
				</p>
			)}
			{error && (
				<p role="alert" className="text-sm text-bad">
					{error}
				</p>
			)}
			{analyses && analyses.length > 0 && (
				<ul className="flex flex-col gap-2">
					{analyses.map((a) => (
						<ResultCard key={a.id} a={a} />
					))}
				</ul>
			)}
		</div>
	)
}
