import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enrollMain, format, formatEntities, formatRecordings, main, parse, parseEnroll, scoreMain } from './cli.js'
import { ingest, openStoreIn } from './data.js'
import { openGoldens } from './golden.js'

describe('parse', () => {
	it('defaults to fusion with no speaker limits', () => {
		expect(parse(['talk.m4a'])).toEqual({ file: 'talk.m4a', config: { transcript: 'fusion' }, json: false })
	})

	it('maps every flag onto the config', () => {
		const args = ['talk.m4a', '--method', 'mixAssign', '--speakers', '2', '--max-speakers', '3', '--force', 'split']
		expect(parse([...args, '--json'])).toEqual({
			file: 'talk.m4a',
			config: { transcript: 'mixAssign', maxSpeakers: 3, exact: 2, force: 'split' },
			json: true,
		})
	})

	it('reads --list without a file', () => {
		expect(parse(['--list'])).toEqual({ list: true })
		expect(() => parse(['--list', 'a.wav'])).toThrow('usage: process <file>')
	})

	it.each([
		[['a.wav', '--method', 'best'], '--method must be one of fusion, mixAssign'],
		[['a.wav', '--speakers', '5'], '--speakers must be a whole number from 1 to 4'],
		[['a.wav', '--max-speakers', '1.5'], '--max-speakers must be a whole number from 1 to 4'],
		[['a.wav', '--force', 'stereo'], '--force must be one of split, mixed'],
		[[], 'usage: process <file>'],
		[['a.wav', 'b.wav'], 'usage: process <file>'],
		[['a.wav', '--loud'], "Unknown option '--loud'"],
	])('refuses %j', (argv, message) => {
		expect(() => parse(argv)).toThrow(message)
	})
})

const word = (w, start, speaker) => ({ w, start, end: start + 0.3, speaker })

const runObject = (kind, speakers, turns, report = {}) => ({
	kind,
	speakers: speakers.map((id) => ({ id })),
	report: {
		container: 'wav',
		codec: 'pcm_s16le',
		channels: 1,
		sample_rate: 16000,
		duration: 75.2,
		reason: 'The file has one channel.',
		...report,
	},
	turns,
})

describe('format', () => {
	it('prints the file report, then one line per turn with its start time', () => {
		const turns = [
			{ speaker: 'speaker_1', start: 4.7, text: 'the kettle boiled', words: [word('the', 4.7, 'speaker_1')] },
			{ speaker: 'speaker_2', start: 65.1, text: 'pour it then', words: [] },
			{ speaker: 'unassigned', start: 70, text: 'hmm', words: [] },
		]
		expect(format(runObject('B', ['speaker_1', 'speaker_2'], turns))).toEqual([
			'wav (pcm_s16le), 1 channel, 16000 Hz, 1:15, kind B: The file has one channel. 2 speakers found.',
			'Speaker 1  0:04  the kettle boiled',
			'Speaker 2  1:05  pour it then',
			'Unassigned  1:10  hmm',
		])
	})

	it('says one speaker for kind A', () => {
		expect(format(runObject('A', ['speaker_1'], []))[0]).toBe(
			'wav (pcm_s16le), 1 channel, 16000 Hz, 1:15, kind A: The file has one channel. 1 speaker found.',
		)
	})

	it('gives the channel reason alone for kind C', () => {
		const report = { container: 'mp3', codec: 'mp3', channels: 2, sample_rate: 44100, reason: 'Speech alternates.' }
		expect(format(runObject('C', ['speaker_1', 'speaker_2'], [], report))[0]).toBe(
			'mp3 (mp3), 2 channels, 44100 Hz, 1:15, kind C: Speech alternates.',
		)
	})
})

describe('parse identity flags', () => {
	it('splits --people on commas and keeps --first', () => {
		expect(parse(['a.wav', '--people', ' Ann Lee, Bo Chen ,', '--first', 'ann lee']).config).toEqual({
			transcript: 'fusion',
			people: ['Ann Lee', 'Bo Chen'],
			first: 'ann lee',
		})
		expect(parse(['a.wav', '--first', 'Ann']).config).toEqual({ transcript: 'fusion', first: 'Ann' })
	})

	it('turns identity off with --no-identity', () => {
		expect(parse(['a.wav', '--no-identity'])).toEqual({
			file: 'a.wav',
			config: { transcript: 'fusion' },
			json: false,
			identity: false,
		})
	})

	it.each([
		[['a.wav', '--people', ' , '], '--people needs at least one name'],
		[['a.wav', '--people', 'Ann', '--first', 'Bo'], '--first must be one of the --people names'],
		[['a.wav', '--no-identity', '--first', 'Bo'], '--people and --first need identity on'],
	])('refuses %j', (argv, message) => {
		expect(() => parse(argv)).toThrow(message)
	})
})

