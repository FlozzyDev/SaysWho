import type { ReactNode } from 'react'

export default function PageHead({
	kicker,
	title,
	children,
}: {
	kicker: string
	title: ReactNode
	children: ReactNode
}) {
	return (
		<div className="mx-auto max-w-[1320px] px-5 pt-16 pb-16 sm:px-8 lg:pt-24 lg:pb-20">
			<p className="kicker">{kicker}</p>
			<h1 className="display mt-6 max-w-[1000px] text-[clamp(40px,6vw,92px)]">{title}</h1>
			<p className="prose-dim mt-7 max-w-[640px] text-[17px]">{children}</p>
		</div>
	)
}
