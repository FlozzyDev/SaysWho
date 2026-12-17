import { describe, expect, it } from 'vitest'
import { enrollFactor, identify, marginTier } from './identity.js'

const ALICE = { entityId: 1, name: 'Alice' }
const BOB = { entityId: 2, name: 'Bob' }
const CAROL = { entityId: 3, name: 'Carol' }
const DEREK = { entityId: 4, name: 'Derek' }

const known = (speaker, entityId, margin) => ({ speaker, status: 'known', entityId, sim: 0.8, margin, runnerUp: null })
const fresh = (speaker) => ({ speaker, status: 'new', entityId: null, sim: null, margin: null, runnerUp: null })
const voice = (speaker, person, samples, sim = 0.8) => ({ speaker, hits: [{ ...person, sim, samples }] })
const intro = (speaker, name) => ({ speaker, name, start: 1, evidence: `hi, this is ${name}` })
const confirm = (speaker, name) => ({ speaker, name, start: 2, evidence: `is this ${name}?` })
const pick = (out) => out.map(({ speaker, status, entityId }) => [speaker, status, entityId])
const S2 = ['speaker_1', 'speaker_2']

describe('voice weight', () => {
	it('grows with margin and samples', () => {
		expect([0.6, 0.4, 0.25, 0.1, 0.05, null].map(marginTier)).toEqual([80, 60, 40, 20, 5, 5])
		expect([10, 5, 3, 1, 0].map(enrollFactor)).toEqual([1, 0.85, 0.65, 0.4, 0])
	})

	it('is the floor of tier times factor', () => {
		const [out] = identify({
			speakers: ['speaker_1'],
			matches: [known('speaker_1', 1, 0.45)],
			voices: [voice('speaker_1', ALICE, 4)],
		})
		expect(out).toMatchObject({ status: 'known', entityId: 1, name: 'Alice', score: 39, rule: 'voice' })
	})
})

describe('old scorer cases', () => {
	it('a strong voice match is only a heavy vote and can be outvoted', () => {
		const out = identify({
			speakers: S2,
			matches: [known('speaker_1', 1, 0.7), fresh('speaker_2')],
			voices: [voice('speaker_1', ALICE, 12), voice('speaker_2', BOB, 1, 0.1)],
			intros: [intro('speaker_1', 'Bob')],
			hints: { people: [ALICE, BOB], first: null },
		})
		expect(out[0]).toMatchObject({ status: 'known', entityId: 2, score: 85, rule: 'self_intro' })
		expect(out[1]).toMatchObject({ status: 'known', entityId: 1, rule: 'last one left' })
	})

	it('a name outvotes a moderate voice match pointing elsewhere', () => {
		const [out] = identify({
			speakers: ['speaker_1'],
			matches: [known('speaker_1', 1, 0.3)],
			voices: [voice('speaker_1', ALICE, 6)],
			confirms: [confirm('speaker_1', 'Bob')],
			hints: { people: [ALICE, BOB], first: null },
		})
		expect(out).toMatchObject({ entityId: 2, score: 75, rule: 'name_confirm' })
	})

	it('the third speaker can win', () => {
		const out = identify({
			speakers: ['speaker_1', 'speaker_2', 'speaker_3'],
			matches: [fresh('speaker_1'), fresh('speaker_2'), known('speaker_3', 3, 0.5)],
			voices: [voice('speaker_3', CAROL, 10)],
		})
		expect(pick(out)).toEqual([
			['speaker_1', 'new', null],
			['speaker_2', 'new', null],
			['speaker_3', 'known', 3],
		])
	})

	it('on a tie for one entity the earlier speaker keeps it', () => {
		const out = identify({
			speakers: S2,
			matches: [fresh('speaker_1'), fresh('speaker_2')],
			intros: [intro('speaker_1', 'Alice'), intro('speaker_2', 'Alice')],
			hints: { people: [ALICE, BOB, CAROL], first: null },
		})
		expect(pick(out)).toEqual([
			['speaker_1', 'known', 1],
			['speaker_2', 'new', null],
		])
	})

	it('every vote counts: a name and a voice beat a stronger lone name', () => {
		const out = identify({
			speakers: S2,
			matches: [known('speaker_1', 2, 0.15), fresh('speaker_2')],
			voices: [voice('speaker_1', BOB, 10)],
			intros: [intro('speaker_1', 'Alice')],
			confirms: [confirm('speaker_1', 'Bob')],
			hints: { people: [ALICE, BOB, CAROL], first: null },
		})
		expect(out[0]).toMatchObject({ entityId: 2, score: 95, rule: 'name_confirm' })
	})

	it('a lone weak vote still decides', () => {
		const [out] = identify({
			speakers: ['speaker_1'],
			matches: [known('speaker_1', 1, 0.05)],
			voices: [voice('speaker_1', ALICE, 1)],
		})
		expect(out).toMatchObject({ status: 'known', entityId: 1, score: 2 })
	})

	it('no evidence leaves a speaker new, never a default', () => {
		const out = identify({ speakers: S2, matches: [fresh('speaker_1'), fresh('speaker_2')] })
		expect(out.map((o) => [o.status, o.entityId, o.score, o.rule])).toEqual([
			['new', null, null, null],
			['new', null, null, null],
		])
	})
})

