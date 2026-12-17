import { describe, expect, it } from 'vitest'
import { PART_BUDGET, parts } from './parts.js'
import { ask, NOT_HELD, notHeld, speakers, summary } from './tasks.js'

const size = (part) => part.join('\n').length

describe('parts', () => {
	it('keeps a transcript that fits as one part, even an empty one', () => {
		expect(parts(['[0:01] A: hi', '[0:02] B: hello'], 100)).toEqual([['[0:01] A: hi', '[0:02] B: hello']])
		expect(parts([], 100)).toEqual([[]])
	})

	it('cuts between lines, filling each part up to the budget', () => {
		const lines = ['aaaa', 'bbbb', 'cccc', 'dddd', 'ee']
		// 'aaaa\nbbbb' is 9 characters; adding '\ncccc' would make 14.
		expect(parts(lines, 9)).toEqual([['aaaa', 'bbbb'], ['cccc', 'dddd'], ['ee']])
		expect(parts(lines, 8)).toEqual([['aaaa'], ['bbbb'], ['cccc'], ['dddd', 'ee']])
		expect(parts(lines, 14)).toEqual([
			['aaaa', 'bbbb', 'cccc'],
			['dddd', 'ee'],
		])
	})

	it('never splits a line and keeps every line once, in order, under the budget', () => {
		const lines = Array.from({ length: 500 }, (_, i) => `[${i}:00] Speaker ${(i % 3) + 1}: ${'word '.repeat(i % 37)}`)
		const cut = parts(lines, 1000)
		expect(cut.flat()).toEqual(lines)
		expect(cut.length).toBeGreaterThan(1)
		for (const part of cut) expect(size(part)).toBeLessThanOrEqual(1000)
		for (const [i, part] of cut.slice(0, -1).entries()) expect(size([...part, cut[i + 1][0]])).toBeGreaterThan(1000)
	})

	it('gives a line longer than the budget a part of its own', () => {
		expect(parts(['ab', 'x'.repeat(20), 'cd'], 10)).toEqual([['ab'], ['x'.repeat(20)], ['cd']])
	})

	it('sits well under the engine limit of 12000 tokens at 3 characters a token', () => {
		expect(PART_BUDGET / 3 + 1500 / 3).toBeLessThan(12000 - 1000)
	})
})

const lines = ['[0:01] Speaker 1: The pump is broken.', '[0:05] Speaker 2: Then call Jo.']
const userOf = (messages) => messages.find((m) => m.role === 'user').content
const systemOf = (messages) => messages.find((m) => m.role === 'system').content

describe('summary in parts', () => {
	it('tells each part which part of how many it is, and leaves a single part as it was', () => {
		const one = summary.messages({ lines })
		const second = summary.messages({ lines, part: { n: 2, of: 3 } })
		expect(userOf(second)).toBe(
			userOf(one).replace('\n\nWrite', '\n\nThis is part 2 of 3 of the conversation.\n\nWrite'),
		)
		expect(userOf(one)).not.toContain('part')
	})

	it('asks one more call to summarise the part summaries, in order, skipping unreadable ones', () => {
		const { messages, result } = summary.combine([{ text: 'Pumps.' }, null, { text: 'Calling Jo.' }])
		expect(result).toBeUndefined()
		expect(userOf(messages)).toMatch(/3 consecutive parts[\s\S]*Pumps\.\n\nCalling Jo\.[\s\S]*five key points/)
	})

	it('has nothing to combine when no part could be read', () => {
		expect(summary.combine([null, null])).toEqual({ result: null })
	})
})

describe('ask in parts', () => {
	it('has each part end its answer with the marker when it does not hold the answer', () => {
		const part = ask.messages({ lines, input: 'Who fixes it?', part: { n: 1, of: 2 } })
		expect(systemOf(part)).toContain(`part 1 of 2`)
		expect(systemOf(part)).toMatch(new RegExp(`end your answer with this line: ${NOT_HELD}$`))
		expect(systemOf(ask.messages({ lines, input: 'Who fixes it?' }))).not.toContain(NOT_HELD)
	})

	it.each([
		['This part does not say.\nNOT IN THIS PART', true],
		['Not here.\n**Not in this part.**', true],
		['  not in this part  ', true],
		['Jo fixes it [0:05].', false],
		['It is not in this part of the house [0:01].', false],
	])('recognises the marker line in %j', (text, held) => {
		expect(notHeld(text)).toBe(held)
	})

	it('combines the parts that hold the answer by one more call, keeping their times', () => {
		const { messages } = ask.combine(
			[{ text: 'The pump broke [0:01].' }, { text: `Nothing.\n${NOT_HELD}` }, { text: 'Jo was called [61:05].' }],
			{ input: 'What happened?' },
		)
		const user = userOf(messages)
		expect(user).toMatch(/^Question: What happened\?/)
		expect(user).toContain('The pump broke [0:01].\n\nJo was called [61:05].')
		expect(user).not.toContain('Nothing.')
		expect(systemOf(messages)).toContain('[m:ss]')
	})

	it('takes a single part that holds the answer as it is, with no extra call', () => {
		expect(ask.combine([{ text: NOT_HELD }, { text: 'Jo [0:05].' }, null], { input: 'Who?' })).toEqual({
			result: { text: 'Jo [0:05].' },
		})
	})

	it('says so with no extra call when every part is set aside', () => {
		expect(ask.combine([{ text: `No.\n${NOT_HELD}` }, null], { input: 'Who?' })).toEqual({
			result: { text: 'The transcript does not hold the answer.' },
		})
	})
})

describe('speakers in parts', () => {
	const ids = ['speaker_1', 'speaker_2', 'speaker_3']
	const found = (...list) => ({
		speakers: ids.map((speaker, i) => ({ speaker, name: list[i]?.[0] ?? null, evidence: list[i]?.[1] ?? null })),
	})

	it('asks each part as for a whole transcript', () => {
		expect(speakers.messages({ lines, speakers: ids, part: { n: 2, of: 2 } })).toEqual(
			speakers.messages({ lines, speakers: ids }),
		)
	})

	it('takes, per speaker, the first part that names them, with its evidence', () => {
		const answers = [
			found(null, ['Jo', 'call Jo']),
			null,
			found(['Ana', "I'm Ana"], ['Joan', 'Joan here']),
			found(['Anna', 'Anna said']),
		]
		expect(speakers.combine(answers, { speakers: ids })).toEqual({
			result: {
				speakers: [
					{ speaker: 'speaker_1', name: 'Ana', evidence: "I'm Ana" },
					{ speaker: 'speaker_2', name: 'Jo', evidence: 'call Jo' },
					{ speaker: 'speaker_3', name: null, evidence: null },
				],
			},
		})
	})

	it('gives null when no part could be read', () => {
		expect(speakers.combine([null, null], { speakers: ids })).toEqual({ result: null })
	})
})
