import { expect, test } from '@playwright/test'
import { AFTER_NAME, ANALYSED_NAME, afterFixture, analysedFixture } from './env.js'

const QUESTION = 'How many people are speaking?'
const shot = (page, name) => page.screenshot({ path: `screenshots/${name}.png`, fullPage: true })

test.use({ viewport: { width: 1280, height: 900 } })

async function upload(page, name, { bytes, sha }, timeout = 120_000) {
	await page.goto('/')
	await page.getByLabel('Audio file').setInputFiles({ name, mimeType: 'audio/wav', buffer: bytes })
	await page.getByRole('button', { name: 'Upload' }).click()
	await expect(page).toHaveURL(`/recordings/${sha}`, { timeout })
}

test('summarize, ask, check speakers, reload, and the speech models still work after', async ({ page }) => {
	test.setTimeout(900_000)
	const analysed = await analysedFixture()
	await upload(page, ANALYSED_NAME, analysed)

	const results = page.getByRole('listitem').filter({ has: page.locator('details', { hasText: 'Prompt' }) })
	const working = page.getByRole('status').filter({ hasText: /Working on it|Waiting|running/ })
	const minutes = (n) => ({ timeout: n * 60_000 })

	await page.getByRole('button', { name: 'Summarize' }).click()
	await expect(results).toHaveCount(1, minutes(5))
	await expect(working).toBeHidden(minutes(5))
	await expect(results.first().locator('p.whitespace-pre-wrap')).not.toBeEmpty()

	await page.getByLabel('Ask about this recording').fill(QUESTION)
	await page.getByRole('button', { name: 'Ask', exact: true }).click()
	await expect(results).toHaveCount(2, minutes(5))
	const answered = results.first()
	await expect(answered.locator('p.italic')).toHaveText(QUESTION)
	await expect(answered.locator('p.whitespace-pre-wrap')).not.toBeEmpty()
	await expect(results.nth(1).locator('p.whitespace-pre-wrap')).not.toBeEmpty()

	await page.getByRole('button', { name: 'Check speakers' }).click()
	await expect(results).toHaveCount(3, minutes(5))
	const table = results.first().getByRole('table')
	const { run } = await (await page.request.get(`/api/recordings/${analysed.sha}`)).json()
	const count = run.speakers.length
	expect(count).toBe(2)
	await expect(table.locator('tbody tr')).toHaveCount(count)
	await shot(page, 'analysis')

	await page.reload()
	await expect(results).toHaveCount(3)
	await expect(results.first().getByRole('table')).toBeVisible()
	await expect(results.nth(1).locator('p.italic')).toHaveText(QUESTION)
	await expect(results.nth(2).locator('p.whitespace-pre-wrap')).not.toBeEmpty()

	// The language model took the GPU; a transcription now shows the speech models were loaded back.
	const after = await afterFixture()
	await upload(page, AFTER_NAME, after, 300_000)
	const next = await (await page.request.get(`/api/recordings/${after.sha}`)).json()
	expect(next.run.speakers.length).toBe(count)
})
