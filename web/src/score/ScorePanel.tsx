import { type GoldenVersion, useGoldenHistory, versionNumber } from '../api/golden'
import { labelOf, type Run } from '../api/recording'
import type { IdentitySpeaker, RunScore } from '../api/score'
import GoldenButton from '../golden/GoldenButton'
import { plural } from '../lib/fmt'
import { goldenLabelOf, NEEDS_GOLDEN, useScoreView } from './useScoreView'

const pct = (x: number | null) => (x === null ? '-' : `${(x * 100).toFixed(1)}%`)
const term = 'label mb-1.5'

function Identity({ score, golden, run }: { score: RunScore; golden: GoldenVersion; run: Run }) {
	const { identity } = score
	if (identity.total === 0) {
		const linked = golden.doc.speakers.some((s) => s.entityId != null)
		return (
			<dd>{linked ? 'No linked golden speaker has words to score.' : 'No golden speaker is linked to a person.'}</dd>
		)
	}
	const wrong = identity.speakers.filter((s): s is IdentitySpeaker & { run: string } => s.result === 'wrong')
	const missed = identity.speakers.filter((s) => s.result === 'missed')
	return (
		<dd>
			{identity.right} of {identity.total} named right
			{wrong.length > 0 && (
				<span className="block text-diff-wrong">
					Wrong: {wrong.map((s) => `${goldenLabelOf(golden, s.speaker)} (named ${labelOf(run, s.run)})`).join(', ')}
				</span>
			)}
			{missed.length > 0 && (
				<span className="block text-diff-missed">
					Missed: {missed.map((s) => goldenLabelOf(golden, s.speaker)).join(', ')}
				</span>
			)}
		</dd>
	)
}

// The golden version is shown by its number in the record's history, as the editor numbers it, not by its id.
function GoldenVersionLine({ sha256, score, golden }: { sha256: string; score: RunScore; golden: GoldenVersion }) {
	const { data: history = [] } = useGoldenHistory(sha256)
	const n = versionNumber(history, score.goldenVersion)
	return (
		<dd>
			{n === null ? 'Version' : `Version ${n}`},{' '}
			{score.goldenVersion !== golden.id ? 'updating' : golden.complete ? 'complete' : 'not complete yet'}
		</dd>
	)
}

export function Scores({
	sha256,
	score,
	golden,
	run,
}: {
	sha256: string
	score: RunScore
	golden: GoldenVersion
	run: Run
}) {
	const { words, count } = score
	return (
		<dl className="grid grid-cols-[repeat(auto-fit,minmax(13rem,1fr))] gap-px border border-line bg-line [&>div]:bg-panel [&>div]:p-4">
			{words.words === 0 ? (
				<div>
					<dt className={term}>Words</dt>
					<dd>No words to score: every golden word is ignored.</dd>
				</div>
			) : (
				<>
					<div>
						<dt className={term}>Word error rate</dt>
						<dd className="font-display text-[30px] font-semibold leading-tight">{pct(words.wer)}</dd>
						<dd className="text-[13px] text-dim">
							{words.hits} right, {words.substitutions} wrong, {words.deletions} missed, {words.insertions} extra
						</dd>
						<dd className="text-[13px] text-dim">of {plural(words.words, 'golden word')}</dd>
					</div>
					<div>
						<dt className={term}>Speaker-attributed error (cpWER)</dt>
						<dd className="font-display text-[30px] font-semibold leading-tight">{pct(score.speakers.cpwer)}</dd>
					</div>
				</>
			)}
			<div>
				<dt className={term}>Speakers</dt>
				<dd className={count.right ? undefined : 'text-diff-wrong'}>
					Found {count.run}, golden {count.golden}
				</dd>
			</div>
			<div>
				<dt className={term}>Identity</dt>
				<Identity score={score} golden={golden} run={run} />
				{score.names && (
					<dd className="text-[13px] text-dim">
						Model's names: {score.names.right} right, {score.names.wrong} wrong, {score.names.silent} silent
					</dd>
				)}
			</div>
			<div>
				<dt className={term}>Golden record</dt>
				<GoldenVersionLine sha256={sha256} score={score} golden={golden} />
			</div>
		</dl>
	)
}

export default function ScorePanel({ sha256, run }: { sha256: string; run: Run }) {
	const { golden, score, error, pending } = useScoreView(sha256, run.id)
	if (pending) return null
	if (error) return <p className="text-bad">{error.message}</p>
	if (!golden || !score) {
		return (
			<p className="flex flex-wrap items-center gap-3 text-dim">
				{NEEDS_GOLDEN} <GoldenButton sha256={sha256} runId={run.id} />
			</p>
		)
	}
	return <Scores sha256={sha256} score={score} golden={golden} run={run} />
}
