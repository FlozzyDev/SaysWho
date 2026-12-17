import { Link, useParams } from 'react-router'
import { useGolden } from '../api/golden'
import { recordingName, useRecording } from '../api/recording'
import Editor from '../golden/Editor'
import GoldenButton from '../golden/GoldenButton'
import ReadOnly from '../golden/ReadOnly'

const title = 'font-display text-[28px] font-semibold'

export default function Golden() {
	const { sha256 = '' } = useParams()
	const recording = useRecording(sha256)
	const golden = useGolden(sha256)

	if (recording.isPending || golden.isPending) return <h1 className={title}>Golden record</h1>
	const error = recording.error ?? golden.error
	if (error || !recording.data?.recording) {
		return (
			<>
				<h1 className={title}>Golden record</h1>
				<p className="mt-4 text-bad">{error?.message ?? 'no such recording'}</p>
			</>
		)
	}

	const { recording: r, run } = recording.data
	return (
		<div className="flex flex-col gap-4">
			<header className="flex flex-wrap items-center gap-3">
				<h1 className={title}>Golden record: {recordingName(r)}</h1>
				<Link
					to={`/recordings/${sha256}`}
					className="text-[13px] text-ink underline decoration-edge underline-offset-4 hover:decoration-ink"
				>
					Back to the recording
				</Link>
			</header>
			{golden.data?.origin === 'imported' ? (
				<ReadOnly sha256={sha256} version={golden.data} />
			) : golden.data ? (
				<Editor sha256={sha256} version={golden.data} duration={r.duration} />
			) : (
				<div className="flex items-center gap-3">
					<p>This recording has no golden record yet.</p>
					{run && <GoldenButton sha256={sha256} runId={run.id} />}
				</div>
			)}
		</div>
	)
}
