import { PART_BUDGET, parts } from './analysis/parts.js'
import { transcriptLines, verdicts } from './analysis/tasks.js'
import { neutralLabel, peopleOf, runLabels } from './bank.js'
import { get } from './registry.js'
import { turns } from './words.js'

// Stands between the raw answers of a run in parts, which are stored as one text.
export const OUTPUT_BREAK = '\n\n----\n\n'

// Reads a stored run and stores the model's answer beside it; the run and the bank are only read.
export async function analyze(runId, taskName, { store, bank, engine, now = Date.now, input }) {
	const task = get('analysis', taskName)
	const run = store.run(runId)
	if (!run) throw new Error(`there is no run ${runId}`)
	const given = input == null ? null : String(input).trim()
	if (task.takesInput && !given) throw new Error(`the ${task.name} task needs an input`)
	if (!task.takesInput && input != null) throw new Error(`the ${task.name} task takes no input`)

	const speakers = (run.result.speakers ?? []).map((s) => s.id)
	const shown = [...speakers, 'unassigned']
	const labels = task.neutral
		? Object.fromEntries(shown.map((s) => [s, neutralLabel(s)]))
		: runLabels(bank, runId, shown)
	const lines = transcriptLines(turns(run.result.words ?? []), labels)
	const chunks = parts(lines, PART_BUDGET)

	const prompts = []
	const outputs = []
	let model
	const started = now()
	const call = async (messages) => {
		prompts.push(messages)
		const answer = await engine.llm(messages, { maxTokens: task.maxTokens })
		outputs.push(answer.text)
		model = answer.model
		return answer.text
	}

	let parsed
	if (chunks.length === 1) {
		parsed = task.parse(await call(task.messages({ lines, speakers, input: given })), { speakers, lines })
	} else {
		const of = chunks.length
		const each = chunks.map((part, i) => task.messages({ lines: part, speakers, input: given, part: { n: i + 1, of } }))
		const results = []
		for (const [i, messages] of each.entries())
			results.push(task.parse(await call(messages), { speakers, lines: chunks[i] }))
		const combined = task.combine(results, { input: given, speakers })
		const answer = combined.messages ? task.parse(await call(combined.messages), { speakers, lines }) : combined.result
		parsed = answer && { ...answer, parts: of }
	}
	const seconds = (now() - started) / 1000
	const result =
		parsed && task.name === 'speakers' ? { ...parsed, verdicts: verdicts(parsed, peopleOf(bank, runId)) } : parsed
	const single = chunks.length === 1
	return store.addAnalysis({
		runId,
		task: task.name,
		input: given,
		model,
		prompt: single ? prompts[0] : prompts,
		output: single ? outputs[0] : outputs.join(OUTPUT_BREAK),
		result,
		seconds,
	})
}
