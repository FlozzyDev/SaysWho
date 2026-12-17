interface Props {
	text: string
	onType: (text: string) => void
	onSave: (text: string) => void
	onCancel: () => void
}

// Enter saves (an empty box deletes the words), Escape cancels. It stays open when the focus leaves it.
export default function EditBox({ text, onType, onSave, onCancel }: Props) {
	return (
		<span className="mr-1 inline-flex items-baseline gap-1">
			<input
				aria-label="Words"
				// biome-ignore lint/a11y/noAutofocus: the box opens on the reader's own key or double-click
				autoFocus
				value={text}
				size={Math.max(12, text.length + 2)}
				className="border border-ink bg-bg px-1 font-normal text-ink outline-none"
				onChange={(e) => onType(e.target.value)}
				onKeyDown={(e) => {
					if (e.key === 'Enter') onSave(e.currentTarget.value)
					else if (e.key === 'Escape') onCancel()
				}}
			/>
			<span className="text-[11px] text-dim">Enter saves, Esc cancels</span>
		</span>
	)
}
