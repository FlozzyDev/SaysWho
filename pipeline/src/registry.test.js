import { describe, expect, it } from 'vitest'
import { fusion } from './components/fusion.js'
import { identifySpeakers } from './components/identify.js'
import { mixAssign } from './components/mixAssign.js'
import { findSpeakers } from './components/speakers.js'
import { get } from './registry.js'

describe('registry', () => {
	it('finds components by stage and name', () => {
		expect(get('speakers', 'auto')).toBe(findSpeakers)
		expect(get('transcript', 'fusion')).toBe(fusion)
		expect(get('transcript', 'mixAssign')).toBe(mixAssign)
		expect(get('identity', 'bank')).toBe(identifySpeakers)
	})

	it('names the known components when a name is unknown', () => {
		expect(() => get('transcript', 'whisper')).toThrow('unknown transcript "whisper"; known: fusion, mixAssign')
		expect(() => get('transcript', 'toString')).toThrow(/known: fusion, mixAssign/)
	})

	it('names the known stages when a stage is unknown', () => {
		expect(() => get('review', 'auto')).toThrow('unknown stage "review"; known: speakers, transcript, identity')
	})
})
