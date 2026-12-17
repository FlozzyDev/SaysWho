import { describe, expect, it } from 'vitest'
import { nameConfirms, namesMatch, nameVariants, selfIntros } from './names.js'

const t = (speaker, text, start = 0) => ({ speaker, text, start })

describe('namesMatch', () => {
	it('ignores case and punctuation', () => expect(namesMatch('Mary-Ann', 'maryann')).toBe(true))
	it('matches nicknames both ways', () => {
		expect(namesMatch('Robert', 'Bob')).toBe(true)
		expect(namesMatch('Bobby', 'Robert')).toBe(true)
		expect(namesMatch('Liz', 'Beth')).toBe(true)
	})
	it('does not match unrelated names', () => expect(namesMatch('Dana', 'Marcus')).toBe(false))
	it('matches a prefix when the shorter has 5 letters', () => {
		expect(namesMatch('Jordan', 'Jordana')).toBe(true)
	})
	it('does not match a short prefix', () => {
		expect(namesMatch('Jo', 'Jordan')).toBe(false)
		expect(namesMatch('Will', 'Willard')).toBe(false)
	})
	it('allows one typo when both have 5 letters', () => {
		expect(namesMatch('Jordan', 'Jorden')).toBe(true)
		expect(namesMatch('Jordan', 'Jordin')).toBe(true)
		expect(namesMatch('Jordan', 'Jorgen')).toBe(false)
	})
	it('does not allow a typo in short names', () => expect(namesMatch('Dana', 'Dane')).toBe(false))
	it('is false for empty input', () => {
		expect(namesMatch('', 'Dana')).toBe(false)
		expect(namesMatch(null, undefined)).toBe(false)
	})
})

describe('nameVariants', () => {
	it('lists the name and its group', () => {
		expect(nameVariants('Michael').sort()).toEqual(['michael', 'mike'])
	})
	it('works from a nickname', () => expect(nameVariants('Bob')).toContain('robert'))
	it('returns only the name when it has no group', () => expect(nameVariants('Dana')).toEqual(['dana']))
	it('returns nothing for an empty name', () => expect(nameVariants('')).toEqual([]))
})

