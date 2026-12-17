import { useEffect, useMemo } from 'react'
import { Link } from 'react-router'
import FieldStage from '../components/FieldStage'
import LiveTranscript, { Readout } from '../components/LiveTranscript'
import { GitHubMark } from '../components/Mark'
import Section from '../components/Section'
import Shot from '../components/Shot'
import { demo, wordCount } from '../demo/demo'
import { createClock } from '../lib/clock'
import { colorOf } from '../lib/colors'
import { REPO_URL } from '../lib/links'

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`

function Hero() {
	const clock = useMemo(() => createClock(demo.duration, 4), [])
	useEffect(() => clock.hold(), [clock])
	return (
		<section className="relative overflow-hidden">
			<div className="mx-auto max-w-[1320px] px-5 pt-14 sm:px-8 lg:pt-20">
				<p className="kicker">Open source / runs on your own GPU / MIT</p>
				<div className="mt-6 grid items-end gap-8 lg:grid-cols-[1.5fr_1fr]">
					<h1 className="display text-[clamp(44px,6.6vw,100px)]">
						A speaker on
						<br />
						every word.
					</h1>
					<div className="lg:pb-3">
						<p className="prose-dim text-[16.5px]">
							Give it a recording of up to four people. It gives back a transcript that knows{' '}
							<strong>who said each word</strong>, one audio track per speaker, and it{' '}
							<strong>remembers the voices</strong> for next time. Nothing leaves your machine.
						</p>
						<div className="mt-7 flex flex-wrap gap-3">
							<a href={REPO_URL} className="btn-solid !min-h-[42px] !px-5">
								<GitHubMark className="h-4 w-4" />
								Get the code
							</a>
							<Link to="/how-it-works" className="btn !min-h-[42px] !px-5">
								How it works
							</Link>
						</div>
					</div>
				</div>
			</div>

			<div className="relative mt-6 h-[46vh] min-h-[300px] max-h-[560px]">
				<FieldStage clock={clock} className="absolute inset-0" />
				<div className="pointer-events-none absolute inset-x-0 top-0 mx-auto flex max-w-[1320px] justify-between px-5 pt-4 sm:px-8">
					<span className="label">{demo.name}</span>
					<span className="label max-sm:hidden">
						{demo.report.sample_rate / 1000} kHz / {demo.lanes.length} voices / {wordCount} words
					</span>
				</div>
				<div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-bg to-transparent" />
			</div>

			<div className="mx-auto grid max-w-[1320px] gap-8 px-5 pb-16 sm:px-8 lg:grid-cols-[1fr_300px] lg:pb-20">
				<div>
					<LiveTranscript clock={clock} />
					<div className="mt-5">
						<Readout clock={clock} />
					</div>
				</div>
				<ul className="grid grid-cols-2 content-start gap-px self-start border border-line bg-line lg:grid-cols-1">
					{demo.people.map((p) => (
						<li key={p.speaker} className="flex items-center gap-3 bg-panel px-4 py-3">
							<span className="h-6 w-[3px]" style={{ background: colorOf(p.speaker) }} />
							<span className="min-w-0 flex-1 truncate text-[14px] font-medium">{p.label}</span>
							<span className="font-mono text-[11px] text-dim">sim {p.sim.toFixed(2)}</span>
						</li>
					))}
				</ul>
			</div>
		</section>
	)
}

const KINDS = [
	{
		name: 'Single voice',
		what: 'One person talking: a voice memo, a lecture, a sample to teach it a name.',
		rows: [[1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]],
	},
	{
		name: 'Mixed conversation',
		what: 'Two to four people on one channel: a meeting on one microphone, a podcast, a phone call on one track.',
		rows: [[1, 1, 2, 2, 2, 1, 3, 3, 4, 2, 2, 1]],
	},
	{
		name: 'Split conversation',
		what: 'A stereo file with a different party on each side. Each channel is already a speaker.',
		rows: [
			[1, 1, 0, 0, 0, 1, 1, 0, 0, 1, 0, 0],
			[0, 0, 2, 2, 2, 0, 0, 2, 2, 0, 2, 2],
		],
	},
]

const OUT = [
	['A transcript', 'Every word with its start, its end and its speaker.'],
	['One track per speaker', 'Each voice cut out of the mix, playable alone.'],
	['Who each speaker is', 'A name from the voice bank, or the same "Unknown 7" every time that stranger turns up.'],
	['A file report', 'Format, channels, sample rate, length, which kind it is and why.'],
	['Scores', 'Once you have corrected a transcript: word error, speaker error, speaker count, identity.'],
]

function InOut() {
	return (
		<div className="grid gap-px border border-line bg-line lg:grid-cols-2">
			<div className="bg-bg p-6 sm:p-8">
				<p className="label mb-6">In: recorded English speech, 1 to 4 people, up to two hours</p>
				<ul className="space-y-7">
					{KINDS.map((k) => (
						<li key={k.name} className="grid grid-cols-[108px_1fr] gap-5">
							<div className="flex flex-col justify-center gap-1.5 pt-1">
								{k.rows.map((row) => (
									<div key={row.join('')} className="flex gap-[3px]">
										{row.map((s, i) => (
											<span
												// biome-ignore lint/suspicious/noArrayIndexKey: a fixed drawing
												key={i}
												className="h-3 flex-1"
												style={{ background: s ? colorOf(`speaker_${s}`) : 'var(--color-line)' }}
											/>
										))}
									</div>
								))}
							</div>
							<div>
								<h3 className="font-display text-[19px] font-semibold">{k.name}</h3>
								<p className="prose-dim mt-1 text-[14.5px]">{k.what}</p>
							</div>
						</li>
					))}
				</ul>
				<p className="prose-dim mt-8 border-t border-line pt-5 text-[13.5px]">
					Any file ffmpeg reads: wav, mp3, m4a, flac, ogg, and video such as mp4 or mkv. Phone-quality audio is detected
					and flagged.
				</p>
			</div>
			<div className="bg-bg p-6 sm:p-8">
				<p className="label mb-6">Out</p>
				<ol>
					{OUT.map(([name, what], i) => (
						<li key={name} className="grid grid-cols-[34px_1fr] border-line py-4 [&:not(:first-child)]:border-t">
							<span className="font-mono text-[11px] text-faint">0{i + 1}</span>
							<div>
								<h3 className="font-display text-[19px] font-semibold">{name}</h3>
								<p className="prose-dim mt-1 text-[14.5px]">{what}</p>
							</div>
						</li>
					))}
				</ol>
			</div>
		</div>
	)
}

const STAGES = [
	{
		key: 'probe',
		name: 'Probe',
		what: 'Read the file, make a 16 kHz working copy, decide which kind it is.',
		tool: 'ffmpeg',
	},
	{ key: 'speakers', name: 'Speakers', what: 'Find who spoke when and cut one track per speaker.', tool: 'Sortformer' },
	{
		key: 'transcript',
		name: 'Transcribe',
		what: 'Turn each track and the mix into timed words, then merge.',
		tool: 'Whisper large-v3',
	},
	{ key: 'identity', name: 'Identify', what: 'Take a voice print per speaker and search the bank.', tool: 'ECAPA' },
	{ key: 'store', name: 'Store', what: 'Save the run, never to be edited, and update the bank.', tool: 'SQLite' },
]

function Stages() {
	return (
		<>
			<ol className="grid gap-px border border-line bg-line sm:grid-cols-2 lg:grid-cols-5">
				{STAGES.map((s, i) => (
					<li key={s.key} className="relative flex flex-col bg-bg p-5">
						<span className="font-display text-[44px] font-semibold leading-none text-edge">{i + 1}</span>
						<h3 className="mt-4 font-display text-[20px] font-semibold uppercase">{s.name}</h3>
						<p className="prose-dim mt-2 flex-1 text-[14px]">{s.what}</p>
						<p className="mt-5 flex items-baseline justify-between border-t border-line pt-3 font-mono text-[11px]">
							<span className="text-dim">{s.tool}</span>
							{demo.timings[s.key] !== undefined && <span className="text-ink">{seconds(demo.timings[s.key])}</span>}
						</p>
					</li>
				))}
			</ol>
			<p className="mt-4 font-mono text-[11.5px] text-faint">
				Times are from the run replayed at the top of this page: two minutes of audio on an RTX 4080 SUPER.
			</p>
			<Link to="/how-it-works" className="btn mt-8">
				Each part in detail
			</Link>
		</>
	)
}

const NUMBERS = [
	['20/21', 'enrolled voices named correctly', 'The other one was left unknown, not misnamed.'],
	['0', 'strangers given a known name', 'Each became a new unknown and kept that label.'],
	['4.5%', 'word error on an hour of audio', 'Three speakers, mix + assign method, flat from start to end.'],
	['0.08x', 'of the recording’s length to process', 'An hour in four and a half minutes.'],
]

function Measured() {
	return (
		<>
			<dl className="grid gap-px border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
				{NUMBERS.map(([n, name, note]) => (
					<div key={name} className="bg-bg p-6">
						<dd className="font-display text-[clamp(40px,4.6vw,64px)] font-semibold leading-none">{n}</dd>
						<dt className="mt-4 text-[15px] font-medium">{name}</dt>
						<dd className="prose-dim mt-1 text-[13.5px]">{note}</dd>
					</div>
				))}
			</dl>
			<p className="prose-dim mt-6 max-w-[760px] text-[14.5px]">
				<strong>Read these with the test set in mind.</strong> Fifteen recordings: phone calls and long conversations
				built from read speech, where the answers are exact, and three recordings of real four-person meetings. On the
				real meetings, where people talk over each other, about one word in four is wrong. The full table is on the next
				page.
			</p>
		</>
	)
}

export default function Overview() {
	return (
		<>
			<Hero />
			<Section
				id="in-out"
				n="01"
				name="In and out"
				title="One file in. Five things back."
				lede="Every file is sorted into one of three kinds, and the kind decides which tools run."
			>
				<InOut />
			</Section>
			<Section
				id="pipeline"
				n="02"
				name="The pipeline"
				title="Five stages, in order."
				lede="The speech models run in a Docker container on the GPU. The stage order, the merging and the voice bank are plain Node."
			>
				<Stages />
			</Section>
			<Section
				id="measured"
				n="03"
				name="Measured"
				title="It scores itself."
				lede="The numbers below come from the project’s own test command, on recordings with known answers."
			>
				<Measured />
			</Section>
			<Section
				id="screen"
				n="04"
				name="The review screen"
				title="See it, hear it, correct it."
				lede="A browser screen over the same pipeline: play the mix or any one speaker, click a word to jump to it, fix what is wrong, and score the run against your corrected copy."
			>
				<Shot
					src="/media/recording.jpg"
					alt="The review screen showing a recording: a 3D view of four speakers, and the waveform with speaker regions"
					caption="A recording’s page"
				/>
				<Link to="/features" className="btn mt-8">
					Every screen, with pictures
				</Link>
			</Section>
			<section className="border-t border-line">
				<div className="mx-auto max-w-[1320px] px-5 py-24 sm:px-8 lg:py-32">
					<p className="kicker">Next</p>
					<h2 className="display mt-5 max-w-[900px] text-[clamp(36px,6vw,88px)]">Run it on your own recordings.</h2>
					<p className="prose-dim mt-6 max-w-[560px] text-[16.5px]">
						You need an NVIDIA GPU with 16 GB of memory, Docker and Node. Three commands start it.
					</p>
					<div className="mt-8 flex flex-wrap gap-3">
						<Link to="/setup" className="btn-solid !min-h-[42px] !px-5">
							Setup guide
						</Link>
						<a href={REPO_URL} className="btn !min-h-[42px] !px-5">
							<GitHubMark className="h-4 w-4" />
							View on GitHub
						</a>
					</div>
				</div>
			</section>
		</>
	)
}
