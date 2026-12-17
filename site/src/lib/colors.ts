// The same values as the theme's tokens; the 3D view cannot read CSS variables.
export const COLORS = {
	bg: '#05070b',
	line: '#1d2330',
	ink: '#eef1f6',
	speaker_1: '#35e0ff',
	speaker_2: '#ff8a3d',
	speaker_3: '#9cf25a',
	speaker_4: '#ff5fa8',
} as const

export const colorOf = (speaker: string): string => COLORS[speaker as keyof typeof COLORS] ?? '#6b7280'
