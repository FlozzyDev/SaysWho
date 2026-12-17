import { describe, expect, it } from 'vitest'
import { get } from '../registry.js'
import { ask, firstJson, MAX_QUESTION, speakers, summary, transcriptLines, verdicts } from './tasks.js'

const turn = (speaker, start, text) => ({ speaker, start, end: start + 1, text })

const turns = [
	turn('speaker_1', 1.2, "Hi, I'm Mara. Shall we look at the garden plan?"),
	turn('speaker_2', 4, 'Sure Mara. Theo here, I brought the seed list.'),
	turn('unassigned', 9, 'mm'),
	turn('speaker_1', 72.9, "Thanks Theo. Let's plant beans first."),
]

const neutral = { speaker_1: 'Speaker 1', speaker_2: 'Speaker 2', unassigned: 'Unassigned' }
const lines = transcriptLines(turns, neutral)
const ids = ['speaker_1', 'speaker_2']

const userText = (messages) => messages.find((m) => m.role === 'user').content
const allText = (messages) => messages.map((m) => m.content).join('\n')

describe('transcriptLines', () => {
	it('gives one line per turn with its start time and label', () => {
		expect(
			transcriptLines(turns, { speaker_1: 'Mara Quill', speaker_2: 'Unknown 4', unassigned: 'Unassigned' }),
		).toEqual([
			"[0:01] Mara Quill: Hi, I'm Mara. Shall we look at the garden plan?",
			'[0:04] Unknown 4: Sure Mara. Theo here, I brought the seed list.',
			'[0:09] Unassigned: mm',
			"[1:12] Mara Quill: Thanks Theo. Let's plant beans first.",
		])
	})
})

describe('registry', () => {
	it('holds the three tasks by name', () => {
		expect(get('analysis', 'summary')).toBe(summary)
		expect(get('analysis', 'speakers')).toBe(speakers)
		expect(get('analysis', 'ask')).toBe(ask)
		expect(() => get('analysis', 'mood')).toThrow('known: summary, speakers, ask')
	})
})

describe('summary', () => {
	it('sends the transcript and asks for a paragraph and up to five points', () => {
		const live = transcriptLines(turns, { ...neutral, speaker_1: 'Mara Quill' })
		const messages = summary.messages({ lines: live, speakers: ids })
		expect(messages.map((m) => m.role)).toEqual(['system', 'user'])
		expect(userText(messages)).toContain("[0:01] Mara Quill: Hi, I'm Mara.")
		expect(userText(messages)).toMatch(/paragraph.*five/s)
	})

	it('reads any non-empty answer as text', () => {
		expect(summary.parse('  A talk about a garden.\n- beans  ')).toEqual({ text: 'A talk about a garden.\n- beans' })
		expect(summary.parse('   ')).toBeNull()
	})
})

describe('ask', () => {
	it('puts the question after the transcript and keeps the model to it', () => {
		const messages = ask.messages({ lines, speakers: ids, input: '  What is planted first?  ' })
		expect(userText(messages)).toMatch(/\[1:12\] Speaker 1: Thanks Theo[\s\S]*Question: What is planted first\?$/)
		const system = messages[0].content
		expect(system).toContain('only from the transcript')
		expect(system).toContain('does not hold the answer, say so plainly')
		expect(system).toContain('[m:ss]')
	})

	it('refuses an empty or over-long question', () => {
		expect(() => ask.messages({ lines, speakers: ids, input: '   ' })).toThrow('1 to 500 characters')
		expect(() => ask.messages({ lines, speakers: ids, input: 'x'.repeat(MAX_QUESTION + 1) })).toThrow('got 501')
		expect(() => ask.messages({ lines, speakers: ids, input: 'x'.repeat(MAX_QUESTION) })).not.toThrow()
	})
})

