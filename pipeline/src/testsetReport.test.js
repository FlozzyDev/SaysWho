import { describe, expect, it } from 'vitest'
import { formatTable, reportLines, WINDOW_S, windowErrors } from './testsetReport.js'

const row = (extra) => ({
	set: 'phone',
	recording: 'phone/call_a/mixed',
	method: 'fusion',
	kind: 'B',
	expectedKind: 'B',
	speakers: 2,
	expectedSpeakers: 2,
	wer: 0.1,
	cpwer: 0.2,
	identity: { right: 1, wrong: 0, missed: 0 },
	head: { missed: 1, total: 10 },
	rest: { missed: 0, total: 40 },
	seconds: 12.34,
	...extra,
})

describe('formatTable', () => {
	it('prints a header, one aligned row per run and averages per set and method', () => {
		const rows = [
			row(),
			row({ recording: 'phone/call_a/split', kind: 'C', expectedKind: 'C', wer: 0.3, cpwer: 0.4, seconds: 7.66 }),
			row({
				method: 'mixAssign',
				speakers: 3,
				identity: { right: 0, wrong: 1, missed: 0 },
				head: { missed: 0, total: 10 },
			}),
			row({ set: 'ami', recording: 'ami/ES2002b/audio', method: 'mixAssign', error: 'engine said no' }),
		]
		const lines = formatTable(rows)
		expect(lines[0].split(/\s{2,}/)).toEqual([
			'recording',
			'method',
			'kind',
			'speakers',
			'WER',
			'cpWER',
			'id r/w/m',
			'head lost',
			'rest lost',
			'seconds',
		])
		expect(lines[1]).toMatch(/^-+$/)
		expect(lines[2].split(/\s{2,}/)).toEqual([
			'phone/call_a/mixed',
			'fusion',
			'B/B',
			'2/2',
			'10.0%',
			'20.0%',
			'1/0/0',
			'10.0%',
			'0.0%',
			'12.3',
		])
		expect(lines[3].indexOf('fusion')).toBe(lines[2].indexOf('fusion'))
		expect(lines[5]).toMatch(/^ami\/ES2002b\/audio\s+mixAssign\s+error: engine said no$/)
		expect(lines[6]).toMatch(/^-+$/)
		const averages = lines.slice(7).map((l) => l.split(/\s{2,}/))
		expect(averages).toEqual([
			['phone (2)', 'fusion', '2/2 right', '2/2 right', '20.0%', '30.0%', '2/0/0', '10.0%', '0.0%', '10.0'],
			['all (2)', 'fusion', '2/2 right', '2/2 right', '20.0%', '30.0%', '2/0/0', '10.0%', '0.0%', '10.0'],
			['phone (1)', 'mixAssign', '1/1 right', '0/1 right', '10.0%', '20.0%', '0/1/0', '0.0%', '0.0%', '12.3'],
			['ami (0 of 1)', 'mixAssign', '0/0 right', '0/0 right', '-', '-', '0/0/0', '-', '-', '-'],
			['all (1 of 2)', 'mixAssign', '1/1 right', '0/1 right', '10.0%', '20.0%', '0/1/0', '0.0%', '0.0%', '12.3'],
		])
	})
})

describe('formatTable on the long set', () => {
	const long = (extra) => row({ set: 'long', recording: 'long/long60/mixed', seconds: 900, length: 3600, ...extra })

	it('gives long rows their wall time as a multiple of the length, and keeps own-clip identity out of the totals', () => {
		const rows = [
			row(),
			long(),
			long({
				recording: 'long/meeting10/audio',
				seconds: 300,
				length: 600,
				identity: { right: 3, wrong: 1, missed: 0 },
				ownClips: true,
			}),
		]
		const lines = formatTable(rows).map((l) => l.split(/\s{2,}/))
		expect(lines[2][9]).toBe('12.3')
		expect(lines[3][9]).toBe('900.0 = 0.25x')
		expect(lines[4][6]).toBe('3/1/0*')
		expect(lines[4][9]).toBe('300.0 = 0.50x')
		const averages = lines.slice(6)
		expect(averages[0]).toEqual([
			'phone (1)',
			'fusion',
			'1/1 right',
			'1/1 right',
			'10.0%',
			'20.0%',
			'1/0/0',
			'10.0%',
			'0.0%',
			'12.3',
		])
		expect(averages[1].slice(6)).toEqual(['1/0/0', '10.0%', '0.0%', '600.0 = 0.38x'])
		expect(averages[2][0]).toBe('all (3)')
		expect(averages[2][6]).toBe('2/0/0')
		expect(averages[2][9]).toBe('404.1')
		expect(averages.at(-1).join(' ')).toMatch(/^\* enrolment clips cut from speech inside the recording/)
	})

	it('adds no note when no row reuses its own clips', () => {
		expect(formatTable([row()]).at(-1)).not.toMatch(/^\*/)
	})
})

describe('windowErrors', () => {
	const at = (type, start, golden = true) => ({
		type,
		...(golden && { golden: { w: 'x', start, speaker: 'speaker_1' } }),
		...(type !== 'missed' && { run: { w: 'x', start, speaker: 'speaker_1' } }),
	})

	it('counts errors over golden words per window, placing extra words by their own start', () => {
		expect(WINDOW_S).toBe(600)
		const diff = [at('same', 10), at('wrong', 599), at('same', 1300), at('missed', 1500), at('extra', 1700, false)]
		expect(windowErrors(diff)).toEqual([
			{ errors: 1, words: 2 },
			{ errors: 0, words: 0 },
			{ errors: 2, words: 2 },
		])
	})

	it('prints a line per long row in the report', () => {
		const r = row({
			set: 'long',
			recording: 'long/x/mixed',
			length: 1300,
			people: [],
			mapping: { pairs: [] },
			problems: [],
		})
		const lines = reportLines(
			[
				{
					...r,
					windows: [
						{ errors: 1, words: 4 },
						{ errors: 0, words: 0 },
					],
				},
			],
			[],
		)
		expect(lines).toContain('long/x/mixed fusion: 0-10 25.0%, 10-20 -')
	})
})