describe('format with identity', () => {
	it('labels turns by person, then prints a block per speaker with any suggested name', () => {
		const turns = [
			{ speaker: 'speaker_1', label: 'Ann', start: 1, text: 'hello there', words: [] },
			{ speaker: 'speaker_2', label: 'Unknown 4', start: 3, text: 'this is Gus', words: [] },
		]
		const r = {
			...runObject('B', ['speaker_1', 'speaker_2'], turns),
			people: [
				{ speaker: 'speaker_1', label: 'Ann', status: 'known', sim: 0.913, rule: 'voice', saved: true, seconds: 31.24 },
				{ speaker: 'speaker_2', label: 'Unknown 4', status: 'new', sim: null, rule: null, saved: false, seconds: 5 },
			],
			suggestions: [{ speaker: 'speaker_2', name: 'Gus', source: 'self_intro', evidence: 'this is Gus' }],
		}
		expect(format(r).slice(1)).toEqual([
			'Ann  0:01  hello there',
			'Unknown 4  0:03  this is Gus',
			'',
			'Ann (Speaker 1), known, sim 0.91, by voice, voice saved (31.2 s)',
			'Unknown 4 (Speaker 2), new, sim -, no match, not saved (5.0 s)',
			"  says: 'this is Gus' (suggests Gus)",
		])
	})
})

describe('formatRecordings', () => {
	it('prints one line per recording with its run count', () => {
		const base = { sha256: 'abcdef0123456789', name: 'memo.wav', duration: 75.2, kind: 'B' }
		expect(
			formatRecordings([
				{ ...base, run_count: 2 },
				{ ...base, name: 'b.wav', run_count: 1 },
			]),
		).toEqual(['abcdef012345  memo.wav  1:15  kind B  2 runs', 'abcdef012345  b.wav  1:15  kind B  1 run'])
	})
})

describe('ingest', () => {
	let root
	beforeEach(async () => {
		root = await mkdtemp(join(tmpdir(), 'ingest-'))
	})
	afterEach(() => rm(root, { recursive: true, force: true }))

	it('copies the file into the inbox and returns its path under the data root', async () => {
		const source = join(root, 'memo.wav')
		await writeFile(source, 'RIFF-bytes')
		expect(await ingest(source, join(root, 'data'))).toBe('inbox/memo.wav')
		expect(await readFile(join(root, 'data', 'inbox', 'memo.wav'), 'utf8')).toBe('RIFF-bytes')
		expect(await ingest(join(root, 'data', 'inbox', 'memo.wav'), join(root, 'data'))).toBe('inbox/memo.wav')
	})

	it('copies into another folder under the data root when asked', async () => {
		const source = join(root, 'memo.wav')
		await writeFile(source, 'RIFF-bytes')
		expect(await ingest(source, join(root, 'data'), 'inbox/_live')).toBe('inbox/_live/memo.wav')
		expect(await readFile(join(root, 'data', 'inbox', '_live', 'memo.wav'), 'utf8')).toBe('RIFF-bytes')
	})

	it('puts a file under a folder named for its content when asked', async () => {
		const first = join(root, 'a', 'memo.wav')
		const second = join(root, 'b', 'memo.wav')
		await mkdir(join(root, 'a'))
		await mkdir(join(root, 'b'))
		await writeFile(first, 'RIFF-one')
		await writeFile(second, 'RIFF-two')
		const data = join(root, 'data')
		const a = await ingest(first, data, 'uploads', { byHash: true })
		const b = await ingest(second, data, 'uploads', { byHash: true })
		expect(a).toMatch(/^uploads\/[0-9a-f]{12}\/memo\.wav$/)
		expect(b).toMatch(/^uploads\/[0-9a-f]{12}\/memo\.wav$/)
		expect(a).not.toBe(b)
		expect(await readFile(join(data, b), 'utf8')).toBe('RIFF-two')
		expect(await ingest(first, data, 'uploads', { byHash: true })).toBe(a)
		expect(await readdir(join(data, 'uploads'))).toHaveLength(2)
	})

	it('lets two ingests of the same file at the same moment both succeed with one whole copy', async () => {
		const source = join(root, 'memo.wav')
		await writeFile(source, Buffer.alloc(4 * 1024 * 1024, 7))
		const data = join(root, 'data')
		const both = await Promise.all([1, 2, 3].map(() => ingest(source, data, 'uploads', { byHash: true })))
		expect(new Set(both).size).toBe(1)
		const folder = join(data, both[0], '..')
		expect(await readdir(folder)).toEqual(['memo.wav'])
		expect((await readFile(join(data, both[0]))).equals(await readFile(source))).toBe(true)
	})

	it('reuses an inbox file with the same content', async () => {
		const source = join(root, 'memo.wav')
		await writeFile(source, 'RIFF-bytes')
		await ingest(source, join(root, 'data'))
		expect(await ingest(source, join(root, 'data'))).toBe('inbox/memo.wav')
	})

	it.each([
		['a different size', 'RIFF-other-bytes'],
		['the same size', 'RIFF-BYTES'],
	])('refuses an inbox file of the same name with different content of %s', async (_, held) => {
		const source = join(root, 'memo.wav')
		await writeFile(source, 'RIFF-bytes')
		await mkdir(join(root, 'data', 'inbox'), { recursive: true })
		await writeFile(join(root, 'data', 'inbox', 'memo.wav'), held)
		await expect(ingest(source, join(root, 'data'))).rejects.toThrow(
			'inbox already has memo.wav with different content',
		)
		expect(await readFile(join(root, 'data', 'inbox', 'memo.wav'), 'utf8')).toBe(held)
	})

	it('refuses a missing source before creating anything', async () => {
		const source = join(root, 'gone.wav')
		await expect(ingest(source, join(root, 'data'))).rejects.toThrow(`no such file: ${source}`)
		expect(await readdir(root)).toEqual([])
	})
})

