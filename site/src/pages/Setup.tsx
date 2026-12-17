import type { ReactNode } from 'react'
import Code, { C } from '../components/Code'
import { GitHubMark } from '../components/Mark'
import PageHead from '../components/PageHead'
import { REPO_URL, repoFile } from '../lib/links'

const STEPS = [
	['need', 'What you need'],
	['clone', 'Clone and install'],
	['engine', 'Start the engine'],
	['run', 'Start the app'],
	['first', 'Your first recording'],
	['teach', 'Teach it a voice'],
	['score', 'Correct and score'],
	['analyze', 'Ask it questions'],
	['tests', 'Run the tests'],
]

function Step({ id, n, title, children }: { id: string; n: number; title: string; children: ReactNode }) {
	return (
		<section id={id} className="grid gap-4 border-t border-line py-12 sm:grid-cols-[72px_1fr]">
			<span className="font-display text-[52px] font-semibold leading-none text-edge">{n}</span>
			<div className="min-w-0">
				<h2 className="display text-[clamp(24px,2.8vw,34px)]">{title}</h2>
				<div className="prose-dim mt-4 space-y-4 text-[15.5px]">{children}</div>
			</div>
		</section>
	)
}

export default function Setup() {
	return (
		<>
			<PageHead kicker="Setup" title="From a clone to a transcript.">
				Three commands start it. The first start downloads the models, about 10 GB, so allow some time for that once.
			</PageHead>
			<div className="mx-auto grid max-w-[1320px] gap-x-14 px-5 pb-24 sm:px-8 lg:grid-cols-[220px_1fr]">
				<nav aria-label="Steps" className="hidden lg:block">
					<ol className="sticky top-24 border-t border-line pt-6">
						{STEPS.map(([id, name], i) => (
							<li key={id}>
								<a
									href={`#${id}`}
									className="flex gap-3 py-1.5 font-mono text-[11.5px] uppercase tracking-[0.1em] text-dim hover:text-ink"
								>
									<span className="text-faint">0{i + 1}</span>
									{name}
								</a>
							</li>
						))}
					</ol>
				</nav>
				<div className="min-w-0 max-w-[820px]">
					<Step id="need" n={1} title="What you need">
						<ul className="border border-line">
							{[
								[
									'An NVIDIA GPU with 16 GB of memory',
									'The speech models and the language model both run on it, one at a time.',
								],
								[
									'Docker with the NVIDIA Container Toolkit',
									'The engine runs in a container, so no Python or CUDA setup on the host.',
								],
								['Node 22 or newer, and pnpm 10', 'For the pipeline, the API and the review screen.'],
								['uv', 'Runs the engine’s unit tests on the host. Only needed for the tests.'],
							].map(([k, v]) => (
								<li
									key={k}
									className="grid gap-1 border-line px-5 py-4 sm:grid-cols-[1fr_1.2fr] sm:gap-6 [&:not(:first-child)]:border-t"
								>
									<strong>{k}</strong>
									<span className="text-[14.5px]">{v}</span>
								</li>
							))}
						</ul>
					</Step>

					<Step id="clone" n={2} title="Clone and install">
						<Code>{`git clone ${REPO_URL}.git
cd audio-transcription-pipeline
pnpm install`}</Code>
					</Step>

					<Step id="engine" n={3} title="Start the engine">
						<p>
							This builds the engine image and starts it on the GPU. Each model is downloaded the first time it is used
							and kept in a Docker volume.
						</p>
						<Code>{`pnpm engine:up`}</Code>
						<p>
							The engine listens on port 5005. It reads and writes one folder, <C>data/</C>, which is never committed.
						</p>
					</Step>

					<Step id="run" n={4} title="Start the app">
						<Code>{`pnpm dev             # API on 5006, review screen on http://localhost:5173`}</Code>
						<p>Open the address. The library is empty until you add a recording.</p>
					</Step>

					<Step id="first" n={5} title="Your first recording">
						<p>
							On the Recordings page choose an audio or video file and press Upload. The status line names each stage as
							it runs, and the recording’s page opens when it is done.
						</p>
						<p>Or from a terminal:</p>
						<Code>{`pnpm process talk.m4a
pnpm process call.wav --method mixAssign --speakers 2
pnpm process call.wav --people "Ann Lee, Bo Chen" --first "Ann Lee"`}</Code>
						<p>
							<C>--speakers</C> fixes the number of speakers when you know it. <C>--people</C> and <C>--first</C> tell
							it who is in the recording and who talks first, which become votes when it names the speakers.
						</p>
					</Step>

					<Step id="teach" n={6} title="Teach it a voice">
						<p>Give it about twenty seconds of one person speaking, and a name.</p>
						<Code>{`pnpm enroll ann.wav "Ann Lee"`}</Code>
						<p>
							You do not have to. Without it, each new voice becomes "Unknown 1", "Unknown 2" and so on, and you can
							rename them on the People page once you know who they are.
						</p>
					</Step>

					<Step id="score" n={7} title="Correct and score">
						<p>
							On a recording’s page press <strong>Create golden record</strong>, fix what is wrong, and tick{' '}
							<strong>Complete</strong>. The page then shows the run’s scores and the Differences tab.
						</p>
						<p>
							If you already have the transcript, press <strong>Import a transcript</strong> and choose a JSON file of
							speakers and turns. It becomes the golden record as it stands, and its words are locked.
						</p>
						<Code>{`{
  "speakers": [{ "id": "speaker_1", "source": "Ann Lee" }],
  "turns": [{ "speaker": "speaker_1", "start": 0.0, "end": 2.4, "text": "Can you hear me?" }]
}`}</Code>
						<Code>{`pnpm score talk.m4a`}</Code>
					</Step>

					<Step id="analyze" n={8} title="Ask it questions">
						<Code>{`pnpm analyze talk.m4a --task summary
pnpm analyze talk.m4a --ask "What did they decide?"`}</Code>
						<p>The same three buttons are at the bottom of a recording’s page.</p>
					</Step>

					<Step id="tests" n={9} title="Run the tests">
						<Code>{`pnpm check            # lint, types and every unit suite; no GPU needed
pnpm fixtures         # builds short test conversations from LibriSpeech
pnpm test:container   # engine tests that need the models
pnpm test:pipeline    # the pipeline against the running engine
pnpm test:web         # upload, review, correct and score in a real browser
pnpm testset          # runs the test set and writes the results table`}</Code>
						<p>
							The test audio is built on your machine and never committed. The{' '}
							<a
								href={repoFile('README.md')}
								className="text-ink underline decoration-edge underline-offset-4 hover:decoration-ink"
							>
								readme
							</a>{' '}
							says where it comes from.
						</p>
						<div className="flex flex-wrap gap-3 pt-4">
							<a href={REPO_URL} className="btn-solid !min-h-[42px] !px-5">
								<GitHubMark className="h-4 w-4" />
								Open the repository
							</a>
						</div>
					</Step>
				</div>
			</div>
		</>
	)
}
