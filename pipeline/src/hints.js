const METHODS = ['fusion', 'mixAssign']
const FORCED = ['split', 'mixed']

// The run options a person can give, as strings, checked once for the command line and the API alike.
// `flag` names a field in messages, so each caller speaks its own words (--max-speakers or maxSpeakers).
export function runOptions(
	{ method = 'fusion', speakers, maxSpeakers, force, people, first, identity = true },
	flag = (key) => key,
) {
	const count = (key, value) => {
		if (value === undefined) return undefined
		const n = Number(value)
		if (!Number.isInteger(n) || n < 1 || n > 4) throw new Error(`${flag(key)} must be a whole number from 1 to 4`)
		return n
	}
	if (!METHODS.includes(method)) throw new Error(`${flag('method')} must be one of ${METHODS.join(', ')}`)
	if (force !== undefined && !FORCED.includes(force))
		throw new Error(`${flag('force')} must be one of ${FORCED.join(', ')}`)
	const names = people
		?.split(',')
		.map((name) => name.trim())
		.filter(Boolean)
	const firstName = first?.trim() || undefined
	if (names?.length === 0) throw new Error(`${flag('people')} needs at least one name`)
	if (firstName && names && !names.some((name) => name.toLowerCase() === firstName.toLowerCase()))
		throw new Error(`${flag('first')} must be one of the ${flag('people')} names`)
	if (!identity && (names || firstName)) throw new Error(`${flag('people')} and ${flag('first')} need identity on`)
	const config = Object.fromEntries(
		Object.entries({
			transcript: method,
			maxSpeakers: count('maxSpeakers', maxSpeakers),
			exact: count('speakers', speakers),
			force,
			people: names,
			first: firstName,
		}).filter(([, v]) => v !== undefined),
	)
	return { config, identity }
}
