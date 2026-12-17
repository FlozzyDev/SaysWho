import * as sqliteVec from 'sqlite-vec'

export const DIMENSIONS = 192
// Samples kept per entity; past this the oldest pipeline one goes, then confirmed, then enrolled.
export const MAX_SAMPLES = 12

const SCHEMA = `
create table if not exists entities (
	id integer primary key autoincrement,
	name text,
	created_at text not null
);
create table if not exists voice_samples (
	id integer primary key,
	entity_id integer not null references entities (id),
	sha256 text not null,
	run_id integer,
	speaker text,
	seconds real not null,
	narrowband integer not null,
	origin text not null check (origin in ('enrolled', 'pipeline', 'confirmed')),
	created_at text not null
);
create index if not exists voice_samples_by_entity on voice_samples (entity_id);
create virtual table if not exists voice_vectors using vec0 (
	sample_id integer primary key,
	entity_id integer,
	sha256 text,
	embedding float[${DIMENSIONS}] distance_metric=cosine
);
create table if not exists run_speakers (
	run_id integer not null,
	sha256 text not null,
	speaker text not null,
	entity_id integer references entities (id),
	status text not null check (status in ('known', 'new', 'unsure')),
	sim real,
	margin real,
	rule text,
	votes text not null,
	primary key (run_id, speaker)
);
create index if not exists run_speakers_by_recording on run_speakers (sha256);
create table if not exists suggestions (
	id integer primary key,
	run_id integer not null,
	speaker text not null,
	entity_id integer references entities (id),
	name text not null,
	source text not null check (source in ('self_intro', 'name_confirm')),
	evidence text not null,
	state text not null default 'open'
);
`

export const label = (entity) => entity.name ?? `Unknown ${entity.id}`

export const speakerLabel = (speaker) => `Speaker ${speaker.replace('speaker_', '')}`

export const neutralLabel = (speaker) => (speaker === 'unassigned' ? 'Unassigned' : speakerLabel(speaker))

// Every label is read live from the bank; a stored run's labels go stale after a rename, merge or delete.
export function runLabels(bank, runId, speakers) {
	const live = new Map(bank.runSpeakers(runId).map((p) => [p.speaker, p.label]))
	return Object.fromEntries(speakers.map((s) => [s, live.get(s) ?? neutralLabel(s)]))
}

// A run's speakers as golden records and scoring take them: the entity's name, null when unnamed or none.
export const peopleOf = (bank, runId) =>
	bank.runSpeakers(runId).map(({ speaker, entityId }) => ({
		speaker,
		entityId,
		name: entityId == null ? null : (bank.entity(entityId)?.name ?? null),
	}))

// Best similarity per entity, best first.
function bestPerEntity(hits) {
	const best = new Map()
	for (const hit of hits) {
		const sim = 1 - hit.distance
		if (!best.has(hit.entity_id) || sim > best.get(hit.entity_id)) best.set(hit.entity_id, sim)
	}
	return [...best].map(([entityId, sim]) => ({ entityId, sim })).sort((a, b) => b.sim - a.sim)
}

const toEntity = (row) => ({ id: row.id, name: row.name, createdAt: row.created_at, samples: row.samples })

function toVector(vector) {
	if (vector?.length !== DIMENSIONS) {
		throw new Error(`a voice vector has ${DIMENSIONS} values, got ${vector?.length}`)
	}
	return new Float32Array(vector)
}