describe('speakers', () => {
	it('lists the neutral speaker labels and asks for JSON', () => {
		const messages = speakers.messages({ lines, speakers: ids })
		expect(userText(messages)).toContain('Speakers: Speaker 1, Speaker 2.')
		expect(userText(messages)).toContain('"speakers": [{"speaker": "Speaker 1"')
		expect(allText(messages)).not.toContain('Quill')
	})

	const parse = (text) => speakers.parse(text, { speakers: ids, lines })

	it('reads clean JSON', () => {
		const text = JSON.stringify({
			speakers: [
				{ speaker: 'Speaker 1', name: 'Mara', evidence: "Hi, I'm Mara." },
				{ speaker: 'Speaker 2', name: 'Theo', evidence: 'Theo here' },
			],
		})
		expect(parse(text)).toEqual({
			speakers: [
				{ speaker: 'speaker_1', name: 'Mara', evidence: "Hi, I'm Mara." },
				{ speaker: 'speaker_2', name: 'Theo', evidence: 'Theo here' },
			],
		})
	})

	it('reads the first JSON value out of prose, braces inside strings included', () => {
		const text =
			'Here is the answer {not json}:\n```json\n[{"speaker": "Speaker 2", "name": "Theo", "evidence": "a {brace}"}]\n```\nDone. {"speakers": []}'
		expect(parse(text).speakers).toEqual([
			{ speaker: 'speaker_1', name: null, evidence: null },
			{ speaker: 'speaker_2', name: 'Theo', evidence: 'a {brace}' },
		])
	})

	it('gives null for an answer with no usable JSON', () => {
		expect(parse('I could not tell who anyone is.')).toBeNull()
		expect(parse('{"speakers": "none"}')).toBeNull()
		expect(parse('{"speakers": [')).toBeNull()
	})

	it('keeps only the words of a name that were said, in order', () => {
		const text = JSON.stringify([
			{ speaker: 'Speaker 1', name: 'Mara Quill', evidence: "I'm Mara" },
			{ speaker: 'Speaker 2', name: 'Dr Theo Mara', evidence: 'Theo here' },
		])
		expect(parse(text).speakers).toEqual([
			{ speaker: 'speaker_1', name: 'Mara', evidence: "I'm Mara" },
			{ speaker: 'speaker_2', name: 'Theo Mara', evidence: 'Theo here' },
		])
	})

	it('does not take an ordinary word of the transcript for a name', () => {
		const said = [
			'[0:00] Speaker 1: Hi, I am Mara from the office.',
			'[0:04] Speaker 2: Hello Mara, the plan is set in stone. The end.',
		]
		const name = (given) =>
			speakers.parse(JSON.stringify([{ speaker: 'Speaker 1', name: given, evidence: 'x' }]), {
				speakers: ['speaker_1'],
				lines: said,
			}).speakers[0].name
		expect(name('The Manager')).toBeNull()
		expect(name('Ivy Stone')).toBeNull()
		expect(name('Mara (from the office)')).toBe('Mara')
		expect(name("Mara's")).toBe("Mara's")
	})

	it('drops a name none of whose words were said', () => {
		const text = JSON.stringify([
			{ speaker: 'Speaker 1', name: 'Ivy Lund', evidence: 'x' },
			{ speaker: 'Speaker 2', name: 'Speaker', evidence: 'the label' },
		])
		expect(parse(text).speakers).toEqual([
			{ speaker: 'speaker_1', name: null, evidence: null },
			{ speaker: 'speaker_2', name: null, evidence: null },
		])
	})

	it('keeps only the speakers the run has, the first answer for each', () => {
		const text = JSON.stringify([
			{ speaker: 'Speaker 3', name: 'Mara', evidence: 'x' },
			{ speaker: 'Unassigned', name: 'Theo', evidence: 'x' },
			{ speaker: 'speaker_2', name: 'theo', evidence: null },
			{ speaker: 'Speaker 2', name: 'Mara', evidence: 'x' },
		])
		expect(parse(text).speakers).toEqual([
			{ speaker: 'speaker_1', name: null, evidence: null },
			{ speaker: 'speaker_2', name: 'theo', evidence: null },
		])
	})
})

describe('firstJson', () => {
	it('skips openers that do not start valid JSON', () => {
		expect(firstJson('a [b] then {"x": 1}')).toEqual({ x: 1 })
		expect(firstJson('no json')).toBeUndefined()
	})
})

describe('verdicts', () => {
	const result = {
		speakers: [
			{ speaker: 'speaker_1', name: 'Mara', evidence: 'x' },
			{ speaker: 'speaker_2', name: 'Theo', evidence: 'x' },
			{ speaker: 'speaker_3', name: 'Joe', evidence: 'x' },
			{ speaker: 'speaker_4', name: null, evidence: null },
		],
	}

	it('compares each name with the pipeline own', () => {
		const people = [
			{ speaker: 'speaker_1', entityId: 1, name: 'Mara Quill' },
			{ speaker: 'speaker_2', entityId: 2, name: 'Ben Ode' },
			{ speaker: 'speaker_3', entityId: 3, name: null },
			{ speaker: 'speaker_4', entityId: 4, name: 'Ivy Lund' },
		]
		expect(verdicts(result, people)).toEqual([
			{ speaker: 'speaker_1', name: 'Mara', known: 'Mara Quill', verdict: 'agrees' },
			{ speaker: 'speaker_2', name: 'Theo', known: 'Ben Ode', verdict: 'differs' },
			{ speaker: 'speaker_3', name: 'Joe', known: null, verdict: 'suggestion' },
			{ speaker: 'speaker_4', name: null, known: 'Ivy Lund', verdict: 'no name heard' },
		])
	})

	it('matches by nickname or surname, and treats a speaker the bank lacks as unnamed', () => {
		const people = [
			{ speaker: 'speaker_1', entityId: 1, name: 'Ms Quill' },
			{ speaker: 'speaker_3', entityId: 3, name: 'Joseph Hart' },
		]
		expect(verdicts(result, people).map((v) => v.verdict)).toEqual(['differs', 'suggestion', 'agrees', 'no name heard'])
		const bySurname = { speakers: [{ speaker: 'speaker_1', name: 'Quill', evidence: 'x' }] }
		expect(verdicts(bySurname, [{ speaker: 'speaker_1', name: 'Mara Quill' }])[0].verdict).toBe('agrees')
	})

	it('needs both first and last name to match when both names are full', () => {
		const said = (name) => ({ speakers: [{ speaker: 'speaker_1', name, evidence: 'x' }] })
		const known = [{ speaker: 'speaker_1', name: 'Mara Quill' }]
		expect(verdicts(said('Mara Stone'), known)[0].verdict).toBe('differs')
		expect(verdicts(said('Ben Quill'), known)[0].verdict).toBe('differs')
		expect(verdicts(said('Mara Quill'), known)[0].verdict).toBe('agrees')
		expect(verdicts(said('Mara'), known)[0].verdict).toBe('agrees')
	})
})
