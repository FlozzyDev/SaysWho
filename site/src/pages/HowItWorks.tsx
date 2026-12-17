import { Link } from 'react-router'
import PageHead from '../components/PageHead'
import Section from '../components/Section'
import { demo } from '../demo/demo'
import { colorOf } from '../lib/colors'

const PIECES = [
	{
		name: 'Engine',
		where: 'engine/',
		tech: 'Python, FastAPI, Docker, GPU',
		what: 'Holds the models and does the audio maths: probe, diarize, split, transcribe, embed, score, and the language model. Nothing else touches the GPU.',
	},
	{
		name: 'Pipeline',
		where: 'pipeline/',
		tech: 'Node',
		what: 'Decides the order of the stages, merges transcripts, cleans up, works out who each speaker is, and owns the voice bank and the database.',
	},
	{
		name: 'API',
		where: 'api/',
		tech: 'Hono',
		what: 'A thin layer over the pipeline for the browser, with a queue that runs one job at a time. It calls the same functions the command line does.',
	},
	{
		name: 'Review screen',
		where: 'web/',
		tech: 'React, TypeScript, Tailwind',
		what: 'The library, a recording’s page, the golden record editor, the people in the bank, and the scores.',
	},
]

const STAGES = [
	{
		name: 'Probe',
		tool: 'ffprobe, ffmpeg',
		does: 'Reads the file’s format, hashes it, and makes one 16 kHz mono working copy that every model reads. The original is kept untouched.',
		decides:
			'Which of the three kinds the recording is, and why. A stereo file whose two sides carry different voices is a split conversation; phone-band audio is flagged as narrowband.',
		out: 'A file report and the working copy.',
	},
	{
		name: 'Speakers',
		tool: 'Sortformer (streaming, 4 speakers)',
		does: 'For a mixed conversation, finds who spoke when, then cuts one masked track per speaker. For a split conversation each channel is already a track.',
		decides:
			'How many speakers there are, up to four. Recordings up to 7 minutes take one pass; longer ones are walked through in 2 minute steps, with the model keeping a memory of each voice.',
		out: 'A timeline of speaker turns and one audio track per speaker.',
	},
	{
		name: 'Transcribe',
		tool: 'Whisper large-v3 (faster-whisper)',
		does: 'Turns audio into words with a start and an end each, by one of two methods (below).',
		decides:
			'Which speaker each word belongs to. Every word a stage drops, adds or relabels is written down with the reason.',
		out: 'A flat list of timed words, each with a speaker, and the list of edits.',
	},
	{
		name: 'Identify',
		tool: 'ECAPA voice prints, sqlite-vec',
		does: 'Takes a 192-number voice print for each speaker and searches the whole voice bank for it.',
		decides:
			'A name, an earlier stranger’s label, or a new unknown. Signals vote: the voice match, a name you gave, who you said speaks first, a name heard in the conversation.',
		out: 'A label for each speaker, with the evidence and the votes behind it.',
	},
	{
		name: 'Store',
		tool: 'SQLite',
		does: 'Saves the run and updates the voice bank in one database file.',
		decides: 'Whether a track has enough clean speech to be worth saving as a voice sample.',
		out: 'A run that is never edited afterwards.',
	},
]

const RESULTS: [string, string, string, string, string, string, string][] = [
	['Phone calls, 8 kHz, 2 speakers (8)', 'fusion', '8/8', '7/8', '10.6%', '6.5%', '33 s each'],
	['', 'mix + assign', '8/8', '8/8', '7.0%', '7.9%', '16 s each'],
	['Meetings, 4 speakers, 5 minutes (2)', 'fusion', '2/2', '2/2', '26.0%', '25.1%', '53 s each'],
	['', 'mix + assign', '2/2', '2/2', '28.3%', '30.4%', '24 s each'],
	['Long recordings, 10 to 60 minutes (5)', 'fusion', '5/5', '5/5', '10.9%', '8.8%', '0.16x of length'],
	['', 'mix + assign', '5/5', '5/5', '9.7%', '10.0%', '0.08x of length'],
]

