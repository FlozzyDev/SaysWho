import { existsSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { sha256 } from 'pipeline/data'
import { longFile } from './env.js'

const MINUTE = 60_000
const shot = (page, name) => page.screenshot({ path: `screenshots/${name}.png`, fullPage: true })

test.use({ viewport: { width: 1280, height: 900 } })
test.skip(!existsSync(longFile), 'the long set is not built: run pnpm testset:long')

test('a ten-minute meeting: four speakers, a waveform drawn from peaks, a seek past minute 8, a summary', async ({
	page,
}) => {
	test.setTimeout(40 * MINUTE)
	const sha = await sha256(longFile)
	await page.addInitScript(() => {
		HTMLMediaElement.prototype.play = () => Promise.resolve()
	})
	const audioRequests = []
	page.on('request', (req) => {
		if (new URL(req.url()).pathname === `/api/recordings/${sha}/audio`) audioRequests.push(req)
	})
	const peaksRequested = page.waitForRequest((req) => new URL(req.url()).pathname === `/api/recordings/${sha}/peaks`)

	await page.goto('/')
	await page.getByLabel('Audio file').setInputFiles(longFile)
	await page.getByRole('button', { name: 'Upload' }).click()
	await expect(page).toHaveURL(`/recordings/${sha}`, { timeout: 10 * MINUTE })

	const { run } = await (await page.request.get(`/api/recordings/${sha}`)).json()
	expect(run.speakers).toHaveLength(4)
	await expect(page.getByRole('list', { name: 'Speaker tracks' }).getByRole('listitem')).toHaveCount(4)

	const wave = page.locator('[part="wrapper"]').first()
	await expect(wave).toBeVisible()
	await peaksRequested
	// The player may ask for the audio in ranges as it plays; never the whole file in one request.
	expect(audioRequests.filter((req) => !req.headers().range)).toEqual([])

	// A seek is lost until the player has the file's header, which it fetches by range.
	await expect.poll(() => audioRequests.length).toBeGreaterThan(0)
	const box = await wave.boundingBox()
	await wave.click({ position: { x: box.width * 0.9, y: box.height / 2 } })
	const clock = page.locator('span.font-mono.tabular-nums').first()
	await expect(clock).toHaveText(/^(8|9|10):\d\d \/ /)
	const word = page.locator('[data-testid="transcript"] button[aria-current]')
	await expect(word).toBeVisible()
	await expect(word).not.toBeEmpty()
	expect(audioRequests.filter((req) => !req.headers().range)).toEqual([])
	await shot(page, 'long-seek')

	await page.getByRole('button', { name: 'Summarize' }).click()
	const results = page.getByRole('listitem').filter({ has: page.locator('details', { hasText: 'Prompt' }) })
	await expect(results).toHaveCount(1, { timeout: 10 * MINUTE })
	await expect(results.first().locator('p.whitespace-pre-wrap')).not.toBeEmpty()
})
