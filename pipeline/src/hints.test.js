import { describe, expect, it } from 'vitest'
import { runOptions } from './hints.js'

describe('runOptions', () => {
	it('turns the given strings into a run config, leaving out what was not given', () => {
		expect(runOptions({ method: 'mixAssign', speakers: '2', maxSpeakers: '3', force: 'mixed' })).toEqual({
			config: { transcript: 'mixAssign', exact: 2, maxSpeakers: 3, force: 'mixed' },
			identity: true,
		})
		expect(runOptions({ people: ' Ann Lee, ,Bo ', first: 'ann lee ' })).toEqual({
			config: { transcript: 'fusion', people: ['Ann Lee', 'Bo'], first: 'ann lee' },
			identity: true,
		})
		expect(runOptions({ identity: false })).toEqual({ config: { transcript: 'fusion' }, identity: false })
	})

	it.each([
		[{ method: 'best' }, 'method must be one of fusion, mixAssign'],
		[{ speakers: '0' }, 'speakers must be a whole number from 1 to 4'],
		[{ maxSpeakers: 'two' }, 'maxSpeakers must be a whole number from 1 to 4'],
		[{ force: 'stereo' }, 'force must be one of split, mixed'],
		[{ people: ',' }, 'people needs at least one name'],
		[{ people: 'Ann', first: 'Bo' }, 'first must be one of the people names'],
		[{ first: 'Bo', identity: false }, 'people and first need identity on'],
	])('refuses %j, naming the field as the caller calls it', (fields, message) => {
		expect(() => runOptions(fields)).toThrow(message)
		expect(() => runOptions(fields, (key) => `<${key}>`)).toThrow(/^<\w+>/)
	})
})
