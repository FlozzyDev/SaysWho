import { useRecordings } from '../api/recordings'
import RecordingsTable from '../library/RecordingsTable'
import UploadPanel from '../library/UploadPanel'

export default function Recordings() {
	const { data, error, isPending } = useRecordings()

	return (
		<>
			<h1 className="font-display text-[28px] font-semibold uppercase">Recordings</h1>
			<div className="mt-4">
				<UploadPanel />
			</div>
			{isPending ? (
				<p className="text-dim">Loading...</p>
			) : error ? (
				<p className="text-bad">{error.message}</p>
			) : data.length === 0 ? (
				<p className="text-dim">No recordings yet. Choose an audio file above and upload it.</p>
			) : (
				<RecordingsTable recordings={data} />
			)}
		</>
	)
}