describe('main', () => {
	it('prints one error line and returns 1 for a missing file', async () => {
		const root = await mkdtemp(join(tmpdir(), 'main-'))
		const errors = []
		const spy = vi.spyOn(console, 'error').mockImplementation((line) => errors.push(line))
		try {
			const code = await main(['gone.wav'], { cwd: root, env: { DATA_DIR: 'data' } })
			expect(code).toBe(1)
			expect(errors).toEqual([`error: no such file: ${join(root, 'gone.wav')}`])
			expect(await readdir(root)).toEqual([])
		} finally {
			spy.mockRestore()
			await rm(root, { recursive: true, force: true })
		}
	})
})

describe('parseEnroll', () => {
	it('takes a file and a name', () => {
		expect(parseEnroll(['a.wav', ' Ann Lee '])).toEqual({ file: 'a.wav', name: 'Ann Lee' })
	})

	it('reads --list without arguments', () => {
		expect(parseEnroll(['--list'])).toEqual({ list: true })
	})

	it.each([[[]], [['a.wav']], [['a.wav', 'Ann', 'extra']], [['a.wav', '  ']], [['--list', 'a.wav']]])(
		'refuses %j',
		(argv) => {
			expect(() => parseEnroll(argv)).toThrow('usage: enroll <file> <name>')
		},
	)
})

describe('formatEntities', () => {
	it('prints label, sample count and when added', () => {
		expect(
			formatEntities([
				{ id: 1, name: 'Ann', samples: 2, createdAt: '2026-12-14T10:00:00.000Z' },
				{ id: 7, name: null, samples: 1, createdAt: '2026-12-15T10:00:00.000Z' },
			]),
		).toEqual(['Ann  2 samples  2026-12-14T10:00:00.000Z', 'Unknown 7  1 sample  2026-12-15T10:00:00.000Z'])
	})
})