// vec0 rejects JS numbers for integer columns (better-sqlite3 binds them as REAL), so ids go in as BigInt.
export function openBank(db, { now = () => new Date().toISOString() } = {}) {
	sqliteVec.load(db)
	db.exec(SCHEMA)

	const entityRows =
		'select e.*, (select count(*) from voice_samples s where s.entity_id = e.id) as samples from entities e'
	const selectEntity = db.prepare(`${entityRows} where e.id = ?`)
	const selectEntities = db.prepare(`${entityRows} order by e.id`)
	const insertEntity = db.prepare('insert into entities (name, created_at) values (?, ?)')
	const insertSample = db.prepare(
		'insert into voice_samples (entity_id, sha256, run_id, speaker, seconds, narrowband, origin, created_at) values (?, ?, ?, ?, ?, ?, ?, ?)',
	)
	const insertVector = db.prepare(
		'insert into voice_vectors (sample_id, entity_id, sha256, embedding) values (?, ?, ?, ?)',
	)
	const sampleIds = db.prepare('select id from voice_samples where entity_id = ?').pluck()
	const sameRecording = db.prepare('select id from voice_samples where entity_id = ? and sha256 = ?').pluck()
	const overCap = db
		.prepare(
			`select id from voice_samples where entity_id = ?
			order by case origin when 'pipeline' then 0 when 'confirmed' then 1 else 2 end, id
			limit max((select count(*) from voice_samples where entity_id = ?) - ${MAX_SAMPLES}, 0)`,
		)
		.pluck()
	// After a merge one recording may have a sample from each side; the newer one stays.
	const duplicates = db
		.prepare(
			`select a.id from voice_samples a join voice_samples b
			on b.entity_id = a.entity_id and b.sha256 = a.sha256 and b.id > a.id
			where a.entity_id = ? and a.sha256 != ''`,
		)
		.pluck()
	const deleteSampleRow = db.prepare('delete from voice_samples where id = ?')
	const deleteVector = db.prepare('delete from voice_vectors where sample_id = ?')
	const moveSamples = db.prepare('update voice_samples set entity_id = ? where entity_id = ?')
	const moveVector = db.prepare('update voice_vectors set entity_id = ? where sample_id = ?')
	const deleteEntityRow = db.prepare('delete from entities where id = ?')
	const renameEntity = db.prepare('update entities set name = ? where id = ?')
	const nearest = db.prepare('select entity_id, distance from voice_vectors where embedding match ? and k = ?')
	const nearestIn = db.prepare('select distance from voice_vectors where embedding match ? and k = ? and entity_id = ?')
	const nearestInExcept = db.prepare(
		'select distance from voice_vectors where embedding match ? and k = ? and entity_id = ? and sha256 != ?',
	)
	const nearestFrom = db.prepare(
		'select entity_id, distance from voice_vectors where embedding match ? and k = ? and sha256 = ?',
	)
	const insertSpeaker = db.prepare(
		`insert into run_speakers (run_id, sha256, speaker, entity_id, status, sim, margin, rule, votes)
		values (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
	)
	const insertSuggestion = db.prepare(
		'insert into suggestions (run_id, speaker, entity_id, name, source, evidence) values (?, ?, ?, ?, ?, ?)',
	)
	const latestRun = db.prepare('select max(run_id) from run_speakers where sha256 = ?').pluck()
	const speakersOf = db.prepare('select * from run_speakers where run_id = ? order by speaker')
	const appearing = db.prepare(
		`select sha256, max(run_id) as runId, speaker from run_speakers where entity_id = ?
		group by sha256 order by runId desc`,
	)
	const repointSpeakers = db.prepare('update run_speakers set entity_id = ? where entity_id = ?')
	const repointSuggestions = db.prepare('update suggestions set entity_id = ? where entity_id = ?')
	const nearestExcept = db.prepare(
		'select entity_id, distance from voice_vectors where embedding match ? and k = ? and sha256 != ?',
	)

	const removeSample = (id) => {
		deleteVector.run(BigInt(id))
		deleteSampleRow.run(id)
	}
	const applyCap = (entityId) => {
		for (const id of overCap.all(entityId, entityId)) removeSample(id)
	}
	const entities = () => selectEntities.all().map(toEntity)
	const entity = (id) => {
		const row = selectEntity.get(id)
		return row ? toEntity(row) : undefined
	}

	const add = db.transaction((entityId, embedding, meta) => {
		const { sha256 = '', runId = null, speaker = null, seconds, narrowband = false, origin } = meta
		if (sha256) for (const id of sameRecording.all(entityId, sha256)) removeSample(id)
		const at = now()
		const id = Number(
			insertSample.run(entityId, sha256, runId, speaker, seconds, narrowband ? 1 : 0, origin, at).lastInsertRowid,
		)
		insertVector.run(BigInt(id), BigInt(entityId), sha256, embedding)
		applyCap(entityId)
		return id
	})

	const merge = db.transaction((fromId, intoId) => {
		for (const id of sampleIds.all(fromId)) moveVector.run(BigInt(intoId), BigInt(id))
		moveSamples.run(intoId, fromId)
		for (const id of duplicates.all(intoId)) removeSample(id)
		applyCap(intoId)
		repointSpeakers.run(intoId, fromId)
		repointSuggestions.run(intoId, fromId)
		deleteEntityRow.run(fromId)
	})

	const remove = db.transaction((id) => {
		for (const sample of sampleIds.all(id)) removeSample(sample)
		repointSpeakers.run(null, id)
		repointSuggestions.run(null, id)
		deleteEntityRow.run(id)
	})

	const saveSpeakers = db.transaction((runId, sha256, people, suggestions) => {
		for (const p of people) {
			insertSpeaker.run(
				runId,
				sha256,
				p.speaker,
				p.entityId,
				p.status,
				p.sim,
				p.margin,
				p.rule,
				JSON.stringify(p.trail),
			)
		}
		for (const s of suggestions) insertSuggestion.run(runId, s.speaker, s.entityId, s.name, s.source, s.evidence)
	})

	const runSpeakers = (runId) =>
		speakersOf.all(runId).map((row) => {
			const e = row.entity_id == null ? undefined : entity(row.entity_id)
			return {
				speaker: row.speaker,
				entityId: row.entity_id,
				label: e ? label(e) : speakerLabel(row.speaker),
				status: row.status,
				sim: row.sim,
				margin: row.margin,
				rule: row.rule,
				trail: JSON.parse(row.votes),
			}
		})

	const labels = (runId) => Object.fromEntries(runSpeakers(runId).map((p) => [p.speaker, p.label]))

	return {
		createEntity: (name = null) => Number(insertEntity.run(name, now()).lastInsertRowid),
		entity,
		entities,
		byName(name) {
			const wanted = name.toLowerCase()
			return entities().find((e) => e.name?.toLowerCase() === wanted)
		},
		saveSpeakers: (runId, sha256, people, suggestions = []) => saveSpeakers(runId, sha256, people, suggestions),
		runSpeakers,
		labels,
		// The newest run of each recording in which the person appears, newest first.
		appearances: (entityId) => appearing.all(entityId),
		// The speakers of the newest identified run of a recording, or [] if there is none.
		earlierSpeakers(sha256) {
			const runId = latestRun.get(sha256)
			return runId == null ? [] : runSpeakers(runId)
		},
		// Entities with a sample from one recording, by best similarity to it.
		searchRecording: (vector, sha256, { k = 50 } = {}) => bestPerEntity(nearestFrom.all(toVector(vector), k, sha256)),
		samplesFrom: (entityId, sha256) => sameRecording.all(entityId, sha256).length,
		addSample: (entityId, vector, meta) => add(entityId, toVector(vector), meta),
		search(vector, { exclude = null, k = 50 } = {}) {
			const query = toVector(vector)
			const hits = exclude === null ? nearest.all(query, k) : nearestExcept.all(query, k, exclude)
			return bestPerEntity(hits).map(({ entityId, sim }) => {
				const { name, samples } = entity(entityId)
				return { entityId, name, sim, samples }
			})
		},
		// Best similarity to one entity's own samples, optionally leaving out one recording; null if none remain.
		similarity(entityId, vector, { exclude = null } = {}) {
			const query = toVector(vector)
			const id = BigInt(entityId)
			const hits =
				exclude === null ? nearestIn.all(query, MAX_SAMPLES, id) : nearestInExcept.all(query, MAX_SAMPLES, id, exclude)
			return hits.length ? 1 - Math.min(...hits.map((h) => h.distance)) : null
		},
		rename: (entityId, name) => {
			renameEntity.run(name, entityId)
		},
		merge: (fromId, intoId) => merge(fromId, intoId),
		deleteEntity: (id) => remove(id),
	}
}
