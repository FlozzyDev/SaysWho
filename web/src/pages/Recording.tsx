import { Link, useParams, useSearchParams } from 'react-router'
import AnalysisPanel from '../analysis/AnalysisPanel'
import { recordingName, useRecording } from '../api/recording'
import SpeakerField, { canDraw3d } from '../field/SpeakerField'
import GoldenButton from '../golden/GoldenButton'
import FileReport from '../recording/FileReport'
import Leftovers from '../recording/Leftovers'
import PeopleCards from '../recording/PeopleCards'
import Players from '../recording/Players'
import RunPicker from '../recording/RunPicker'
import Transcript from '../recording/Transcript'
import Differences from '../score/Differences'
import ScorePanel from '../score/ScorePanel'
import ViewTabs, { viewOf, withParam } from '../score/ViewTabs'

const title = 'font-display text-[28px] font-semibold'
const heading = 'label'

function Missing({ sha256, wanted, message }: { sha256: string; wanted: string | null; message: string }) {
	return (
		<>
			<h1 className={title}>Recording</h1>
			{wanted !== null && message === 'no such run' ? (
				<p className="mt-4">
					This recording has no run {wanted}.{' '}
					<Link
						to={`/recordings/${sha256}`}
						className="text-ink underline decoration-edge underline-offset-4 hover:decoration-ink"
					>
						Show the latest run
					</Link>
				</p>
			) : (
				<p className="mt-4 text-bad">{message}</p>
			)}
		</>
	)
}

export default function Recording() {
	const { sha256 = '' } = useParams()
	const [params, setParams] = useSearchParams()
	const wanted = params.get('run')
	const { data, error, isPending } = useRecording(sha256, wanted === null ? undefined : Number(wanted))

	if (isPending) return <h1 className={title}>Recording</h1>
	if (error || !data?.recording) {
		return <Missing sha256={sha256} wanted={wanted} message={error?.message ?? 'no such recording'} />
	}

	const { recording, runs, run } = data
	const view = viewOf(params)
	return (
		<div className="flex flex-col gap-7">
			<header className="flex flex-col gap-2">
				<div className="flex flex-wrap items-center gap-3">
					<h1 className={title}>{recordingName(recording)}</h1>
					{run && (
						<RunPicker runs={runs} value={run.id} onPick={(id) => setParams(withParam(params, 'run', String(id)))} />
					)}
					{run && <GoldenButton sha256={recording.sha256} runId={run.id} />}
				</div>
				<FileReport report={recording.report} kind={run?.kind ?? recording.kind} timings={run?.timings} />
			</header>
			{run ? (
				<>
					<ScorePanel sha256={recording.sha256} run={run} />
					{canDraw3d() && <SpeakerField sha256={recording.sha256} run={run} />}
					<Players sha256={recording.sha256} run={run} />
					<section className="flex flex-col gap-2">
						<ViewTabs view={view} onView={(v) => setParams(withParam(params, 'view', v === 'diff' ? 'diff' : null))} />
						{view === 'diff' ? (
							<Differences sha256={recording.sha256} run={run} />
						) : (
							<>
								<Transcript turns={run.turns} />
								<Leftovers run={run} />
							</>
						)}
					</section>
					<section className="flex flex-col gap-2">
						<h2 className={heading}>People</h2>
						<PeopleCards run={run} />
					</section>
					<section className="flex flex-col gap-2">
						<h2 className={heading}>Analysis</h2>
						<AnalysisPanel runId={run.id} />
					</section>
				</>
			) : (
				<p className="text-dim">This recording has no runs yet.</p>
			)}
		</div>
	)
}
