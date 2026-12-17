import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, link, mkdir, rm, stat } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openStore } from './store.js'

export const defaultDataDir = () => fileURLToPath(new URL('../../data', import.meta.url))

export const dataDirFor = (cwd, env) => (env.DATA_DIR ? resolve(cwd, env.DATA_DIR) : defaultDataDir())

export async function sha256(path) {
	const hash = createHash('sha256')
	for await (const chunk of createReadStream(path)) hash.update(chunk)
	return hash.digest('hex')
}

async function sameContent(a, b) {
	const [sa, sb] = await Promise.all([stat(a), stat(b)])
	return sa.size === sb.size && (await sha256(a)) === (await sha256(b))
}

const sizeOf = (path) =>
	stat(path).then(
		(s) => s.size,
		() => null,
	)

// Copies a file into a folder under the data root (the inbox by default) and returns its path relative to the root.
// With byHash the file goes in a subfolder named for its content, so equal names never collide.
export async function ingest(source, dataDir, base = 'inbox', { byHash = false } = {}) {
	if ((await sizeOf(source)) === null) throw new Error(`no such file: ${source}`)
	const folder = byHash ? `${base}/${(await sha256(source)).slice(0, 12)}` : base
	const name = basename(source)
	const target = join(dataDir, folder, name)
	const relative = `${folder}/${name}`
	if (resolve(source) === resolve(target)) return relative
	const refuse = () => new Error(`${folder} already has ${name} with different content`)
	if ((await sizeOf(target)) !== null) {
		if (await sameContent(source, target)) return relative
		throw refuse()
	}
	// Copied under a temp name and linked into place, so a second ingest of the same file at the same moment finds
	// either nothing or the whole file, never half of one.
	await mkdir(join(dataDir, folder), { recursive: true })
	const temp = `${target}.${randomUUID()}.part`
	try {
		await copyFile(source, temp)
		await link(temp, target).catch(async (e) => {
			if (e.code !== 'EEXIST') throw e
			if (!(await sameContent(temp, target))) throw refuse()
		})
	} finally {
		await rm(temp, { force: true })
	}
	return relative
}

export async function openStoreIn(dataDir) {
	await mkdir(dataDir, { recursive: true })
	return openStore(join(dataDir, 'pipeline.db'))
}

// Saves a run and, with the run id, who its speakers were and the voice samples they gave, in one transaction.
export function keepRun(store, bank, { samples = [], ...run }, name) {
	return store.db.transaction(() => {
		const runId = store.saveRun(run, name)
		if (run.people) bank.saveSpeakers(runId, run.sha256, run.people, run.suggestions)
		for (const s of samples) bank.addSample(s.entityId, s.vector, { ...s.meta, runId })
		return runId
	})()
}
