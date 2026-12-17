import { cn } from '../lib/cn'

export type View = 'transcript' | 'diff'

const TABS: { view: View; label: string }[] = [
	{ view: 'transcript', label: 'Transcript' },
	{ view: 'diff', label: 'Differences' },
]

export const viewOf = (params: URLSearchParams): View => (params.get('view') === 'diff' ? 'diff' : 'transcript')

// Changes one search parameter and keeps the rest, so the run and the view survive each other's changes.
export function withParam(params: URLSearchParams, key: string, value: string | null) {
	const next = new URLSearchParams(params)
	if (value === null) next.delete(key)
	else next.set(key, value)
	return next
}

export default function ViewTabs({ view, onView }: { view: View; onView: (view: View) => void }) {
	return (
		<div role="tablist" className="flex gap-6 font-mono text-[11px] uppercase tracking-[0.16em]">
			{TABS.map((t) => (
				<button
					key={t.view}
					type="button"
					role="tab"
					aria-selected={t.view === view}
					onClick={() => onView(t.view)}
					className={cn(
						'border-b pb-1.5',
						t.view === view ? 'border-b border-ink text-ink' : 'border-transparent text-dim hover:text-ink',
					)}
				>
					{t.label}
				</button>
			))}
		</div>
	)
}