describe('enrollMain', () => {
	it('lists an empty bank', async () => {
		const root = await mkdtemp(join(tmpdir(), 'enroll-main-'))
		const lines = []
		const spy = vi.spyOn(console, 'log').mockImplementation((line) => lines.push(line))
		try {
			expect(await enrollMain(['--list'], { cwd: root, env: { DATA_DIR: 'data' } })).toBe(0)
			expect(lines).toEqual(['nobody enrolled yet'])
		} finally {
			spy.mockRestore()
			await rm(root, { recursive: true, force: true })
		}
	})

	it('prints one error line and returns 1 for a missing file', async () => {
		const root = await mkdtemp(join(tmpdir(), 'enroll-main-'))
		const errors = []
		const spy = vi.spyOn(console, 'error').mockImplementation((line) => errors.push(line))
		try {
			expect(await enrollMain(['gone.wav', 'Ann'], { cwd: root, env: { DATA_DIR: 'data' } })).toBe(1)
			expect(errors).toEqual([`error: no such file: ${join(root, 'gone.wav')}`])
		} finally {
			spy.mockRestore()
			await rm(root, { recursive: true, force: true })
		}
	})
})

describe('scoreMain', () => {
	const sha = `a1${'0'.repeat(62)}`
	const other = `a2${'0'.repeat(62)}`
	const words = [
		{ w: 'shall', start: 0, end: 0.4, speaker: 'speaker_1' },
		{ w: 'we', start: 0.5, end: 0.7, speaker: 'speaker_1' },
	]
	const engine = {
		wer: async (reference) => ({
			wer: 0.5,
			hits: 1,
			substitutions: 1,
			deletions: 0,
			insertions: 0,
			reference_length: reference.length,
			alignment: reference.map((_, i) => ({ type: 'same', ref: i, hyp: i })),
			skipped: { reference: [], hypothesis: [] },
		}),
		cpwer: async () => ({ cpwer: 0.25, assignment: {} }),
	}

	async function withData(fill, target, check) {
		const root = await mkdtemp(join(tmpdir(), 'score-main-'))
		const out = { log: [], error: [] }
		const spies = ['log', 'error'].map((k) => vi.spyOn(console, k).mockImplementation((line) => out[k].push(line)))
		try {
			const store = await openStoreIn(join(root, 'data'))
			fill(store)
			store.close()
			await check(await scoreMain([target], { cwd: root, env: { DATA_DIR: 'data' }, engine }), out)
		} finally {
			for (const spy of spies) spy.mockRestore()
			await rm(root, { recursive: true, force: true })
		}
	}

	const saveRun = (store, hash = sha, transcript = 'fusion') =>
		store.saveRun(
			{ sha256: hash, duration: 1, kind: 'A', report: {}, config: { transcript }, words, speakers: [] },
			'a.wav',
		)

	const withGolden =
		(edit = (doc) => doc) =>
		(store) => {
			const id = saveRun(store)
			saveRun(store, sha, 'mixAssign')
			saveRun(store, other)
			const goldens = openGoldens(store.db)
			goldens.save(sha, edit(goldens.draftFrom(store.run(id).result, [])))
		}

	it('refuses a recording with no golden record', async () => {
		await withData(saveRun, sha, (code, out) => {
			expect(code).toBe(1)
			expect(out.error).toEqual([`error: ${sha} has no golden record yet; make one on its recording page first`])
		})
	})

	it('prints one line per run, newest first, for a unique sha256 prefix', async () => {
		await withData(withGolden(), sha.slice(0, 12), (code, out) => {
			expect(code).toBe(0)
			expect(out.log).toHaveLength(2)
			const line = (id, method) =>
				new RegExp(
					`^run ${id} {2}${method} {2}\\S+ {2}WER 50\\.0% {2}cpWER 25\\.0% {2}speakers 1/1 right {2}identity not marked$`,
				)
			expect(out.log[0]).toMatch(line(2, 'mixAssign'))
			expect(out.log[1]).toMatch(line(1, 'fusion'))
		})
	})

	it('refuses an ambiguous or unknown prefix', async () => {
		await withData(withGolden(), 'a', (code, out) => {
			expect(code).toBe(1)
			expect(out.error).toEqual(['error: a matches 2 recordings; give more of the sha256'])
		})
		await withData(withGolden(), 'b7', (code, out) => {
			expect(code).toBe(1)
			expect(out.error).toEqual(['error: no recording starts with b7'])
		})
	})

	it('says when there are no words to score', async () => {
		const ignored = (doc) => ({ ...doc, words: doc.words.map((x) => ({ ...x, ignore: true })) })
		await withData(withGolden(ignored), sha, (code, out) => {
			expect(code).toBe(0)
			expect(out.log.every((l) => l.endsWith('  no words to score'))).toBe(true)
		})
	})
})
