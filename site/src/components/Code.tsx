import { useState } from 'react'

export default function Code({ children }: { children: string }) {
	const [copied, setCopied] = useState(false)
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(children)
		} catch {
			return
		}
		setCopied(true)
		setTimeout(() => setCopied(false), 1600)
	}
	return (
		<div className="hud relative my-5 border border-line bg-panel">
			<button
				type="button"
				onClick={copy}
				className="label absolute top-0 right-0 border-b border-l border-line px-3 py-2 hover:text-ink"
			>
				{copied ? 'Copied' : 'Copy'}
			</button>
			<pre className="overflow-x-auto px-5 py-4 pr-20 font-mono text-[13px] leading-[1.75] text-ink">
				<code>{children}</code>
			</pre>
		</div>
	)
}

export function C({ children }: { children: string }) {
	return <code className="border border-line bg-panel px-1.5 py-0.5 font-mono text-[0.86em] text-ink">{children}</code>
}
