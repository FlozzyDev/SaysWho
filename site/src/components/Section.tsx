import clsx from 'clsx'
import type { ReactNode } from 'react'

interface Props {
	id?: string
	n: string
	name: string
	title: ReactNode
	lede?: ReactNode
	children: ReactNode
	className?: string
}

// A numbered section: a rule, "02 / NAME" in the margin, a heading, then the content.
export default function Section({ id, n, name, title, lede, children, className }: Props) {
	return (
		<section id={id} className={clsx('border-t border-line', className)}>
			<div className="mx-auto grid max-w-[1320px] gap-x-10 gap-y-6 px-5 py-20 sm:px-8 lg:grid-cols-[200px_1fr] lg:py-28">
				<p className="kicker lg:pt-3">
					<span className="text-ink">{n}</span> / {name}
				</p>
				<div className="min-w-0">
					<h2 className="display max-w-[900px] text-[clamp(30px,4.4vw,60px)]">{title}</h2>
					{lede && <p className="prose-dim mt-5 max-w-[660px] text-[16.5px]">{lede}</p>}
					<div className="mt-12">{children}</div>
				</div>
			</div>
		</section>
	)
}
