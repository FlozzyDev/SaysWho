import type { ReactNode } from 'react'
import { Link } from 'react-router'
import Clip from '../components/Clip'
import PageHead from '../components/PageHead'
import Shot from '../components/Shot'

interface FeatureProps {
	id: string
	n: string
	name: string
	title: string
	children: ReactNode
	points: string[]
	media: ReactNode
}

function Feature({ id, n, name, title, children, points, media }: FeatureProps) {
	return (
		<section id={id} className="border-t border-line">
			<div className="mx-auto max-w-[1320px] px-5 py-20 sm:px-8 lg:py-24">
				<div className="grid gap-x-12 gap-y-8 lg:grid-cols-[1fr_1.1fr]">
					<div>
						<p className="kicker">
							<span className="text-ink">{n}</span> / {name}
						</p>
						<h2 className="display mt-5 text-[clamp(28px,3.6vw,48px)]">{title}</h2>
					</div>
					<div>
						<p className="prose-dim text-[16px]">{children}</p>
						<ul className="mt-6 border-t border-line">
							{points.map((p) => (
								<li key={p} className="flex gap-4 border-b border-line py-3 text-[14.5px]">
									<span className="mt-[9px] h-px w-4 shrink-0 bg-dim" />
									{p}
								</li>
							))}
						</ul>
					</div>
				</div>
				<div className="mt-12">{media}</div>
			</div>
		</section>
	)
}

const NAV = [
	['recording', 'Recording'],
	['field', 'Speaker field'],
	['identity', 'Identity'],
	['golden', 'Golden record'],
	['differences', 'Differences'],
	['scores', 'Scores'],
	['people', 'Voice bank'],
	['analysis', 'Analysis'],
	['cli', 'Command line'],
]

