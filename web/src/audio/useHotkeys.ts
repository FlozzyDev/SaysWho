import { useHotkeys } from 'react-hotkeys-hook'
import { useTransport } from './store'

// Mount once, at the app root. The keys act on whichever source holds the transport.
export function useAudioHotkeys() {
	const t = () => useTransport.getState()
	useHotkeys('space', () => t().toggle(), { preventDefault: true })
	useHotkeys('escape', () => t().stop())
	useHotkeys('left', () => t().skipFine(-1))
	useHotkeys('right', () => t().skipFine(1))
	useHotkeys('shift+left', () => t().skipCoarse(-1))
	useHotkeys('shift+right', () => t().skipCoarse(1))
	useHotkeys('minus', () => t().stepRate(-1))
	useHotkeys('equal', () => t().stepRate(1))
	useHotkeys('0', () => t().resetRate())
}
