import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { access, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sha256 } from 'pipeline/data'
import {
	API_PORT,
	afterFixture,
	analysedFixture,
	dataDir,
	fixture,
	longFile,
	root,
	scoredFixture,
	WEB_PORT,
} from './env.js'

const rootDir = fileURLToPath(root)
const exists = (path) =>
	access(join(dataDir, path)).then(
		() => true,
		() => false,
	)

async function waitFor(url, child, seconds = 60) {
	const until = Date.now() + seconds * 1000
	while (Date.now() < until) {
		if (child.exitCode !== null) throw new Error(`${url}: the server exited with ${child.exitCode}`)
		const res = await fetch(url).catch(() => null)
		if (res?.ok) return res
		await new Promise((r) => setTimeout(r, 250))
	}
	throw new Error(`${url} did not answer in ${seconds} s`)
}

function start(args, cwd, env) {
	return spawn(process.execPath, args, {
		cwd,
		env: { ...process.env, ...env },
		stdio: ['ignore', 'inherit', 'inherit'],
	})
}

async function stop(child) {
	if (child.exitCode !== null) return
	const exited = new Promise((r) => child.once('exit', r))
	child.kill()
	await exited
}

// The engine reads only the real data root, so the API shares it; the database lives in a temp folder, and
// every path under the root this run may create is noted first so teardown removes only those.
export default async function setup() {
	const build = spawnSync('pnpm --filter web build', { cwd: rootDir, stdio: 'inherit', shell: true })
	if (build.status !== 0) throw new Error('the web build failed')

	const shas = [
		await sha256(fixture),
		...(await Promise.all([scoredFixture(), analysedFixture(), afterFixture()])).map((f) => f.sha),
	]
	if (existsSync(longFile)) shas.push(await sha256(longFile))
	const created = []
	const paths = shas.flatMap((sha) => [`inbox/${sha.slice(0, 12)}`, `audio/${sha}`])
	for (const path of ['inbox', 'tmp', 'audio', ...paths]) {
		if (!(await exists(path))) created.push(path)
	}
	const dbDir = await mkdtemp(join(tmpdir(), 'atp-e2e-'))

	const api = start(['api/src/server.js'], rootDir, {
		DATA_DIR: dataDir,
		DB_FILE: join(dbDir, 'pipeline.db'),
		PORT: String(API_PORT),
	})
	const web = start(
		[join(rootDir, 'web/node_modules/vite/bin/vite.js'), 'preview', '--port', String(WEB_PORT), '--strictPort'],
		join(rootDir, 'web'),
		{ API_URL: `http://localhost:${API_PORT}` },
	)

	const teardown = async () => {
		await Promise.all([stop(api), stop(web)])
		await rm(dbDir, { recursive: true, force: true, maxRetries: 5 })
		for (const path of created) await rm(join(dataDir, path), { recursive: true, force: true })
	}
	try {
		const health = await (await waitFor(`http://localhost:${API_PORT}/api/health`, api)).json()
		if (!health.engine?.ok) throw new Error('the engine is not running: start it with pnpm engine:up')
		await waitFor(`http://localhost:${WEB_PORT}/api/health`, web)
	} catch (e) {
		await teardown()
		throw e
	}
	return teardown
}
