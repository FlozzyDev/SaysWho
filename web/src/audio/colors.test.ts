import css from '../styles/tailwind.css?raw'
import { CANVAS_COLORS } from './colors'

describe('CANVAS_COLORS', () => {
	it.each(Object.entries(CANVAS_COLORS))('%s equals its tailwind token', (name, hex) => {
		const m = css.match(new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]+)`))
		expect(m?.[1].toLowerCase()).toBe(hex)
	})
})
