import { expect, test } from '@playwright/test'
import { SCORED_NAME, scoredFixture } from './env.js'

const NAME = 'Ada Quill'
const NEW_TEXT = 'marmalade'
const shot = (page, name) => page.screenshot({ path: `screenshots/${name}.png`, fullPage: true })
const pct = (x) => `${(x * 100).toFixed(1)}%`

test.use({ viewport: { width: 1280, height: 900 } })

// The value under one heading of the score panel.
const stat = (page, term) =>
	page
		.locator('dl > div')
		.filter({ has: page.getByRole('term').getByText(term, { exact: true }) })
		.getByRole('definition')

async function wordCounts(page) {
	const line = (await stat(page, 'Word error rate').allTextContents()).slice(1).join(' ')
	const [, hits, wrong, missed, extra, words] = line
		.match(/^(\d+) right, (\d+) wrong, (\d+) missed, (\d+) extra of (\d+) golden words?$/)
		.map(Number)
	return { hits, wrong, missed, extra, words }
}

// As the editor groups words (web/src/transcript/turns.ts): one speaker, no silence over 0.8 s.
const turnsOf = (words) => {
	const turns = []
	for (const [i, w] of words.entries()) {
		const cur = turns.at(-1)
		if (cur?.speaker === w.speaker && w.start - cur.end <= 0.8) Object.assign(cur, { to: i + 1, end: w.end })
		else turns.push({ speaker: w.speaker, from: i, to: i + 1, end: w.end })
	}
	return turns
}

async function waitForJob(page, jobId) {
	await expect
		.poll(async () => (await (await page.request.get(`/api/jobs/${jobId}`)).json()).state, { timeout: 240_000 })
		.toBe('done')
}

