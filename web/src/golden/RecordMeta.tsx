import { type GoldenEdit, type GoldenVersion, useGoldenHistory, versionNumber } from '../api/golden'
import { when } from '../lib/fmt'

interface Props {
	sha256: string
	version: GoldenVersion
	busy: boolean
	onEdit: (edit: GoldenEdit) => void
}

export function HistoryLine({ sha256, version }: Pick<Props, 'sha256' | 'version'>) {
	const { data: history = [] } = useGoldenHistory(sha256)
	const n = versionNumber(history, version.id)
	return (
		<p className="text-[13px] text-dim">
			{n === null ? 'Version' : `Version ${n} of ${history.length}`}, saved at {when(version.createdAt)}, from run{' '}
			{version.fromRunId}.
		</p>
	)
}

export default function RecordMeta({ version, busy, onEdit }: Props) {
	const { note, complete } = version.doc
	return (
		<div className="flex flex-col gap-2">
			<label className="flex items-center gap-2 text-[13px]">
				<input
					type="checkbox"
					role="switch"
					aria-checked={complete}
					checked={complete}
					// Not `disabled`: a disabled control loses the focus, and the editing keys work from here.
					aria-disabled={busy}
					className={busy ? 'opacity-50' : undefined}
					onChange={(e) => !busy && onEdit({ op: 'setComplete', complete: e.target.checked })}
				/>
				Complete
			</label>
			<textarea
				key={note}
				aria-label="Note"
				placeholder="Note"
				defaultValue={note}
				rows={3}
				className="border border-line bg-bg px-2 py-1 text-[13px]"
				onBlur={(e) => e.currentTarget.value !== note && onEdit({ op: 'setNote', note: e.currentTarget.value })}
			/>
		</div>
	)
}
