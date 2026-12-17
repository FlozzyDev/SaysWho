#!/usr/bin/env node
// Where the golden words lost at turn heads went, for the latest test-set runs. The engine must be up.
import { join } from 'node:path'
import { defaultDataDir } from '../src/data.js'
import { createEngine } from '../src/engine.js'
import { openGoldens } from '../src/golden.js'
import { headsMain } from '../src/heads.js'
import { openStore } from '../src/store.js'
import { DB_FILE } from '../src/testset.js'

const store = openStore(join(defaultDataDir(), DB_FILE))
try {
	const lines = await headsMain({ store, goldens: openGoldens(store.db), engine: createEngine() })
	console.log(`\n${lines.join('\n')}`)
} finally {
	store.close()
}
