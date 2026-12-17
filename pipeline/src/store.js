import Database from 'better-sqlite3'

const SCHEMA = `
create table if not exists recordings (
	sha256 text primary key,
	name text not null,
	duration real not null,
	kind text not null,
	report text not null,
	created_at text not null
);
create table if not exists runs (
	id integer primary key,
	sha256 text not null references recordings (sha256),
	method text not null,
	config text not null,
	result text not null,
	speakers integer not null,
	created_at text not null
);
create index if not exists runs_by_recording on runs (sha256);
create table if not exists analyses (
	id integer primary key,
	run_id integer not null references runs (id),
	task text not null,
	input text,
	model text not null,
	prompt text not null,
	output text not null,
	result text,
	seconds real not null,
	created_at text not null
);
create index if not exists analyses_by_run on analyses (run_id);
`

const toAnalysis = (row) => ({
	id: row.id,
	runId: row.run_id,
	task: row.task,
	input: row.input,
	model: row.model,
	prompt: JSON.parse(row.prompt),
	output: row.output,
	result: row.result == null ? null : JSON.parse(row.result),
	seconds: row.seconds,
	createdAt: row.created_at,
})

const toRun = (row) => ({
	id: row.id,
	sha256: row.sha256,
	method: row.method,
	config: JSON.parse(row.config),
	createdAt: row.created_at,
	result: JSON.parse(row.result),
})

const toRecording = ({ latest_id, latest_method, latest_at, latest_speakers, ...row }) => ({
	...row,
	report: JSON.parse(row.report),
	latest:
		latest_id == null
			? null
			: { runId: latest_id, method: latest_method, createdAt: latest_at, speakers: latest_speakers },
})

export function openStore(file, { now = () => new Date().toISOString() } = {}) {
	const db = new Database(file)
	db.pragma('journal_mode = WAL')
	db.pragma('busy_timeout = 5000')
	db.exec(SCHEMA)

	const insertRecording = db.prepare(
		'insert or ignore into recordings (sha256, name, duration, kind, report, created_at) values (?, ?, ?, ?, ?, ?)',
	)
	const insertRun = db.prepare(
		'insert into runs (sha256, method, config, result, speakers, created_at) values (?, ?, ?, ?, ?, ?)',
	)
	const insertAnalysis = db.prepare(
		'insert into analyses (run_id, task, input, model, prompt, output, result, seconds, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)',
	)
	const save = db.transaction((run, name) => {
		const at = now()
		insertRecording.run(run.sha256, name, run.duration, run.kind, JSON.stringify(run.report), at)
		return Number(
			insertRun.run(
				run.sha256,
				run.config.transcript,
				JSON.stringify(run.config),
				JSON.stringify(run),
				run.speakers?.length ?? 0,
				at,
			).lastInsertRowid,
		)
	})

	return {
		db,
		saveRun: (run, name) => save(run, name),
		recording(sha256) {
			const row = db.prepare('select * from recordings where sha256 = ?').get(sha256)
			return row ? toRecording(row) : undefined
		},
		recordings: () =>
			db
				.prepare(
					`select r.*, (select count(*) from runs where runs.sha256 = r.sha256) as run_count,
					l.id as latest_id, l.method as latest_method, l.created_at as latest_at, l.speakers as latest_speakers
					from recordings r left join runs l on l.id = (select max(id) from runs where runs.sha256 = r.sha256)
					order by r.created_at, r.rowid`,
				)
				.all()
				.map(toRecording),
		runs: (sha256) => db.prepare('select * from runs where sha256 = ? order by id desc').all(sha256).map(toRun),
		run(id) {
			const row = db.prepare('select * from runs where id = ?').get(id)
			return row ? toRun(row) : undefined
		},
		addAnalysis({ runId, task, input = null, model, prompt, output, result = null, seconds }) {
			const id = Number(
				insertAnalysis.run(
					runId,
					task,
					input,
					model,
					JSON.stringify(prompt),
					output,
					result == null ? null : JSON.stringify(result),
					seconds,
					now(),
				).lastInsertRowid,
			)
			return toAnalysis(db.prepare('select * from analyses where id = ?').get(id))
		},
		analyses: (runId) => db.prepare('select * from analyses where run_id = ? order by id').all(runId).map(toAnalysis),
		analysis(id) {
			const row = db.prepare('select * from analyses where id = ?').get(id)
			return row ? toAnalysis(row) : undefined
		},
		close: () => db.close(),
	}
}