describe('selfIntros', () => {
	const frames = [
		['Hi, this is Dana from the front desk', 'Dana'],
		["It's Marcus", 'Marcus'],
		['It is Priya here', 'Priya'],
		['My name is Helen Brooks', 'Helen'],
		["I'm Theo, nice to meet you", 'Theo'],
		['I am Nora', 'Nora'],
		['Nora speaking', 'Nora'],
	]
	for (const [text, name] of frames) {
		it(`finds ${name} in "${text}"`, () => {
			expect(selfIntros([t('speaker_2', text, 4.5)])).toEqual([
				{ speaker: 'speaker_2', name, start: 4.5, evidence: text },
			])
		})
	}
	it('skips possessives', () => expect(selfIntros([t('speaker_1', "this is Dana's phone")])).toEqual([]))
	it('skips capitalised words that are not names', () => {
		expect(selfIntros([t('speaker_1', "It's Monday and I'm Sorry")])).toEqual([])
		expect(selfIntros([t('speaker_1', 'Hi, this is Okay')])).toEqual([])
	})
	it('ignores lower-case words after a frame', () => {
		expect(selfIntros([t('speaker_1', "i'm calling about the order")])).toEqual([])
	})
	it('returns nothing when a turn introduces two different names', () => {
		expect(selfIntros([t('speaker_1', "This is Dana, and I'm Marcus")])).toEqual([])
	})
	it('keeps a turn that repeats one name or a nickname of it', () => {
		const out = selfIntros([t('speaker_1', "I'm Michael, call me Mike, my name is Mike")])
		expect(out.map((x) => x.name)).toEqual(['Michael'])
	})
	it('scans only the first 10 turns by default', () => {
		const turns = Array.from({ length: 10 }, () => t('speaker_1', 'ok'))
		turns.push(t('speaker_2', "I'm Dana"))
		expect(selfIntros(turns)).toEqual([])
		expect(selfIntros(turns, { scan: 11 })).toHaveLength(1)
	})
	it('reports each speaker who introduces themselves', () => {
		const out = selfIntros([
			t('speaker_1', "Hello, I'm Dana", 0),
			t('speaker_2', 'Hi, this is Marcus', 3),
			t('speaker_3', 'And I am Priya', 6),
		])
		expect(out.map((x) => [x.speaker, x.name])).toEqual([
			['speaker_1', 'Dana'],
			['speaker_2', 'Marcus'],
			['speaker_3', 'Priya'],
		])
	})
	describe('with names', () => {
		it('keeps only candidates that match, in the given spelling', () => {
			const names = ['Marcus', 'Robert']
			expect(selfIntros([t('speaker_1', "I'm Dana")], { names })).toEqual([])
			expect(selfIntros([t('speaker_1', "I'm Bob")], { names }).map((x) => x.name)).toEqual(['Robert'])
		})
		it('matches lower-cased text', () => {
			const turns = [t('speaker_1', 'hi this is dana speaking')]
			expect(selfIntros(turns)).toEqual([])
			expect(selfIntros(turns, { names: ['Dana'] }).map((x) => x.name)).toEqual(['Dana'])
		})
		it('is not thrown by an unrelated frame in the same turn', () => {
			const out = selfIntros([t('speaker_1', 'this is dana and i am going to be quick')], {
				names: ['Dana'],
			})
			expect(out.map((x) => x.name)).toEqual(['Dana'])
		})
		it('returns nothing when two listed names are introduced in one turn', () => {
			const turns = [t('speaker_1', "this is Dana, I'm Marcus")]
			expect(selfIntros(turns, { names: ['Dana', 'Marcus'] })).toEqual([])
		})
	})
})

describe('selfIntros edge cases', () => {
	it('counts a name outside the list as a conflict', () => {
		const turns = [t('speaker_1', "This is Dana, I'm Marcus")]
		expect(selfIntros(turns, { names: ['Dana'] })).toEqual([])
	})
	it('matches the first word of a full name and returns the full spelling', () => {
		const out = selfIntros([t('speaker_1', "I'm Dana")], { names: ['Dana Lee'] })
		expect(out.map((x) => x.name)).toEqual(['Dana Lee'])
		const nick = selfIntros([t('speaker_1', "I'm Mike")], { names: ['Michael Smith'] })
		expect(nick.map((x) => x.name)).toEqual(['Michael Smith'])
	})
	for (const text of [
		"It's Just that",
		"I'm Glad you came",
		"I'm Not sure",
		'This is Exactly it',
		"It's Going well",
		"I'm Fine",
		'It is Here',
	]) {
		it(`finds no name in "${text}"`, () => expect(selfIntros([t('speaker_1', text)])).toEqual([]))
	}
	for (const [text, name] of [
		['This is Dana.', 'Dana'],
		["I'm Dana from the office", 'Dana'],
		["It's Dana Brooks", 'Dana'],
		['My name is Dana and I work here', 'Dana'],
	]) {
		it(`still finds ${name} in "${text}"`, () => {
			expect(selfIntros([t('speaker_1', text)]).map((x) => x.name)).toEqual([name])
		})
	}
})

describe('nameVariants with a full name', () => {
	it('uses the first word', () => expect(nameVariants('Michael Smith').sort()).toEqual(['michael', 'mike']))
})

