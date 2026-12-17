// Same values as the matching --color-* tokens in tailwind.css (colors.test.ts keeps them equal);
// canvas drawing cannot read CSS variables.
export const CANVAS_COLORS = {
	'speaker-1': '#35e0ff',
	'speaker-2': '#ff8a3d',
	'speaker-3': '#9cf25a',
	'speaker-4': '#ff5fa8',
	'speaker-5': '#a78bfa',
	'speaker-6': '#ffd84a',
	'speaker-7': '#2fd6a8',
	'speaker-8': '#ff7a7a',
	unassigned: '#6b7280',
	bg: '#05070b',
	line: '#1d2330',
	ink: '#eef1f6',
	dim: '#8a94a6',
	accent: '#ffffff',
} as const
