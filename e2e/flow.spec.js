import { expect, test } from '@playwright/test'
import { sha256 } from 'pipeline/data'
import { fixture } from './env.js'

const NEW_NAME = 'Nell Arden'
const shot = (page, name) => page.screenshot({ path: `screenshots/${name}.png`, fullPage: true })
const clock = (seconds) => {
	const s = Math.round(seconds)
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

test('upload a recording, read its transcript, name a person', async ({ page }) => {
	const sha = await sha256(fixture)
	// The clicked word's time is read while the mix stands still, so playback must not move it on.
	await page.addInitScript(() => {
		HTMLMediaElement.prototype.play = () => Promise.resolve()
	})

	await page.goto('/')
	await expect(page.getByText('No recordings yet')).toBeVisible()

	await page.getByLabel('Audio file').setInputFiles(fixture)
	await page.getByLabel('Transcript method').selectOption('mixAssign')
	await page.getByRole('button', { name: 'Upload' }).click()
	await expect(page.getByRole('status')).toContainText('Working')
	await expect(page).toHaveURL(`/recordings/${sha}`, { timeout: 120_000 })

	const transcript = page.getByTestId('transcript')
	const blocks = transcript.locator('section')
	await expect(blocks.first()).toBeVisible()
	const labels = await blocks.locator('header > span:first-child').allTextContents()
	expect(new Set(labels).size).toBe(2)
	expect(await transcript.getByRole('button').count()).toBeGreaterThan(20)
	await expect(page.getByText('mixed conversation')).toBeVisible()
	await expect(page.getByRole('list', { name: 'Speaker tracks' }).getByRole('listitem')).toHaveCount(2)
	await expect(page.locator('[part~="region"]').first()).toBeAttached()

	const { run } = await (await page.request.get(`/api/recordings/${sha}`)).json()
	const turn = run.turns.findIndex((t) => t.words[0].start >= 2 && !t.words[0].overlap)
	const word = run.turns[turn].words[0]
	const button = blocks.nth(turn).getByRole('button').first()
	await expect(button).toHaveText(word.w)
	await button.click()
	await expect(button).toHaveAttribute('aria-current', 'true')
	await expect(page.getByText(new RegExp(`^${clock(word.start)} / `))).toBeVisible()
	await shot(page, 'recording')

	await page.getByRole('link', { name: 'People' }).click()
	const rows = page.locator('tbody tr')
	await expect(rows).toHaveCount(2)
	const people = rows.getByRole('button', { name: /^Unknown \d+$/ })
	await expect(people).toHaveCount(2)
	const renamed = (await people.first().textContent()).trim()
	await people.first().click()
	await page.getByLabel(`Name for ${renamed}`).fill(NEW_NAME)
	await page.getByLabel(`Name for ${renamed}`).press('Enter')
	await expect(page.getByRole('button', { name: NEW_NAME })).toBeVisible()
	await shot(page, 'people')

	await rows.filter({ hasText: NEW_NAME }).getByRole('link').first().click()
	await expect(page).toHaveURL(`/recordings/${sha}`)
	await expect(blocks.locator('header > span:first-child', { hasText: NEW_NAME }).first()).toBeVisible()
	const after = await blocks.locator('header > span:first-child').allTextContents()
	expect(after).toContain(NEW_NAME)
	expect(after).not.toContain(renamed)
	expect(new Set(after).size).toBe(2)

	await page.getByRole('link', { name: 'Recordings' }).click()
	await expect(page.locator('tbody tr')).toHaveCount(1)
	await shot(page, 'library')
})