const MODELS = [
	['nvidia/diar_streaming_sortformer_4spk-v2', 'Who spoke when'],
	['Whisper large-v3, through faster-whisper', 'Transcription'],
	['speechbrain/spkrec-ecapa-voxceleb', 'Voice prints'],
	['ibm-granite/granite-4.0-micro', 'Analysis'],
]

const cell = 'border-line px-4 py-3 [&:not(:first-child)]:border-l'

function Rows({ items }: { items: [string, string][] }) {
	return (
		<dl className="border border-line">
			{items.map(([k, v]) => (
				<div
					key={k}
					className="grid gap-1 border-line p-5 sm:grid-cols-[240px_1fr] sm:gap-8 [&:not(:first-child)]:border-t"
				>
					<dt className="font-display text-[18px] font-semibold">{k}</dt>
					<dd className="prose-dim text-[14.5px]">{v}</dd>
				</div>
			))}
		</dl>
	)
}

export default function HowItWorks() {
	return (
		<>
			<PageHead kicker="How it works" title="Every part, and what it does.">
				Four pieces of software, five stages, four models. This page goes through each one, then shows what the test set
				measured.
			</PageHead>

			<Section
				id="pieces"
				n="01"
				name="The pieces"
				title="Four programs, one job each."
				lede="The models live in one place and the decisions in another, so the pipeline’s logic is tested without a GPU."
			>
				<ul className="grid gap-px border border-line bg-line md:grid-cols-2">
					{PIECES.map((p) => (
						<li key={p.name} className="bg-bg p-6">
							<p className="flex items-baseline justify-between gap-4">
								<span className="font-display text-[24px] font-semibold uppercase">{p.name}</span>
								<span className="font-mono text-[12px] text-ink">{p.where}</span>
							</p>
							<p className="label mt-1">{p.tech}</p>
							<p className="prose-dim mt-4 text-[14.5px]">{p.what}</p>
						</li>
					))}
				</ul>
			</Section>

			<Section
				id="stages"
				n="02"
				name="The stages"
				title="From a file to a stored run."
				lede="A recording passes through five stages. Between stages the transcript is a flat list of words, and times are always seconds."
			>
				<ol className="space-y-px border border-line bg-line">
					{STAGES.map((s, i) => (
						<li key={s.name} className="grid gap-6 bg-bg p-6 lg:grid-cols-[220px_1fr]">
							<div>
								<span className="font-display text-[56px] font-semibold leading-none text-edge">{i + 1}</span>
								<h3 className="mt-3 font-display text-[24px] font-semibold uppercase">{s.name}</h3>
								<p className="mt-2 font-mono text-[11.5px] text-dim">{s.tool}</p>
							</div>
							<dl className="grid gap-5 sm:grid-cols-3">
								{[
									['What it does', s.does],
									['What it decides', s.decides],
									['What comes out', s.out],
								].map(([k, v]) => (
									<div key={k}>
										<dt className="label mb-2">{k}</dt>
										<dd className="prose-dim text-[14.5px]">{v}</dd>
									</div>
								))}
							</dl>
						</li>
					))}
				</ol>
			</Section>

			<Section
				id="methods"
				n="03"
				name="Two methods"
				title="Two ways to a transcript, scored side by side."
				lede="Both can run on the same recording and be scored against the same reference, so the choice between them is made from numbers."
			>
				<div className="grid gap-px border border-line bg-line md:grid-cols-2">
					<div className="bg-bg p-6">
						<h3 className="font-display text-[26px] font-semibold uppercase">Fusion</h3>
						<p className="prose-dim mt-3 text-[14.5px]">
							Transcribes each speaker’s own track and the full mix, then merges them. The speaker of a word comes from
							the track it was heard on.
						</p>
						<p className="mt-5 border-t border-line pt-4 text-[14.5px]">
							Better at giving words to the right speaker. About twice as slow.
						</p>
					</div>
					<div className="bg-bg p-6">
						<h3 className="font-display text-[26px] font-semibold uppercase">Mix + assign</h3>
						<p className="prose-dim mt-3 text-[14.5px]">
							Transcribes the mix once, then gives each word to whoever the timeline says was talking at that moment.
						</p>
						<p className="mt-5 border-t border-line pt-4 text-[14.5px]">
							Fewer wrong words on clean audio and half the time. Weaker where people talk over each other.
						</p>
					</div>
				</div>
			</Section>

			<Section
				id="bank"
				n="04"
				name="The voice bank"
				title="It remembers who it has heard."
				lede="Each speaker’s voice print is searched against every voice heard before. Three things can happen."
			>
				<Rows
					items={[
						['A clear match to a named person', 'The speaker is labelled with that name.'],
						[
							'A match to an earlier stranger',
							'That stranger’s label is reused, so "Unknown 7" is the same person in every recording.',
						],
						['No match', 'A new unknown is created and the voice is saved.'],
					]}
				/>
				<p className="label mt-12 mb-4">From the run on the first page</p>
				<ul className="grid gap-px border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
					{demo.people.map((p) => (
						<li key={p.speaker} className="border-t-2 bg-bg p-5" style={{ borderTopColor: colorOf(p.speaker) }}>
							<p className="font-display text-[20px] font-semibold" style={{ color: colorOf(p.speaker) }}>
								{p.label}
							</p>
							<p className="mt-2 font-mono text-[12px] text-dim">
								similarity {p.sim.toFixed(2)}
								<br />
								margin {p.margin.toFixed(2)}
							</p>
							<p className="mt-3 text-[13.5px]">
								{p.rule === 'voice' ? 'Decided by voice match' : 'Closest voice, but too close to call'}
							</p>
						</li>
					))}
				</ul>
				<p className="prose-dim mt-6 max-w-[760px] text-[14.5px]">
					You can teach it a name with a short sample, tell it who is in a recording or who speaks first, and rename,
					merge or delete people afterwards. A name heard in the conversation ("this is Alice") counts as a vote only
					when it matches someone you said is in the recording; otherwise it is a suggestion for the reviewer and is
					never applied. Tracks with too little clean speech are labelled but not saved, so weak samples do not pollute
					the bank.
				</p>
			</Section>

			<Section id="review" n="05" name="Review and scoring" title="Correct it once. Score anything against it.">
				<Rows
					items={[
						[
							'A run is never edited',
							'Correcting a transcript makes a copy, the golden record. Every save of a golden record is kept as a version.',
						],
						[
							'Every change is recorded',
							'A stage that drops, adds or relabels a word says so and why, so any line of a transcript can be explained.',
						],
						[
							'Four scores',
							'Word error, speaker-attributed word error (a right word given to the wrong speaker counts), speaker count, and identity.',
						],
						[
							'A diff that agrees with the score',
							'The word-by-word differences are built from the same alignment as the numbers, so the two can never disagree.',
						],
					]}
				/>
			</Section>

			<Section
				id="analysis"
				n="06"
				name="Analysis"
				title="A local language model reads the transcript."
				lede="An optional step after the pipeline, never inside it. It runs IBM Granite 4.0 Micro on the same machine."
			>
				<Rows
					items={[
						[
							'Summary',
							'What the recording is about, in a few lines. Long transcripts are read in parts and combined.',
						],
						[
							'Speaker check',
							'Who the speakers seem to be, going only by what is said, as a second opinion on the voice match.',
						],
						['Your own question', '"What did they decide?" answered from the transcript.'],
						['What it cannot do', 'Write to the voice bank. A name from the language model is only ever a suggestion.'],
						[
							'Sharing the GPU',
							'The speech models and the language model are never loaded together; the engine unloads one side before loading the other.',
						],
					]}
				/>
			</Section>

			<Section
				id="results"
				n="07"
				name="Results"
				title="What the test set measured."
				lede="WER is word error. cpWER also counts a right word given to the wrong speaker. Lower is better. Timed on an RTX 4080 SUPER."
			>
				<div className="overflow-x-auto border border-line">
					<table className="w-full min-w-[820px] text-left text-[14px]">
						<thead>
							<tr className="text-[10.5px] text-dim">
								{['Set', 'Method', 'Kind right', 'Speaker count right', 'WER', 'cpWER', 'Time'].map((h) => (
									<th key={h} className={`${cell} font-normal`}>
										{h}
									</th>
								))}
							</tr>
						</thead>
						<tbody>
							{RESULTS.map((r, ri) => (
								// biome-ignore lint/suspicious/noArrayIndexKey: fixed rows
								<tr key={ri} className={r[0] ? 'border-t border-edge' : 'border-t border-line'}>
									{r.map((v, i) => (
										<td
											// biome-ignore lint/suspicious/noArrayIndexKey: fixed columns
											key={i}
											className={`${cell} ${i === 0 ? 'font-medium' : i === 1 ? 'text-dim' : 'font-mono text-[13px]'}`}
										>
											{v}
										</td>
									))}
								</tr>
							))}
						</tbody>
					</table>
				</div>
				<div className="mt-8 grid gap-px border border-line bg-line md:grid-cols-3">
					{[
						[
							'Identity',
							'An enrolled voice appears 21 times across these recordings. It was named correctly 20 times and left unknown once. No stranger was given a known person’s name.',
						],
						[
							'An hour of audio',
							'Three speakers: 7.0% WER by fusion in under 9 minutes, 4.5% by mix + assign in 4.5 minutes, with the error rate flat from the first ten minutes to the last.',
						],
						[
							'Where it loses words',
							'Real meetings. People talk over each other, and the first words of a turn spoken under someone else are the ones most often missed.',
						],
					].map(([k, v]) => (
						<div key={k} className="bg-bg p-6">
							<h3 className="font-display text-[19px] font-semibold uppercase">{k}</h3>
							<p className="prose-dim mt-2 text-[14.5px]">{v}</p>
						</div>
					))}
				</div>
				<p className="prose-dim mt-6 max-w-[760px] text-[14px]">
					The phone calls and four of the five long recordings are built from LibriSpeech, read speech stitched into
					conversations, so the answers are exact but the speech is cleaner than real talk. The meetings, and the
					ten-minute meeting in the long set, are from the AMI Meeting Corpus.
				</p>
			</Section>

			<Section id="models" n="08" name="Models and limits" title="What it is built on, and what it is not for.">
				<div className="grid gap-10 lg:grid-cols-2">
					<div>
						<p className="label mb-4">Models, downloaded on first use</p>
						<ul className="border border-line">
							{MODELS.map(([m, use]) => (
								<li
									key={m}
									className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-line px-5 py-4 [&:not(:first-child)]:border-t"
								>
									<span className="font-mono text-[12.5px]">{m}</span>
									<span className="text-[13.5px] text-dim">{use}</span>
								</li>
							))}
						</ul>
					</div>
					<div>
						<p className="label mb-4">Limits</p>
						<ul className="border border-line">
							{[
								'Four speakers at most. A fifth voice gets no label; its words are kept and marked unassigned.',
								'English only.',
								'Finished files only, up to two hours. No live audio.',
								'Needs an NVIDIA GPU with 16 GB of memory.',
								'Words spoken over another speaker at the start of a turn are often lost.',
							].map((l) => (
								<li key={l} className="prose-dim border-line px-5 py-4 text-[14.5px] [&:not(:first-child)]:border-t">
									{l}
								</li>
							))}
						</ul>
					</div>
				</div>
				<div className="mt-12 flex flex-wrap gap-3">
					<Link to="/features" className="btn-solid !min-h-[42px] !px-5">
						See the screens
					</Link>
					<Link to="/setup" className="btn !min-h-[42px] !px-5">
						Set it up
					</Link>
				</div>
			</Section>
		</>
	)
}
