import { tasks } from './analysis/tasks.js'
import { fusion } from './components/fusion.js'
import { identifySpeakers } from './components/identify.js'
import { mixAssign } from './components/mixAssign.js'
import { findSpeakers } from './components/speakers.js'

export const registry = {
	speakers: { auto: findSpeakers },
	transcript: { fusion, mixAssign },
	identity: { bank: identifySpeakers },
	analysis: tasks,
}

export function get(stage, name) {
	if (!Object.hasOwn(registry, stage))
		throw new Error(`unknown stage "${stage}"; known: ${Object.keys(registry).join(', ')}`)
	const names = registry[stage]
	if (!Object.hasOwn(names, name))
		throw new Error(`unknown ${stage} "${name}"; known: ${Object.keys(names).join(', ')}`)
	return names[name]
}
