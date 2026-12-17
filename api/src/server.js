import { mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { serve } from '@hono/node-server'
import { openBank } from 'pipeline/bank'
import { dataDirFor, openStoreIn } from 'pipeline/data'
import { createEngine } from 'pipeline/engine'
import { openStore } from 'pipeline/store'
import { createApp } from './app.js'

const dataDir = dataDirFor(process.cwd(), process.env)
// DB_FILE keeps the database apart from the data root, which the browser test shares with the engine.
const dbFile = process.env.DB_FILE && resolve(process.env.DB_FILE)
if (dbFile) await mkdir(dirname(dbFile), { recursive: true })
const store = dbFile ? openStore(dbFile) : await openStoreIn(dataDir)
const bank = openBank(store.db)
const port = Number(process.env.PORT ?? 5006)

serve({ fetch: createApp({ dataDir, store, bank, engine: createEngine() }).fetch, port }, () =>
	console.log(`api on http://localhost:${port}, data in ${dataDir}`),
)