describe('nameConfirms', () => {
	it('tries every frame in the turn', () => {
		const out = nameConfirms([t('speaker_1', 'Are you there? Is this Dana?'), t('speaker_2', 'Yes')])
		expect(out.map((x) => x.name)).toEqual(['Dana'])
	})
	it('matches a full name by first or last word', () => {
		const turns = (q) => [t('speaker_1', q), t('speaker_2', 'Yes')]
		const names = ['Dana Brooks']
		expect(nameConfirms(turns('Is this Dana?'), { names }).map((x) => x.name)).toEqual(['Dana Brooks'])
		expect(nameConfirms(turns('Is this Mr Brooks?'), { names })).toEqual([])
		expect(nameConfirms(turns('Is this Brooks?'), { names }).map((x) => x.name)).toEqual(['Dana Brooks'])
		expect(nameConfirms(turns('Is this Lo?'), { names: ['Dana Lo'] })).toEqual([])
	})
	const asks = [
		['Is this Dana?', 'Dana'],
		['Is that Dana', 'Dana'],
		['Are you Dana?', 'Dana'],
		['Am I speaking to Dana?', 'Dana'],
		['Am I speaking with Dana', 'Dana'],
		['Am I talking to Dana?', 'Dana'],
		['Am I talking with Dana?', 'Dana'],
	]
	for (const [text, name] of asks) {
		it(`confirms "${text}" answered yes`, () => {
			const out = nameConfirms([t('speaker_1', text, 1), t('speaker_2', 'Yes, that is me', 3)])
			expect(out).toEqual([{ speaker: 'speaker_2', name, start: 1, evidence: text }])
		})
	}
	for (const reply of ['Yeah', 'Yep.', 'Speaking', 'This is he', 'This is she', 'It is']) {
		it(`accepts the reply "${reply}"`, () => {
			const out = nameConfirms([t('speaker_1', 'Is this Dana?'), t('speaker_2', reply)])
			expect(out).toHaveLength(1)
		})
	}
	it('gives nothing for a no', () => {
		expect(nameConfirms([t('speaker_1', 'Is this Dana?'), t('speaker_2', 'No, wrong number')])).toEqual([])
	})
	it('gives nothing when a reply merely contains yes', () => {
		expect(nameConfirms([t('speaker_1', 'Is this Dana?'), t('speaker_2', 'Not yes, no')])).toEqual([])
	})
	it('gives nothing without a reply', () => {
		expect(nameConfirms([t('speaker_1', 'Is this Dana?')])).toEqual([])
	})
	it('gives nothing when the same speaker replies', () => {
		expect(nameConfirms([t('speaker_1', 'Is this Dana?'), t('speaker_1', 'Yes')])).toEqual([])
	})
	it('credits whoever speaks next, among four speakers', () => {
		const out = nameConfirms([
			t('speaker_2', 'Is that Marcus?', 5),
			t('speaker_4', 'Yeah, speaking', 7),
			t('speaker_1', 'Are you Priya?', 9),
			t('speaker_3', 'Yes', 11),
		])
		expect(out.map((x) => [x.speaker, x.name])).toEqual([
			['speaker_4', 'Marcus'],
			['speaker_3', 'Priya'],
		])
	})
	it('does not take the answer from a later turn', () => {
		const out = nameConfirms([t('speaker_1', 'Is this Dana?'), t('speaker_3', 'Hold on'), t('speaker_2', 'Yes')])
		expect(out).toEqual([])
	})
	it('skips possessives and non-names', () => {
		const turns = (q) => [t('speaker_1', q), t('speaker_2', 'Yes')]
		expect(nameConfirms(turns("Is this Dana's desk?"))).toEqual([])
		expect(nameConfirms(turns('Is this Monday?'))).toEqual([])
		expect(nameConfirms(turns('Is this a good time?'))).toEqual([])
	})
	it('with names, matches by nickname and returns the given spelling', () => {
		const turns = [t('speaker_1', 'are you mike?'), t('speaker_2', 'yep')]
		expect(nameConfirms(turns)).toEqual([])
		expect(nameConfirms(turns, { names: ['Dana', 'Michael'] }).map((x) => x.name)).toEqual(['Michael'])
		expect(nameConfirms(turns, { names: ['Dana'] })).toEqual([])
	})
})
