#!/usr/bin/env node
import { defaultDataDir } from '../src/data.js'
import { createEngine } from '../src/engine.js'
import { SETS } from '../src/testset.js'
import { edgePairs, measureVoices, voicePairs, voiceTable } from '../src/voices.js'

const wanted = process.argv[2]
const sets = wanted ? [wanted] : SETS
const { voices, clips } = await measureVoices(sets, {
	dataDir: defaultDataDir(),
	engine: createEngine(),
	log: (line) => console.error(line),
})
const pairs = voicePairs(voices, clips)
console.log([...voiceTable(pairs), '', ...edgePairs(pairs)].join('\n'))
