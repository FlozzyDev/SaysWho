import clsx from 'clsx'
import { Link, NavLink } from 'react-router'
import { REPO_URL } from '../lib/links'
import Mark, { GitHubMark } from './Mark'

const links = [
	{ to: '/', name: 'Overview' },
	{ to: '/how-it-works', name: 'How it works' },
	{ to: '/features', name: 'Features' },
	{ to: '/setup', name: 'Setup' },
]

export default function Header() {
	return (
		<header className="sticky top-0 z-30 border-b border-line bg-bg/85 backdrop-blur">
			<div className="mx-auto flex h-14 max-w-[1320px] items-center gap-6 px-5 sm:px-8">
				<Link to="/" className="flex shrink-0 items-center gap-3" aria-label="Audio Transcription Pipeline, overview">
					<Mark />
					<span className="hidden font-display text-[14px] font-semibold uppercase tracking-[0.08em] lg:block">
						Audio Transcription Pipeline
					</span>
				</Link>
				<nav className="ml-auto flex h-full items-stretch gap-4 sm:gap-7">
					{links.map((l) => (
						<NavLink
							key={l.to}
							to={l.to}
							end
							className={({ isActive }) =>
								clsx(
									'flex items-center border-b font-mono text-[10.5px] uppercase tracking-[0.16em] transition-colors hover:text-ink sm:text-[11px]',
									isActive ? 'border-ink text-ink' : 'border-transparent text-dim',
									l.to === '/' && 'max-sm:hidden',
								)
							}
						>
							{l.name}
						</NavLink>
					))}
				</nav>
				<a href={REPO_URL} className="btn max-sm:hidden">
					<GitHubMark className="h-3.5 w-3.5" />
					GitHub
				</a>
			</div>
		</header>
	)
}
