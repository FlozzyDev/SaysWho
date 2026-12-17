import { useHotkeys } from 'react-hotkeys-hook'

export type EditKeys = {
	fix: () => void
	addAfter: () => void
	remove: () => void
	ignore: () => void
	clear: () => void
	newSpeaker: () => void
	moveToNth: (n: number) => void
	undo: () => void
}

const NOT_TYPED = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image'])

// Whether a key pressed in this element is the reader typing or choosing: text inputs, text areas, selects.
export function takesKeys(el: EventTarget | null) {
	if (!(el instanceof HTMLElement)) return false
	if (el.isContentEditable || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true
	return el instanceof HTMLInputElement && !NOT_TYPED.has(el.type)
}

// The editing keys. None of them is a transport key. They do not fire while a field that takes typing has focus,
// but do while a checkbox or button has it, so they work right after a click on Complete.
export function useEditKeys(keys: EditKeys, enabled: boolean) {
	const opts = {
		enabled,
		preventDefault: true,
		enableOnFormTags: true,
		ignoreEventWhen: (e: KeyboardEvent) => takesKeys(e.target),
	}
	useHotkeys('enter', keys.fix, opts)
	useHotkeys('a', keys.addAfter, opts)
	useHotkeys('delete', keys.remove, opts)
	useHotkeys('i', keys.ignore, opts)
	useHotkeys('c', keys.clear, opts)
	useHotkeys('n', keys.newSpeaker, opts)
	useHotkeys('mod+z', keys.undo, opts)
	useHotkeys('1, 2, 3, 4, 5, 6, 7, 8', (e) => keys.moveToNth(Number(e.key)), opts)
}

export const KEYS_LINE =
	'Keys: Space play or pause, Left and Right skip, Shift with them skips further, - and = speed, 0 normal speed, ' +
	'Esc stop. Click a word to select and play it, Shift-click to extend; Enter or double-click fixes the text, ' +
	'A adds words after, Delete removes, I ignores, 1 to 8 move to that speaker, N to a new one, C clears, ' +
	'Ctrl+Z (Cmd+Z) undoes the last save.'
