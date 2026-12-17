import { useMemo, useState } from 'react'
import { labelOf, type Run } from '../api/recording'
import type { DiffCell } from '../api/score'
import Spacer from '../lib/Spacer'
import { useWindow } from '../lib/useWindow'
import { charsOf, estimateHeight } from '../lib/windowing'
import { GoldenSide, RunSide } from './DiffWord'
import { MARK } from './marks'
import { diffRows, hasDifference, runSpeakersOf } from './rows'
import { goldenLabelOf, useScoreView } from './useScoreView'

const head = 'mb-1 text-[12px] font-medium text-dim'

const LEGEND = [
	{ label: 'wrong word', className: MARK.wrong },
	{ label: 'missed (not in the run)', className: MARK.missed },
	{ label: 'extra (not in the golden)', className: MARK.extra },
	{ label: 'right word, wrong speaker', className: MARK.speaker },
]

interface Props {
	diff: DiffCell[]
	goldenLabel: (speaker: string) => string
	runLabel: (speaker: string) => string
}

export function DiffTable({ diff, goldenLabel, runLabel }: Props) {
	const [onlyDifferences, setOnlyDifferences] = useState(false)
	const rows = useMemo(() => diffRows(diff), [diff])
	const shown = useMemo(
		() => rows.map((row, n) => ({ row, n })).filter(({ row }) => !onlyDifferences || hasDifference(row)),
		[rows, onlyDifferences],
	)
	// Each side has half the width, so the longer one decides the lines a row wraps to.
	const estimates = useMemo(
		() =>
			shown.map(({ row }) => {
				const chars = (side: 'golden' | 'run') => charsOf(row.cells.flatMap((c) => c[side] ?? []))
				return estimateHeight(2 * Math.max(chars('golden'), chars('run')))
			}),
		[shown],
	)
	const [box, setBox] = useState<HTMLOListElement | null>(null)
	const { span } = useWindow(box, estimates)

	return (
		<div className="flex flex-col gap-2">
			<div className="flex flex-wrap items-center gap-4 text-[12px] text-dim">
				<ul aria-label="Legend" className="flex flex-wrap gap-4">
					{LEGEND.map((l) => (
						<li key={l.label} className="flex items-baseline gap-1">
							<span aria-hidden className={l.className}>
								word
							</span>
							<span>{l.label}</span>
						</li>
					))}
				</ul>
				<label className="ml-auto flex items-center gap-1">
					<input type="checkbox" checked={onlyDifferences} onChange={(e) => setOnlyDifferences(e.target.checked)} />
					Only rows with differences
				</label>
			</div>
			<div className="grid grid-cols-2 gap-x-6 text-[12px] font-medium uppercase tracking-wide text-dim">
				<span>Golden record</span>
				<span>This run</span>
			</div>
			<ol
				ref={setBox}
				data-testid="differences"
				className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto rounded-xl border border-line p-3"
			>
				{shown.length === 0 && <li className="text-dim">No differences.</li>}
				<Spacer as="li" px={span.before} />
				{shown.slice(span.first, span.last).map(({ row, n }, k) => {
					const speakers = runSpeakersOf(row)
					return (
						<li key={n} data-index={span.first + k} className="grid grid-cols-2 gap-x-6">
							<section aria-label="golden">
								<p className={head}>{row.goldenSpeaker === null ? '-' : goldenLabel(row.goldenSpeaker)}</p>
								<p className="leading-7">
									{row.cells.map((c, i) => (
										// biome-ignore lint/suspicious/noArrayIndexKey: a row's cells never move, and two words can share a start time
										<GoldenSide key={i} cell={c} />
									))}
								</p>
							</section>
							<section aria-label="run">
								<p className={head}>{speakers.length === 0 ? '-' : speakers.map(runLabel).join(', ')}</p>
								<p className="leading-7">
									{row.cells.map((c, i) => (
										// biome-ignore lint/suspicious/noArrayIndexKey: a row's cells never move, and two words can share a start time
										<RunSide key={i} cell={c} />
									))}
								</p>
							</section>
						</li>
					)
				})}
				<Spacer as="li" px={span.after} />
			</ol>
		</div>
	)
}

export default function Differences({ sha256, run }: { sha256: string; run: Run }) {
	const { golden, score, error, pending } = useScoreView(sha256, run.id)
	if (pending) return null
	// The score panel above says why there is nothing.
	if (error) return null
	if (!golden || !score) return <p className="text-dim">Nothing to compare yet.</p>
	return <DiffTable diff={score.diff} goldenLabel={(s) => goldenLabelOf(golden, s)} runLabel={(s) => labelOf(run, s)} />
}
