import { Link } from 'react-router'
import { REPO_URL, repoFile } from '../lib/links'
import Mark from './Mark'

export default function Footer() {
	return (
		<footer className="border-t border-line">
			<div className="mx-auto grid max-w-[1320px] gap-10 px-5 py-14 sm:px-8 md:grid-cols-[1.4fr_1fr_1fr]">
				<div>
					<p className="flex items-center gap-3">
						<Mark />
						<span className="font-display text-[14px] font-semibold uppercase tracking-[0.08em]">
							Audio Transcription Pipeline
						</span>
					</p>
					<p className="prose-dim mt-4 max-w-[380px] text-[13.5px]">
						Speaker-labelled transcripts with a memory for voices. Open source, and it runs on your own machine.
					</p>
				</div>
				<div>
					<p className="label mb-4">This site</p>
					<ul className="space-y-2 text-[13.5px] text-dim">
						<li>
							<Link className="hover:text-ink" to="/">
								Overview
							</Link>
						</li>
						<li>
							<Link className="hover:text-ink" to="/how-it-works">
								How it works
							</Link>
						</li>
						<li>
							<Link className="hover:text-ink" to="/features">
								Features
							</Link>
						</li>
						<li>
							<Link className="hover:text-ink" to="/setup">
								Setup
							</Link>
						</li>
					</ul>
				</div>
				<div>
					<p className="label mb-4">The code</p>
					<ul className="space-y-2 text-[13.5px] text-dim">
						<li>
							<a className="hover:text-ink" href={REPO_URL}>
								GitHub repository
							</a>
						</li>
						<li>
							<a className="hover:text-ink" href={repoFile('README.md')}>
								Readme
							</a>
						</li>
						<li>
							<a className="hover:text-ink" href={repoFile('LICENSE')}>
								MIT licence
							</a>
						</li>
					</ul>
				</div>
			</div>
			<div className="border-t border-line">
				<p className="mx-auto max-w-[1320px] px-5 py-5 font-mono text-[11px] text-faint sm:px-8">
					The call shown on this site is a scripted meeting read by four text-to-speech voices; the transcript, names
					and scores are a real run on that audio. The measurements come from test recordings built from LibriSpeech and
					the AMI Meeting Corpus (both CC BY 4.0). The speakers' names are made up.
				</p>
			</div>
		</footer>
	)
}
