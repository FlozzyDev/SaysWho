import { NavLink, Route, Routes } from 'react-router'
import { useAudioHotkeys } from './audio/useHotkeys'
import { cn } from './lib/cn'
import { Mark } from './lib/icons'
import Golden from './pages/Golden'
import People from './pages/People'
import Recording from './pages/Recording'
import Recordings from './pages/Recordings'
import Scores from './pages/Scores'

const link = ({ isActive }: { isActive: boolean }) =>
	cn(
		'flex h-full items-center border-b px-1 font-mono text-[11px] uppercase tracking-[0.16em] transition-colors hover:text-ink',
		isActive ? 'border-ink text-ink' : 'border-transparent text-dim',
	)

export default function App() {
	useAudioHotkeys()
	return (
		<div className="min-h-full">
			<header className="sticky top-0 z-20 flex h-12 items-center gap-4 sm:gap-8 border-b border-line bg-bg/90 px-5 backdrop-blur sm:px-8">
				<span className="flex items-center gap-3">
					<Mark />
					<span className="hidden font-display sm:inline text-[15px] font-semibold uppercase tracking-[0.08em]">
						Transcripts
					</span>
				</span>
				<nav className="flex h-full gap-4 sm:gap-6">
					<NavLink to="/" end className={link}>
						Recordings
					</NavLink>
					<NavLink to="/people" className={link}>
						People
					</NavLink>
					<NavLink to="/scores" className={link}>
						Scores
					</NavLink>
				</nav>
				<span className="label ml-auto hidden md:block">Runs on this machine</span>
			</header>
			<main className="mx-auto max-w-[1280px] px-5 py-8 sm:px-8">
				<Routes>
					<Route path="/" element={<Recordings />} />
					<Route path="/recordings/:sha256" element={<Recording />} />
					<Route path="/recordings/:sha256/golden" element={<Golden />} />
					<Route path="/people" element={<People />} />
					<Route path="/scores" element={<Scores />} />
				</Routes>
			</main>
		</div>
	)
}
