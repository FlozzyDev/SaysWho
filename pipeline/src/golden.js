export const MAX_SPEAKERS = 8

const ORIGINS = new Set(['review', 'imported'])

const SCHEMA = `
create table if not exists golden_versions (
	id integer primary key,
	sha256 text not null,
	created_at text not null,
	from_run_id integer,
	origin text not null,
	complete integer not null,
	doc text not null
);
create index if not exists golden_by_recording on golden_versions (sha256);
create trigger if not exists golden_versions_no_update before update on golden_versions
begin select raise(abort, 'golden versions are append-only'); end;
create trigger if not exists golden_versions_no_delete before delete on golden_versions
begin select raise(abort, 'golden versions are append-only'); end;
`

const SPEAKER_ID = /^speaker_[1-8]$/

export const isSpeakerId = (s) => SPEAKER_ID.test(s)

const isPlain = (x) => x !== null && typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype

const speakerNumber = (speaker) => Number(speaker.slice('speaker_'.length))

export const sortSpeakers = (speakers) =>
	[...speakers].sort((a, b) => speakerNumber(a.speaker) - speakerNumber(b.speaker))

export function checkSpeaker(s) {
	if (!isPlain(s)) throw new Error('Each speaker must be an object.')
	if (!isSpeakerId(s.speaker)) throw new Error(`"${s.speaker}" is not a speaker id.`)
	if (!(s.entityId === null || Number.isInteger(s.entityId))) throw new Error(`${s.speaker} has a bad person id.`)
	if (!(s.name === null || typeof s.name === 'string')) throw new Error(`${s.speaker} has a bad name.`)
	return s
}

export function draftFrom(run, people) {
	const words = run.words.map(({ w, start, end, speaker }) => ({ w, start, end, speaker }))
	const known = new Map(
		people.map((p) => [p.speaker, { speaker: p.speaker, entityId: p.entityId ?? null, name: p.name ?? null }]),
	)
	for (const { speaker } of words) {
		if (speaker !== 'unassigned' && !known.has(speaker)) known.set(speaker, { speaker, entityId: null, name: null })
	}
	return { words, speakers: sortSpeakers(known.values()), note: '', complete: false }
}

export function validate(doc) {
	if (!Array.isArray(doc?.words) || !Array.isArray(doc.speakers)) throw new Error('A record needs words and speakers.')
	if (typeof doc.note !== 'string') throw new Error('The note must be text.')
	if (typeof doc.complete !== 'boolean') throw new Error('Complete must be true or false.')
	if (doc.speakers.length > MAX_SPEAKERS) throw new Error(`A record has at most ${MAX_SPEAKERS} speakers.`)
	const listed = new Set()
	for (const s of doc.speakers) {
		checkSpeaker(s)
		if (listed.has(s.speaker)) throw new Error(`${s.speaker} is listed twice.`)
		listed.add(s.speaker)
	}
	for (const [i, x] of doc.words.entries()) {
		const at = `Word ${i + 1}`
		if (!isPlain(x)) throw new Error(`${at} must be an object.`)
		if (typeof x.w !== 'string' || !x.w.trim()) throw new Error(`${at} is empty.`)
		if (/\s/.test(x.w)) throw new Error(`${at} ("${x.w}") has a space inside it.`)
		if (!Number.isFinite(x.start) || !Number.isFinite(x.end)) throw new Error(`${at} ("${x.w}") has no time.`)
		if (x.start < 0) throw new Error(`${at} ("${x.w}") starts before zero.`)
		if (x.end < x.start) throw new Error(`${at} ("${x.w}") ends before it starts.`)
		if (i && x.start < doc.words[i - 1].start) throw new Error(`${at} ("${x.w}") is out of time order.`)
		if ('ignore' in x && x.ignore !== true) throw new Error(`${at} ("${x.w}") has a bad ignore flag.`)
		if (x.speaker !== 'unassigned' && !listed.has(x.speaker)) {
			throw new Error(`${at} ("${x.w}") has speaker "${x.speaker}", which is not listed.`)
		}
	}
	return doc
}

const toVersion = (row) => ({
	id: row.id,
	sha256: row.sha256,
	createdAt: row.created_at,
	fromRunId: row.from_run_id,
	origin: row.origin,
	complete: row.complete === 1,
	doc: JSON.parse(row.doc),
})

export function openGoldens(db, { now = () => new Date().toISOString() } = {}) {
	db.exec(SCHEMA)
	const insert = db.prepare(
		'insert into golden_versions (sha256, created_at, from_run_id, origin, complete, doc) values (?, ?, ?, ?, ?, ?)',
	)
	const selectLatest = db.prepare('select * from golden_versions where sha256 = ? order by id desc limit 1')
	const selectHistory = db.prepare('select * from golden_versions where sha256 = ? order by id desc')
	const selectVersion = db.prepare('select * from golden_versions where id = ?')
	const selectList = db.prepare(
		`select g.sha256, g.complete, g.created_at as updated,
		(select count(*) from golden_versions c where c.sha256 = g.sha256) as versions
		from golden_versions g where g.id in (select max(id) from golden_versions group by sha256) order by g.id desc`,
	)

	return {
		draftFrom,
		save(sha256, doc, { fromRunId = null, origin = 'review' } = {}) {
			validate(doc)
			if (!ORIGINS.has(origin)) throw new Error(`Unknown origin "${origin}".`)
			return Number(
				insert.run(sha256, now(), fromRunId, origin, doc.complete ? 1 : 0, JSON.stringify(doc)).lastInsertRowid,
			)
		},
		latest(sha256) {
			const row = selectLatest.get(sha256)
			return row ? toVersion(row) : undefined
		},
		history: (sha256) => selectHistory.all(sha256).map(toVersion),
		version(id) {
			const row = selectVersion.get(id)
			return row ? toVersion(row) : undefined
		},
		list: () => selectList.all().map((row) => ({ ...row, complete: row.complete === 1 })),
	}
}
