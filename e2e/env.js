import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { defaultDataDir } from 'pipeline/data'

export const API_PORT = 5016
export const WEB_PORT = 5183
export const root = new URL('..', import.meta.url)
export const dataDir = defaultDataDir()
export const fixture = join(dataDir, 'fixtures', 'two', 'mixed.wav')
export const BLOCK_EXTERNAL = process.env.ALLOW_EXTERNAL_BROWSING !== '1'

// Each spec that needs its own recording gets the two-speaker mix with one sample nudged by its lowest bit, so
// it is a different recording from the others' and none sees another's runs.
async function variant(offset) {
	const bytes = await readFile(fixture)
	bytes[bytes.length - offset] ^= 1
	return { bytes, sha: createHash('sha256').update(bytes).digest('hex') }
}

export const SCORED_NAME = 'scored.wav'
export const scoredFixture = () => variant(4)

export const ANALYSED_NAME = 'analysed.wav'
export const analysedFixture = () => variant(8)

export const AFTER_NAME = 'after.wav'
export const afterFixture = () => variant(12)

export const longFile = join(dataDir, 'testset', 'long', 'meeting10', 'audio.wav')