describe('identify', () => {
	it('voice alone', () => {
		const [out] = identify({
			speakers: ['speaker_1'],
			matches: [known('speaker_1', 1, 0.6)],
			voices: [voice('speaker_1', ALICE, 10)],
		})
		expect(out).toMatchObject({ status: 'known', entityId: 1, name: 'Alice', score: 80, rule: 'voice' })
	})

	it('an unsure match reports its candidate without taking it', () => {
		const out = identify({
			speakers: S2,
			matches: [
				{ speaker: 'speaker_1', status: 'unsure', entityId: 1, sim: 0.4, margin: 0.01, runnerUp: 2 },
				known('speaker_2', 1, 0.3),
			],
			voices: [voice('speaker_1', ALICE, 5, 0.4), voice('speaker_2', ALICE, 5)],
		})
		expect(out[0]).toMatchObject({ status: 'unsure', entityId: 1, name: 'Alice', score: null })
		expect(out[0].trail[0]).toMatchObject({ signal: 'voice', fired: false, weight: 0 })
		expect(out[1]).toMatchObject({ status: 'known', entityId: 1 })
	})

	it('a hinted first speaker', () => {
		const out = identify({
			speakers: S2,
			matches: [known('speaker_1', 2, 0.6), fresh('speaker_2')],
			voices: [voice('speaker_1', BOB, 10)],
			hints: { people: [ALICE, BOB, CAROL], first: 1 },
		})
		expect(out[0]).toMatchObject({ entityId: 1, score: 100, rule: 'first_speaker' })
		expect(out[1]).toMatchObject({ status: 'new', entityId: null })
	})

	it('the last hinted person goes to the last speaker left', () => {
		const out = identify({
			speakers: S2,
			matches: [fresh('speaker_1'), fresh('speaker_2')],
			hints: { people: [ALICE, BOB], first: 2 },
		})
		expect(out.map((o) => [o.entityId, o.name, o.rule])).toEqual([
			[2, 'Bob', 'first_speaker'],
			[1, 'Alice', 'last one left'],
		])
	})

	it('no last one left when two speakers are open', () => {
		const out = identify({
			speakers: ['speaker_1', 'speaker_2', 'speaker_3'],
			matches: [fresh('speaker_1'), fresh('speaker_2'), fresh('speaker_3')],
			hints: { people: [ALICE, BOB], first: 1 },
		})
		expect(pick(out)).toEqual([
			['speaker_1', 'known', 1],
			['speaker_2', 'new', null],
			['speaker_3', 'new', null],
		])
	})

	it('a name heard with no hints is a suggestion and casts no vote', () => {
		const [out] = identify({
			speakers: ['speaker_1'],
			matches: [fresh('speaker_1')],
			intros: [intro('speaker_1', 'Dana')],
		})
		expect(out.status).toBe('new')
		expect(out.suggestion).toEqual({ name: 'Dana', source: 'self_intro', evidence: 'hi, this is Dana' })
		expect(out.trail.find((t) => t.signal === 'self_intro')).toMatchObject({ fired: false, entityId: null })
	})

	it('a name that matches no hinted person is a suggestion; one that matches votes and suggests nothing', () => {
		const out = identify({
			speakers: S2,
			matches: [fresh('speaker_1'), fresh('speaker_2')],
			intros: [intro('speaker_1', 'Alice')],
			confirms: [confirm('speaker_2', 'Dana')],
			hints: { people: [ALICE, BOB, CAROL], first: null },
		})
		expect(out[0]).toMatchObject({ entityId: 1, suggestion: null })
		expect(out[1]).toMatchObject({
			status: 'new',
			suggestion: { name: 'Dana', source: 'name_confirm', evidence: 'is this Dana?' },
		})
	})

	it('two speakers claiming one entity: the higher total keeps it, the other falls to its next', () => {
		const out = identify({
			speakers: S2,
			matches: [known('speaker_1', 1, 0.3), fresh('speaker_2')],
			voices: [voice('speaker_1', ALICE, 10)],
			intros: [intro('speaker_1', 'Bob'), intro('speaker_2', 'Bob')],
			confirms: [confirm('speaker_2', 'Bob')],
			hints: { people: [ALICE, BOB, CAROL], first: null },
		})
		expect(out.map((o) => [o.entityId, o.score, o.rule])).toEqual([
			[1, 40, 'voice'],
			[2, 160, 'self_intro'],
		])
	})

	it('four speakers', () => {
		const people = [ALICE, BOB, CAROL, DEREK]
		const speakers = ['speaker_1', 'speaker_2', 'speaker_3', 'speaker_4']
		const out = identify({
			speakers,
			matches: [fresh('speaker_1'), known('speaker_2', 2, 0.5), fresh('speaker_3'), fresh('speaker_4')],
			voices: [voice('speaker_2', BOB, 10)],
			intros: [intro('speaker_3', 'Carol')],
			hints: { people, first: 1 },
		})
		expect(out.map((o) => [o.speaker, o.entityId, o.name, o.rule])).toEqual([
			['speaker_1', 1, 'Alice', 'first_speaker'],
			['speaker_2', 2, 'Bob', 'voice'],
			['speaker_3', 3, 'Carol', 'self_intro'],
			['speaker_4', 4, 'Derek', 'last one left'],
		])
	})

	it('the trail lists every signal with weight, firing and evidence', () => {
		const [out] = identify({
			speakers: ['speaker_1'],
			matches: [known('speaker_1', 1, 0.4)],
			voices: [voice('speaker_1', ALICE, 10)],
			intros: [intro('speaker_1', 'Alice')],
			hints: { people: [ALICE, BOB], first: null },
		})
		expect(out.trail).toEqual([
			{ signal: 'voice', weight: 60, fired: true, entityId: 1, evidence: 'known: sim 0.8, margin 0.4, samples 10' },
			{ signal: 'self_intro', weight: 85, fired: true, entityId: 1, evidence: 'hi, this is Alice' },
			{ signal: 'name_confirm', weight: 75, fired: false, entityId: null, evidence: null },
			{ signal: 'first_speaker', weight: 100, fired: false, entityId: null, evidence: null },
		])
		expect(out).toMatchObject({ score: 145, rule: 'self_intro' })
	})
})
