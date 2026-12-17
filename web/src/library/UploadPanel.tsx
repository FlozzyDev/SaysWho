import { useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { isNetworkError, type Job, type UploadFields, useJob, useJobs, useUpload } from '../api/recordings'

const stepWords = {
	probe: 'reading the file',
	speakers: 'finding speakers',
	transcript: 'transcribing',
	identity: 'identifying speakers',
}

const empty: UploadFields = { method: 'fusion', speakers: '', maxSpeakers: '', people: '', first: '', identity: true }

const field = 'mt-1.5 border border-line bg-bg px-2 py-0.5 text-ink'

export function statusLine(job: Job): string {
	if (job.state === 'queued') return 'Waiting for another recording to finish'
	if (job.state === 'running') return `Working: ${job.step ? stepWords[job.step] : 'starting'}`
	return job.state === 'done' ? 'Done' : (job.error ?? 'The job failed')
}

// The form's own refusals, so a typo does not cost a whole upload.
function problem(f: UploadFields): string | null {
	const names = f.people
		.split(',')
		.map((n) => n.trim().toLowerCase())
		.filter(Boolean)
	const first = f.first.trim().toLowerCase()
	if (f.people.trim() && names.length === 0) return 'People needs at least one name'
	if (first && names.length > 0 && !names.includes(first)) return 'First speaker must be one of the people'
	if (!f.identity && (names.length > 0 || first)) return 'People and first speaker need identity on'
	return null
}

export default function UploadPanel() {
	const qc = useQueryClient()
	const navigate = useNavigate()
	const upload = useUpload()
	const [file, setFile] = useState<File | null>(null)
	const [fields, setFields] = useState<UploadFields>(empty)
	const [jobId, setJobId] = useState<number | null>(null)
	const { data: job, error: jobError } = useJob(jobId)
	const { data: jobs } = useJobs()
	const lost = jobError && !isNetworkError(jobError)

	const busy = upload.isPending || (!lost && (job?.state === 'queued' || job?.state === 'running'))
	const refused = problem(fields)
	const set = <K extends keyof UploadFields>(key: K, value: UploadFields[K]) =>
		setFields((f) => ({ ...f, [key]: value }))

	useEffect(() => {
		if (jobId !== null || upload.isPending) return
		const running = jobs?.find((j) => j.kind === 'upload' && (j.state === 'queued' || j.state === 'running'))
		if (running) setJobId(running.id)
	}, [jobs, jobId, upload.isPending])

	useEffect(() => {
		if (job?.state !== 'done' || !job.result) return
		const { sha256 } = job.result
		Promise.all([
			qc.invalidateQueries({ queryKey: ['recordings'] }),
			qc.invalidateQueries({ queryKey: ['people'] }),
		]).then(() => navigate(`/recordings/${sha256}`))
	}, [job, qc, navigate])

	const submit = (e: FormEvent) => {
		e.preventDefault()
		if (!file || refused) return
		setJobId(null)
		upload.mutate({ file, fields }, { onSuccess: ({ jobId }) => setJobId(jobId) })
	}

	const message = upload.isError ? upload.error.message : lost ? jobError.message : job ? statusLine(job) : null
	const failed = upload.isError || lost || job?.state === 'error'

	return (
		<form onSubmit={submit} className="hud mb-6 border border-line bg-panel p-5">
			<fieldset disabled={busy} className="flex flex-wrap items-end gap-x-5 gap-y-4">
				<label className="label flex flex-col">
					Audio file
					<input
						type="file"
						accept="audio/*,video/*"
						className="mt-1.5 text-ink file:mr-3 file:h-[30px] file:cursor-pointer file:border file:border-solid file:border-edge file:bg-bg file:px-3 file:font-mono file:text-[11px] file:uppercase file:tracking-[0.14em] file:text-ink hover:file:border-ink"
						onChange={(e) => setFile(e.target.files?.[0] ?? null)}
					/>
				</label>
				<label className="label flex flex-col">
					Transcript method
					<select
						className={field}
						value={fields.method}
						onChange={(e) => set('method', e.target.value as UploadFields['method'])}
					>
						<option value="fusion">fusion</option>
						<option value="mixAssign">mixAssign</option>
					</select>
				</label>
				<label className="label flex flex-col">
					Exact speakers
					<input
						className={`${field} w-20`}
						type="number"
						min={1}
						max={4}
						value={fields.speakers}
						onChange={(e) => set('speakers', e.target.value)}
					/>
				</label>
				<label className="label flex flex-col">
					At most speakers
					<input
						className={`${field} w-20`}
						type="number"
						min={1}
						max={4}
						value={fields.maxSpeakers}
						onChange={(e) => set('maxSpeakers', e.target.value)}
					/>
				</label>
				<label className="label flex flex-col">
					People (comma separated)
					<input className={field} value={fields.people} onChange={(e) => set('people', e.target.value)} />
				</label>
				<label className="label flex flex-col">
					Speaks first
					<input className={field} value={fields.first} onChange={(e) => set('first', e.target.value)} />
				</label>
				<label className="flex h-[30px] items-center gap-2 text-[13px]">
					<input type="checkbox" checked={fields.identity} onChange={(e) => set('identity', e.target.checked)} />
					Identify speakers
				</label>
				<button type="submit" className="btn-solid" disabled={!file || !!refused}>
					Upload
				</button>
			</fieldset>
			{busy && <p className="mt-2 text-sm text-dim">Another upload is in progress.</p>}
			{refused && <p className="mt-2 text-sm text-bad">{refused}</p>}
			{message && (
				<p role="status" className={failed ? 'mt-2 text-sm text-bad' : 'mt-2 text-sm'}>
					{message}
				</p>
			)}
		</form>
	)
}
