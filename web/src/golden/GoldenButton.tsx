import { Link, useNavigate } from 'react-router'
import { useCreateGolden, useGolden, useImportGolden } from '../api/golden'

const look = 'btn'

export const goldenPath = (sha256: string) => `/recordings/${sha256}/golden`

// Opens the recording's golden record, or makes the draft from `runId` when there is none.
export default function GoldenButton({ sha256, runId }: { sha256: string; runId: number }) {
	const { data, isPending } = useGolden(sha256)
	const create = useCreateGolden(sha256)
	const bring = useImportGolden(sha256)
	const navigate = useNavigate()
	const busy = create.isPending || bring.isPending
	const error = create.error ?? bring.error
	if (isPending) return null
	if (data?.origin === 'imported') {
		return (
			<Link to={goldenPath(sha256)} className={look}>
				View golden record (test data)
			</Link>
		)
	}
	if (data) {
		return (
			<Link to={goldenPath(sha256)} className={look}>
				Open golden record
			</Link>
		)
	}
	return (
		<>
			<button
				type="button"
				className={look}
				disabled={busy}
				onClick={() => create.mutate(runId, { onSuccess: () => navigate(goldenPath(sha256)) })}
			>
				Create golden record
			</button>
			<label className={`${look} cursor-pointer has-disabled:opacity-40`}>
				Import a transcript
				<input
					type="file"
					accept=".json,application/json"
					className="sr-only"
					disabled={busy}
					onChange={(e) => {
						const file = e.target.files?.[0]
						e.target.value = ''
						if (file) bring.mutate({ runId, file }, { onSuccess: () => navigate(goldenPath(sha256)) })
					}}
				/>
			</label>
			{error && <span className="text-[13px] text-bad">{error.message}</span>}
		</>
	)
}
