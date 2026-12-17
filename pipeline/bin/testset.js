#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { defaultDataDir } from '../src/data.js'
import { createEngine } from '../src/engine.js'
import { testsetMain } from '../src/testset.js'

const commit = (() => {
	try {
		return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim()
	} catch {
		return 'unknown'
	}
})()

process.exitCode = await testsetMain(process.argv.slice(2), {
	dataDir: defaultDataDir(),
	engine: createEngine(),
	commit,
})