test('correct a transcript, see the score change, find it on the scoreboard', async ({ page }) => {
	test.setTimeout(480_000)
	const { bytes, sha } = await scoredFixture()
	await page.addInitScript(() => {
		HTMLMediaElement.prototype.play = () => Promise.resolve()
	})

	await page.goto('/')
	await page.getByLabel('Audio file').setInputFiles({ name: SCORED_NAME, mimeType: 'audio/wav', buffer: bytes })
	await page.getByLabel('Transcript method').selectOption('mixAssign')
	await page.getByRole('button', { name: 'Upload' }).click()
	await expect(page).toHaveURL(`/recordings/${sha}`, { timeout: 120_000 })
	const { run } = await (await page.request.get(`/api/recordings/${sha}`)).json()

	await page.getByRole('button', { name: 'Create golden record' }).first().click()
	await expect(page).toHaveURL(`/recordings/${sha}/golden`)
	const version = page.getByText(/^Version \d+ of \d+, saved at/)
	const atVersion = (n) => expect(version).toHaveText(new RegExp(`^Version ${n} of ${n},`))
	await atVersion(1)

	await page.getByRole('link', { name: 'Back to the recording' }).click()
	await expect(stat(page, 'Word error rate').first()).toHaveText('0.0%')
	await expect(stat(page, 'Speaker-attributed error (cpWER)')).toHaveText('0.0%')

	await page.goto(`/recordings/${sha}/golden`)
	const golden = await (await page.request.get(`/api/recordings/${sha}/golden`)).json()
	const { words, speakers } = golden.doc
	const all = turnsOf(words)
	const long = all.find((t) => t.speaker !== 'unassigned' && t.to - t.from >= 12)
	const transcript = page.getByTestId('transcript')
	const word = (i) => transcript.locator('button[aria-pressed]').nth(i)
	const allWords = () => transcript.locator('button[aria-pressed]').allTextContents()
	let n = 1

	const changed = long.from + 2
	await word(changed).click()
	await page.keyboard.press('Enter')
	await page.getByRole('textbox', { name: 'Words' }).fill(NEW_TEXT)
	await page.getByRole('textbox', { name: 'Words' }).press('Enter')
	await atVersion(++n)
	await expect(word(changed)).toHaveText(NEW_TEXT)

	const ignored = long.from + 5
	await word(ignored).click()
	await word(ignored + 1).click({ modifiers: ['Shift'] })
	await page.keyboard.press('i')
	await atVersion(++n)
	await expect(word(ignored)).toHaveClass(/line-through/)
	await expect(word(ignored + 1)).toHaveClass(/line-through/)

	const moved = long.from + 9
	const other = speakers.findIndex((s) => s.speaker !== long.speaker && s.speaker !== 'unassigned')
	await word(moved).click()
	await page.keyboard.press(String(other + 1))
	await atVersion(++n)
	await expect(transcript.locator('section')).toHaveCount(all.length + 2)

	// A speaker linked to a person takes the bank's name, so it is unlinked first; its label changes with it.
	const speakerRow = page.getByRole('list', { name: 'Speakers' }).getByRole('listitem').nth(other)
	const person = speakerRow.getByLabel(/^Person for /)
	if (await person.inputValue()) {
		await person.selectOption('')
		await atVersion(++n)
	}
	await speakerRow.getByPlaceholder('Name').fill(NAME)
	await speakerRow.getByPlaceholder('Name').press('Enter')
	await atVersion(++n)
	await expect(page.getByRole('list', { name: 'Speakers' })).toContainText(NAME)

	// The switch is drawn from the saved record, so it turns on only once the save is back.
	await page.getByRole('switch').click()
	await atVersion(++n)
	await expect(page.getByRole('switch')).toBeChecked()

	const at = all.findIndex((t, i) => t.from > long.to && t.to - t.from >= 2 && t.speaker !== all[i - 1].speaker)
	const [before, edge] = [all[at - 1], all[at]]
	await word(before.to - 1).click()
	await word(edge.from).click({ modifiers: ['Shift'] })
	// The focus is still on the Complete switch; the editing keys work there.
	await expect(page.getByRole('switch')).toBeFocused()
	await page.keyboard.press('Enter')
	await expect(page.getByRole('textbox', { name: 'Words' })).toBeVisible()
	await shot(page, 'editor-two-turns')
	await page.keyboard.press('Escape')
	await expect(page.getByRole('textbox', { name: 'Words' })).toBeHidden()

	await page.getByRole('link', { name: 'Back to the recording' }).click()
	await expect(stat(page, 'Golden record')).toHaveText(`Version ${n}, complete`)
	const counts = await wordCounts(page)
	expect(counts).toEqual({ ...counts, wrong: 1, missed: 0, extra: 0, words: words.length - 2 })
	expect(counts.hits + counts.wrong + counts.missed).toBe(counts.words)
	const wer = pct(1 / counts.words)
	await expect(stat(page, 'Word error rate').first()).toHaveText(wer)
	const cpwer = await stat(page, 'Speaker-attributed error (cpWER)').textContent()
	expect(Number.parseFloat(cpwer)).toBeGreaterThan(0)
	await shot(page, 'recording-score')

	await page.getByRole('tab', { name: 'Differences' }).click()
	await expect(page).toHaveURL(/view=diff/)
	const diff = page.getByTestId('differences')
	await expect(diff.getByRole('button', { name: NEW_TEXT })).toHaveAttribute('title', 'wrong word')
	const speakerWrong = diff.locator('button[title="right word, wrong speaker"]')
	await expect(speakerWrong).toHaveCount(2)
	await expect(speakerWrong.first()).toHaveText(words[moved].w)
	await shot(page, 'differences')

	await page.goto('/scores')
	const row = page.getByRole('row').filter({ has: page.getByRole('link', { name: SCORED_NAME }) })
	const average = page.getByRole('row').filter({ hasText: /^Average over/ })
	const cells = (r) => r.getByRole('cell')
	// Fusion's four cells come first, then mix and assign's.
	await expect(cells(row)).toHaveText([
		SCORED_NAME,
		'mixed conversation',
		/^\d+:\d\d$/,
		'complete',
		'-',
		'-',
		'-',
		'-',
		wer,
		cpwer,
		/right|wrong/,
		/^\d+ of \d+$/,
	])
	await expect(cells(average).nth(5)).toHaveText(wer)
	await expect(cells(average).nth(6)).toHaveText(cpwer)
	await expect(cells(average).first()).toHaveText('Average over 1 complete golden record')

	const upload = await page.request.post(`/api/uploads?method=fusion&filename=${SCORED_NAME}`, {
		data: bytes,
		headers: { 'content-type': 'audio/wav' },
	})
	expect(upload.status()).toBe(202)
	await waitForJob(page, (await upload.json()).jobId)
	await page.reload()
	await expect(cells(row).nth(4)).toHaveText(/^\d+\.\d%$/)
	await expect(cells(row).nth(5)).toHaveText(/^\d+\.\d%$/)
	await expect(cells(row).nth(8)).toHaveText(wer)
	await expect(cells(average).nth(1)).toHaveText(/^\d+\.\d%$/)
	await expect(cells(average).first()).toHaveText('Average over 1 complete golden record')
	await shot(page, 'scores')

	// A deleted golden word leaves the run's word extra; undo brings the record back.
	await page.goto(`/recordings/${sha}/golden`)
	const deleted = edge.from + 1
	await word(deleted).click()
	await page.keyboard.press('Delete')
	await atVersion(++n)
	const afterDelete = await allWords()
	expect(afterDelete).toHaveLength(words.length - 1)
	await page.goto(`/recordings/${sha}?run=${run.id}&view=diff`)
	await expect(diff.locator('button[title="extra"]')).toHaveText(words[deleted].w)
	await expect.poll(async () => (await wordCounts(page)).extra).toBe(1)
	await shot(page, 'differences-extra')

	await page.goto(`/recordings/${sha}/golden`)
	await atVersion(n)
	await expect(page.getByRole('button', { name: /^Undo/ })).toBeEnabled()
	const restored = n - 1
	await page.keyboard.press('Control+z')
	await atVersion(++n)
	await expect(page.getByText(`Went back to version ${restored}.`)).toBeVisible()
	await expect.poll(allWords).toEqual(words.map((w, i) => (i === changed ? NEW_TEXT : w.w)))
})