export default function Features() {
	return (
		<>
			<PageHead kicker="Features" title="What is on the screen.">
				Every picture on this page is the review screen itself, showing a two-minute scripted call read by four
				text-to-speech voices.
			</PageHead>
			<nav aria-label="On this page" className="border-t border-line">
				<ul className="mx-auto flex max-w-[1320px] flex-wrap gap-x-7 gap-y-2 px-5 py-4 sm:px-8">
					{NAV.map(([id, name], i) => (
						<li key={id}>
							<a href={`#${id}`} className="font-mono text-[11px] uppercase tracking-[0.14em] text-dim hover:text-ink">
								<span className="text-faint">0{i + 1}</span> {name}
							</a>
						</li>
					))}
				</ul>
			</nav>

			<Feature
				id="recording"
				n="01"
				name="Recording"
				title="One page per recording."
				points={[
					'The mix with a coloured region for each speaker turn',
					'One track per speaker, playable alone',
					'Click any word to play from it; the transcript follows the playhead',
					'Keyboard: space to play, arrows to skip, minus and equals for speed',
				]}
				media={
					<Clip
						src="/media/recording.webm"
						poster="/media/recording.jpg"
						start={3.6}
						label="Recording: a four-speaker conversation playing, with the 3D speaker field, waveform and tracks"
						caption="Playing a recording"
					/>
				}
			>
				Upload a file and it is probed, split into speakers, transcribed and identified. The page shows what the file
				is, how long each stage took, and everything the run produced.
			</Feature>

			<Feature
				id="field"
				n="02"
				name="Speaker field"
				title="The conversation in depth."
				points={[
					'One row of bars per speaker, its height the loudness at that moment',
					'Bars light up as the playhead passes them',
					'Click anywhere on the floor to play from that point',
					'Drawn with WebGL; the page works without it',
				]}
				media={
					<Shot
						src="/media/score.jpg"
						alt="A recording’s page with its scores and the 3D speaker field: four rows of coloured bars over a grid"
						caption="Scores and the speaker field"
					/>
				}
			>
				A flat waveform shows that someone is talking. The field puts each speaker on a row of their own, so who spoke
				when, for how long, and who cut in is visible at a glance.
			</Feature>

			<Feature
				id="identity"
				n="03"
				name="Identity"
				title="Who each speaker is, and why."
				points={[
					'Known, not sure, or new, with the similarity and the margin over the next closest voice',
					'The rule that decided it, and the full trail of votes',
					'Names heard in the conversation, quoted, as suggestions',
					'Whether the voice was good enough to save as a sample',
				]}
				media={
					<Shot
						src="/media/people-cards.jpg"
						alt="The transcript with one coloured rule per speaker, above a card for each speaker giving the match and the evidence"
						caption="Transcript and identity cards"
					/>
				}
			>
				A name on a transcript is a claim. Each speaker gets a card that shows the evidence for it, so a wrong name can
				be traced to the vote that caused it.
			</Feature>

			<Feature
				id="golden"
				n="04"
				name="Golden record"
				title="The corrected copy."
				points={[
					'Fix a word, add one, delete one, or mark damaged audio to be ignored',
					'Move words to another speaker with the number keys, or make a new speaker',
					'Merge speakers, and say which person in the bank each one is',
					'Every save is a version; undo steps back through them',
					'Already have the transcript? Import it and it is the golden record, with its words locked',
				]}
				media={
					<Shot
						src="/media/golden.jpg"
						alt="The golden record editor: the waveform, a toolbar of editing keys, the transcript with one word selected, and the list of speakers"
						caption="Editing a golden record"
					/>
				}
			>
				The run is never changed. Correcting it makes a golden record, edited almost entirely from the keyboard while
				the audio plays. Test audio that comes with its answers skips this: the answers are imported, shown read-only,
				and all you set is which person each speaker is.
			</Feature>

			<Feature
				id="differences"
				n="05"
				name="Differences"
				title="Word by word, against the truth."
				points={[
					'Wrong word, missed word, extra word, and right word with the wrong speaker',
					'Each kind has its own line style, so none depends on colour alone',
					'Built from the same alignment as the score',
					'Show only the rows that differ',
				]}
				media={
					<Shot
						src="/media/differences.jpg"
						alt="The golden record and the run side by side, turn by turn, with the two misheard words underlined"
						caption="A run against its golden record"
					/>
				}
			>
				Once a recording has a golden record, any run of it can be laid beside it. Here the run misheard two words:
				"For" for "Four" and "cash" for "cache".
			</Feature>

			<Feature
				id="scores"
				n="06"
				name="Scores"
				title="Both methods, every recording."
				points={[
					'Word error and speaker-attributed error for each method',
					'Speaker count and identity, right or wrong',
					'An average across every recording with a complete golden record',
				]}
				media={
					<Shot
						height={420}
						src="/media/scores.jpg"
						alt="A table of recordings with their scores for each transcript method"
						caption="Scores"
					/>
				}
			>
				One table for everything you have corrected, so a change to the pipeline can be judged on all of it at once.
			</Feature>

			<Feature
				id="people"
				n="07"
				name="Voice bank"
				title="The people it knows."
				points={[
					'Rename an unknown once and every recording shows the name',
					'Merge two entries that turned out to be one person',
					'See every recording a person appears in',
					'Delete a person and their voice samples',
				]}
				media={
					<Shot
						height={520}
						src="/media/people.jpg"
						alt="The list of people in the voice bank with their samples and recordings"
						caption="People"
					/>
				}
			>
				Labels are never stored in a run; they are looked up from the bank each time, so a correction here shows
				everywhere.
			</Feature>

			<Feature
				id="analysis"
				n="08"
				name="Analysis"
				title="Ask the recording a question."
				points={[
					'Summarize, check the speakers, or ask your own question',
					'The prompt that was sent is kept with every answer',
					'Runs on a local model; nothing is sent anywhere',
				]}
				media={
					<Shot
						src="/media/analysis.jpg"
						alt="The analysis panel under a recording, with a summary written by the local language model"
						caption="A summary from the local model"
					/>
				}
			>
				A small language model on the same machine reads the finished transcript. Its answers sit beside the run and
				never change it.
			</Feature>

			<Feature
				id="cli"
				n="09"
				name="Command line"
				title="Everything without the browser."
				points={[
					'pnpm process: transcribe a file, with the method and the speakers if you know them',
					'pnpm enroll: teach the bank a voice from a short sample',
					'pnpm score: score a recording’s runs against its golden record',
					'pnpm analyze: a summary, or an answer to a question',
				]}
				media={
					<div className="flex flex-wrap gap-3">
						<Link to="/setup" className="btn-solid !min-h-[42px] !px-5">
							Set it up
						</Link>
						<Link to="/how-it-works" className="btn !min-h-[42px] !px-5">
							How it works
						</Link>
					</div>
				}
			>
				The review screen is a layer over the pipeline, not the pipeline. The same functions run from a terminal.
			</Feature>
		</>
	)
}
