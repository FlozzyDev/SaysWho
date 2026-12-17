import { access, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { defaultDataDir, ingest } from '../../src/data.js'
import { createEngine } from '../../src/engine.js'
import { draftFrom } from '../../src/golden.js'
import { retext } from '../../src/goldenEdit.js'
import { run } from '../../src/run.js'
import { scoreRun } from '../../src/score.js'

const dataDir = defaultDataDir()
const engine = createEngine()
const LIVE = 'inbox/_score'

const exists = (path) =>
	access(join(dataDir, path)).then(
		() => true,
		() => false,
	)

let created = []
beforeAll(async () => {
	created = []
	for (const path of ['inbox', LIVE]) if (!(await exists(path))) created.push(path)
})
afterAll(async () => {
	for (const path of created) await rm(join(dataDir, path), { recursive: true, force: true })
})

const counts = (diff) =>
	Object.fromEntries(['same', 'wrong', 'missed', 'extra'].map((t) => [t, diff.filter((c) => c.type === t).length]))
const shift = (doc, by) => ({ ...doc, words: doc.words.map((x) => ({ ...x, start: x.start + by, end: x.end + by })) })

describe('scoring a live run against a golden record', () => {
	it('scores 0 against itself, exactly 2 over the word count after two words change, and the same 3 s off', async () => {
		const inbox = await ingest(join(dataDir, 'fixtures', 'two', 'mixed.wav'), dataDir, LIVE)
		const out = await run(inbox, { transcript: 'fusion' }, { engine })
		const golden = draftFrom(out, [])

		const self = await scoreRun(out, golden, { engine, people: [] })
		expect(self.words.wer).toBe(0)
		expect(self.speakers.cpwer).toBe(0)
		expect(self.count.right).toBe(true)
		expect(counts(self.diff)).toMatchObject({ wrong: 0, missed: 0, extra: 0 })

		const [a, b] = [2, golden.words.length - 3]
		const edited = retext(retext(golden, a, a + 1, 'xylophone'), b, b + 1, 'quokka')
		const s = await scoreRun(out, edited, { engine, people: [] })
		const total = golden.words.length
		expect(s.words.words).toBe(total)
		expect(s.words.substitutions).toBe(2)
		expect(s.words.wer).toBe(2 / total)
		const { same, wrong, missed, extra } = counts(s.diff)
		expect([same, wrong, missed, extra]).toEqual([
			s.words.hits,
			s.words.substitutions,
			s.words.deletions,
			s.words.insertions,
		])

		const shifted = await scoreRun(out, shift(edited, 3), { engine, people: [] })
		expect(shifted.mapping.pairs.map((p) => [p.run, p.golden])).toEqual(s.mapping.pairs.map((p) => [p.run, p.golden]))
		expect(shifted.mapping.pairs).toHaveLength(2)
		expect(shifted.words).toEqual(s.words)
		expect(shifted.speakers.cpwer).toBe(s.speakers.cpwer)
		expect(shifted.diff.filter((c) => c.speakerWrong)).toEqual([])
		process.stdout.write(
			`\nwords ${total}, ${JSON.stringify(s.words)}, cpWER ${s.speakers.cpwer}, diff ${JSON.stringify(counts(s.diff))}, mapping ${JSON.stringify(s.mapping.pairs)}\n`,
		)
	})
})
