import clsx from 'clsx'

interface Props {
	src: string
	alt: string
	caption?: string
	className?: string
	width?: number
	height?: number
}

// A screenshot of the review screen in a bracketed frame.
export default function Shot({ src, alt, caption, className, width = 1440, height = 900 }: Props) {
	return (
		<figure className={clsx('hud border border-line bg-panel', className)}>
			<img src={src} alt={alt} width={width} height={height} loading="lazy" className="block h-auto w-full" />
			{caption && <figcaption className="label border-t border-line px-4 py-3">{caption}</figcaption>}
		</figure>
	)
}
