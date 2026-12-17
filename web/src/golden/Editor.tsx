import { useCallback, useMemo, useRef } from 'react'
import { freeSpeaker, type GoldenEdit, type GoldenVersion, isStale, useGoldenEdit } from '../api/golden'
import { mixPeaksUrl, mixUrl } from '../api/recording'
import MixPlayer from '../audio/MixPlayer'
import { turnRanges } from '../transcript/turns'
import GoldenTranscript from './GoldenTranscript'
import RecordMeta, { HistoryLine } from './RecordMeta'
import SpeakersPanel from './SpeakersPanel'
import { unchanged, useSelection } from './selection'
import Toolbar from './Toolbar'
import { KEYS_LINE, useEditKeys } from './useEditKeys'
import { useUndo } from './useUndo'

const heading = 'label'
const STALE = 'The record changed elsewhere and the latest version was loaded; your edit was not saved.'

type Done = (v: GoldenVersion) => void

export default function Editor({
	sha256,
	version,
	duration,
}: {
	sha256: string
	version: GoldenVersion
	duration: number
}) {
	const { words, speakers } = version.doc
	const { sel, box, pick, clear, unselect, openBox, insertAt, type, closeBox } = useSelection()
	const { mutate, isPending: busy, error } = useGoldenEdit(sha256)
	const undo = useUndo(sha256, version)
	const turns = useMemo(() => turnRanges(words), [words])
	const timeline = useMemo(() => turns.map((t) => ({ speaker: t.speaker, start: t.start, end: t.end })), [turns])
	const labels = useMemo(() => new Map(speakers.map((s) => [s.speaker, s.label])), [speakers])
	const labelOf = useCallback(
		(speaker: string) => labels.get(speaker) ?? (speaker === 'unassigned' ? 'Unassigned' : speaker),
		[labels],
	)
	// A refused edit leaves the text box open; a stale one drops the selection, whose words may have moved.
	const send = useCallback(
		(edit: GoldenEdit, done?: Done) => mutate(edit, { onSuccess: done, onError: (e) => isStale(e) && unselect() }),
		[mutate, unselect],
	)
	// Read through a ref so the save handler stays the same while the reader types.
	const live = useRef({ box, words })
	live.current = { box, words }
	const save = useCallback(
		(text: string) => {
			const { box, words } = live.current
			if (!box) return
			if (unchanged(words, box, text)) closeBox()
			else send({ op: 'retext', from: box.from, to: box.to, text }, clear)
		},
		[closeBox, clear, send],
	)

	const free = freeSpeaker(speakers.map((s) => s.speaker))
	const ignored = !!sel && words.slice(sel.from, sel.to).every((w) => w.ignore)
	const range = sel && { from: sel.from, to: sel.to }
	const keys = {
		fix: openBox,
		addAfter: () => sel && insertAt(sel.to),
		remove: () => range && send({ op: 'retext', ...range, text: '' }, clear),
		ignore: () => range && send({ op: 'setIgnore', ...range, on: !ignored }),
		clear,
		newSpeaker: () => {
			if (free) send(range ? { op: 'respeak', ...range, speaker: free } : { op: 'addSpeaker' })
		},
		moveToNth: (n: number) => {
			const to = speakers[n - 1]
			if (range && to) send({ op: 'respeak', ...range, speaker: to.speaker })
		},
		undo: () => {
			const to = undo.target
			if (to) send({ op: 'restore', version: to.id }, undo.restored(to.id))
		},
	}
	useEditKeys(keys, !box && !busy)

	return (
		<div className="flex flex-col gap-4">
			<div className="flex flex-col gap-1">
				<MixPlayer src={mixUrl(sha256)} peaks={mixPeaksUrl(sha256)} timeline={timeline} duration={duration} />
				<p className="text-[12px] text-dim">{KEYS_LINE}</p>
			</div>
			<div className="flex gap-2">
				<HistoryLine sha256={sha256} version={version} />
				{undo.notice && <p className="text-[13px]">{undo.notice}</p>}
			</div>
			{error && (
				<p role="alert" className="text-bad">
					{isStale(error) ? STALE : error.message}
				</p>
			)}
			<div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
				<section className="flex flex-col gap-2">
					<Toolbar
						count={sel ? sel.to - sel.from : 0}
						ignored={ignored}
						speakers={speakers}
						canAddSpeaker={!!free}
						canUndo={!!undo.target}
						busy={busy}
						keys={keys}
					/>
					<GoldenTranscript
						words={words}
						turns={turns}
						labelOf={labelOf}
						sel={range}
						box={box}
						onPick={pick}
						onEdit={openBox}
						onInsert={insertAt}
						onType={type}
						onSave={save}
						onCancel={closeBox}
					/>
				</section>
				<aside className="flex flex-col gap-4">
					<h2 className={heading}>Speakers</h2>
					<SpeakersPanel speakers={speakers} words={words} canAddSpeaker={!!free} busy={busy} onEdit={send} />
					<h2 className={heading}>Record</h2>
					<RecordMeta sha256={sha256} version={version} busy={busy} onEdit={send} />
				</aside>
			</div>
		</div>
	)
}
