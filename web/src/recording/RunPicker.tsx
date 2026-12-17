import type { RecordingDetail } from '../api/recording'
import { fmtDate } from '../lib/fmt'

interface Props {
	runs: RecordingDetail['runs']
	value: number
	onPick: (id: number) => void
}

export default function RunPicker({ runs, value, onPick }: Props) {
	if (runs.length < 2) return null
	return (
		<select
			aria-label="Run"
			className="border border-line bg-bg px-2 py-0.5 text-[13px]"
			value={value}
			onChange={(e) => onPick(Number(e.target.value))}
		>
			{runs.map((r) => (
				<option key={r.id} value={r.id}>
					{r.method}, {fmtDate(r.createdAt)}
				</option>
			))}
		</select>
	)
}
