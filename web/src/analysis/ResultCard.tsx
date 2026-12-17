import type { Analysis, Message, SpeakerFinding, Verdict } from '../api/analysis'
import { when } from '../lib/fmt'

const th = 'px-2 py-1 text-left font-normal text-dim'

function SpeakersTable({ speakers, verdicts }: { speakers: SpeakerFinding[]; verdicts: Verdict[] }) {
	return (
		<table className="w-full text-[13px]">
			<thead>
				<tr>
					<th className={th}>Speaker</th>
					<th className={th}>Name heard</th>
					<th className={th}>Verdict</th>
					<th className={th}>Evidence</th>
				</tr>
			</thead>
			<tbody>
				{speakers.map((s) => (
					<tr key={s.speaker} className="border-t border-line align-top">
						<td className="px-2 py-1">{s.label ?? s.speaker}</td>
						<td className="px-2 py-1">{s.name ?? '-'}</td>
						<td className="px-2 py-1">{verdicts.find((v) => v.speaker === s.speaker)?.verdict ?? '-'}</td>
						<td className="px-2 py-1 text-dim">{s.evidence ?? '-'}</td>
					</tr>
				))}
			</tbody>
		</table>
	)
}

function Body({ a }: { a: Analysis }) {
	if (a.result == null) {
		return (
			<div>
				<p className="text-warn">The answer could not be read. Raw answer:</p>
				<pre className="mt-1 whitespace-pre-wrap text-[13px]">{a.output}</pre>
			</div>
		)
	}
	if ('speakers' in a.result) return <SpeakersTable speakers={a.result.speakers} verdicts={a.result.verdicts} />
	return <p className="whitespace-pre-wrap">{a.result.text}</p>
}

function Messages({ messages }: { messages: Message[] }) {
	return (
		<ul className="flex flex-col gap-2">
			{messages.map((m, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: the messages are fixed once stored
				<li key={i}>
					<span className="font-medium">{m.role}</span>
					<pre className="whitespace-pre-wrap">{m.content}</pre>
				</li>
			))}
		</ul>
	)
}

const callsOf = (prompt: Analysis['prompt']): Message[][] =>
	prompt.length && Array.isArray(prompt[0]) ? (prompt as Message[][]) : [prompt as Message[]]

export default function ResultCard({ a }: { a: Analysis }) {
	const calls = callsOf(a.prompt)
	const parts = a.result?.parts
	return (
		<li className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-3 text-[13px]">
			<p className="flex flex-wrap items-baseline gap-2">
				<span className="font-medium">{a.title}</span>
				<span className="text-dim">
					{when(a.createdAt)} - {a.model}
					{parts && parts > 1 ? ` in ${parts} parts` : ''}
				</span>
			</p>
			{a.input && <p className="italic">{a.input}</p>}
			<Body a={a} />
			<details className="text-[12px] text-dim">
				<summary className="cursor-pointer">Prompt</summary>
				{calls.length === 1 ? (
					<div className="mt-1">
						<Messages messages={calls[0]} />
					</div>
				) : (
					<ol className="mt-1 flex flex-col gap-3">
						{calls.map((messages, i) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: the calls are fixed once stored
							<li key={i}>
								<p className="font-medium">
									Call {i + 1} of {calls.length}
								</p>
								<Messages messages={messages} />
							</li>
						))}
					</ol>
				)}
			</details>
		</li>
	)
}
