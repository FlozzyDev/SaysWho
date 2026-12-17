import { neutralLabel } from '../bank.js'
import { normTok } from '../lex.js'
import { namesMatch } from '../names.js'
import { clock } from '../words.js'

// Longest question the user may ask, in characters.
export const MAX_QUESTION = 500

const LINE_HEAD = /^\[\d+:\d\d\] [^:]*: /

export const transcriptLines = (turns, labels) =>
	turns.map((t) => `[${clock(t.start)}] ${labels[t.speaker] ?? neutralLabel(t.speaker)}: ${t.text}`)

const transcript = (lines) => `Transcript:\n${lines.join('\n')}`

const READING =
	'Each transcript line is [m:ss] Speaker: words. The transcript comes from speech recognition and may hold mistakes.'

const plainText = (text) => {
	const t = String(text ?? '').trim()
	return t ? { text: t } : null
}

const SUMMARY_ASK =
	'Write one short paragraph on what the conversation was about. Then give up to five key points, each on its own line starting with "- ".'

const partLine = (part) => (part ? `\n\nThis is part ${part.n} of ${part.of} of the conversation.` : '')

export const summary = {
	name: 'summary',
	title: 'Summary',
	takesInput: false,
	maxTokens: 400,
	messages: ({ lines, part }) => [
		{ role: 'system', content: `You summarise conversations from their transcript. ${READING}` },
		{ role: 'user', content: `${transcript(lines)}${partLine(part)}\n\n${SUMMARY_ASK}` },
	],
	parse: plainText,
	combine(results) {
		const held = results.filter(Boolean)
		if (!held.length) return { result: null }
		return {
			messages: [
				{ role: 'system', content: 'You summarise conversations from summaries of their parts.' },
				{
					role: 'user',
					content: `Summaries of the ${results.length} consecutive parts of one conversation, in order:\n\n${held.map((r) => r.text).join('\n\n')}\n\n${SUMMARY_ASK}`,
				},
			],
		}
	},
}

// The line a part's answer ends with when that part does not hold the answer.
export const NOT_HELD = 'NOT IN THIS PART'

const bare = (line) =>
	line
		.toUpperCase()
		.replace(/[^A-Z ]/g, '')
		.trim()

export const notHeld = (text) =>
	String(text ?? '')
		.split('\n')
		.some((line) => bare(line) === NOT_HELD)

export const ask = {
	name: 'ask',
	title: 'Question',
	takesInput: true,
	maxTokens: 400,
	messages({ lines, input, part }) {
		const question = String(input ?? '').trim()
		if (!question || question.length > MAX_QUESTION)
			throw new Error(`a question is 1 to ${MAX_QUESTION} characters, got ${question.length}`)
		const inPart = part
			? ` You see part ${part.n} of ${part.of} of the transcript. If this part does not hold the answer, end your answer with this line: ${NOT_HELD}`
			: ''
		return [
			{
				role: 'system',
				content: `You answer questions about a recorded conversation. ${READING} Answer only from the transcript. If the transcript does not hold the answer, say so plainly. Give the time, as [m:ss], of each line your answer relies on.${inPart}`,
			},
			{ role: 'user', content: `${transcript(lines)}\n\nQuestion: ${question}` },
		]
	},
	parse: plainText,
	combine(results, { input }) {
		const held = results.filter((r) => r && !notHeld(r.text))
		if (!held.length) return { result: { text: 'The transcript does not hold the answer.' } }
		if (held.length === 1) return { result: held[0] }
		return {
			messages: [
				{
					role: 'system',
					content:
						'You combine answers to one question, each taken from a different part of a recorded conversation, into one answer. Use only what the answers say. Keep every time given as [m:ss].',
				},
				{
					role: 'user',
					content: `Question: ${input}\n\nAnswers from the parts, in order:\n\n${held.map((r) => r.text).join('\n\n')}\n\nWrite one answer to the question.`,
				},
			],
		}
	},
}

const SPEAKERS_SHAPE =
	'{"speakers": [{"speaker": "Speaker 1", "name": "the name, or null", "evidence": "the line that shows it, or null"}]}'

