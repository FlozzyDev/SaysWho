import { useEffect } from 'react'
import { Route, Routes, useLocation } from 'react-router'
import Footer from './components/Footer'
import Header from './components/Header'
import Features from './pages/Features'
import HowItWorks from './pages/HowItWorks'
import NotFound from './pages/NotFound'
import Overview from './pages/Overview'
import Setup from './pages/Setup'

function ScrollToTop() {
	const { pathname, hash } = useLocation()
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new page starts at the top
	useEffect(() => {
		if (hash) {
			document.getElementById(hash.slice(1))?.scrollIntoView()
			return
		}
		window.scrollTo(0, 0)
	}, [pathname, hash])
	return null
}

export default function App() {
	return (
		<>
			<ScrollToTop />
			<Header />
			<main>
				<Routes>
					<Route path="/" element={<Overview />} />
					<Route path="/how-it-works" element={<HowItWorks />} />
					<Route path="/features" element={<Features />} />
					<Route path="/setup" element={<Setup />} />
					<Route path="*" element={<NotFound />} />
				</Routes>
			</main>
			<Footer />
		</>
	)
}