// The first JSON object or array in the text, or undefined; small models wrap their JSON in prose.
export function firstJson(text) {
	const s = String(text ?? '')
	for (let start = 0; start < s.length; start++) {
		if (s[start] !== '{' && s[start] !== '[') continue
		let depth = 0
		let quoted = false
		for (let i = start; i < s.length; i++) {
			const c = s[i]
			if (quoted) {
				if (c === '\\') i++
				else if (c === '"') quoted = false
			} else if (c === '"') quoted = true
			else if (c === '{' || c === '[') depth++
			else if (c === '}' || c === ']') {
				if (--depth === 0) {
					try {
						return JSON.parse(s.slice(start, i + 1))
					} catch {
						break
					}
				}
			}
		}
	}
	return undefined
}

const speakerId = (value) => {
	const n = String(value ?? '').match(/\d+/)
	return n ? `speaker_${Number(n[0])}` : null
}

const possessive = (t) => t.replace(/'s$/, '')

// Words the transcript only ever writes with a capital: the candidates for a name. A word also seen in lower
// case ("the", "stone" in "set in stone") is ordinary speech.
const nameTokens = (lines) => {
	const capital = new Set()
	const lower = new Set()
	for (const line of lines) {
		for (const raw of line.replace(LINE_HEAD, '').split(/\s+/)) {
			const t = possessive(normTok(raw))
			if (t) (/^[^A-Za-z]*[A-Z]/.test(raw) ? capital : lower).add(t)
		}
	}
	return new Set([...capital].filter((t) => !lower.has(t)))
}

// Only the words of a name that the transcript holds as names are kept, null when none are; a small model
// invents names.
const heard = (name, tokens) => {
	const kept = name
		.split(/\s+/)
		.map((w) => w.replace(/[^\p{L}']/gu, ''))
		.filter((w) => tokens.has(possessive(normTok(w))))
	return kept.length ? kept.join(' ') : null
}

const asText = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null)

export const speakers = {
	name: 'speakers',
	title: 'Who is speaking',
	takesInput: false,
	neutral: true,
	maxTokens: 400,
	messages: ({ lines, speakers: ids }) => [
		{
			role: 'system',
			content: `You work out who the speakers in a conversation are, going only by what is said. ${READING} A speaker's name is known only when they say it themselves or someone calls them by it. Never guess a name the transcript does not contain.`,
		},
		{
			role: 'user',
			content: `${transcript(lines)}\n\nSpeakers: ${ids.map(neutralLabel).join(', ')}.\nFor each speaker, give the name they are called or call themselves, or null, and the line that shows it. Answer with JSON only, in this shape:\n${SPEAKERS_SHAPE}`,
		},
	],
	parse(text, { speakers: ids, lines }) {
		const json = firstJson(text)
		const list = Array.isArray(json) ? json : json?.speakers
		if (!Array.isArray(list)) return null
		const tokens = nameTokens(lines)
		const said = new Map()
		for (const item of list) {
			const id = speakerId(item?.speaker)
			if (!ids.includes(id) || said.has(id)) continue
			const given = asText(item.name)
			const name = given && heard(given, tokens)
			said.set(id, name ? { name, evidence: asText(item.evidence) } : null)
		}
		return {
			speakers: ids.map((speaker) => ({ speaker, name: null, evidence: null, ...said.get(speaker) })),
		}
	},
	// Per speaker, the first part that names them wins, with its evidence.
	combine(results, { speakers: ids }) {
		const read = results.filter(Boolean)
		if (!read.length) return { result: null }
		const named = (id) => read.map((r) => r.speakers.find((s) => s.speaker === id)).find((s) => s?.name)
		return { result: { speakers: ids.map((speaker) => named(speaker) ?? { speaker, name: null, evidence: null }) } }
	},
}

const words = (name) => name.trim().split(/\s+/)

// Two full names must agree on both first and last name; a single word may be either (some are addressed
// by surname alone).
export const samePerson = (a, b) => {
	const x = words(a)
	const y = words(b)
	const first = namesMatch(x[0], y[0])
	const last = namesMatch(x.at(-1), y.at(-1))
	return x.length > 1 && y.length > 1 ? first && last : first || last
}

// The model's names against the pipeline's. A name from the model is only ever a suggestion (decision 18).
export const verdicts = (result, people) =>
	result.speakers.map(({ speaker, name }) => {
		const known = people.find((p) => p.speaker === speaker)?.name ?? null
		const verdict =
			name == null ? 'no name heard' : known == null ? 'suggestion' : samePerson(name, known) ? 'agrees' : 'differs'
		return { speaker, name, known, verdict }
	})

export const tasks = { summary, speakers, ask }
