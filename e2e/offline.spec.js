import { expect, test } from '@playwright/test'
import { BLOCK_EXTERNAL } from './env.js'

test('the browser cannot reach outside hosts, by name or by address', async ({ context, page }) => {
	test.skip(!BLOCK_EXTERNAL, 'ALLOW_EXTERNAL_BROWSING is set')
	// Each refused address gets its own tab: a failed navigation commits Chromium's error page a moment later,
	// which would cut short the next navigation in the same tab.
	const refused = async (url) => {
		const tab = await context.newPage()
		const started = Date.now()
		const error = await tab.goto(url, { timeout: 5_000 }).then(
			() => null,
			(e) => e.message,
		)
		await tab.close()
		return { error, ms: Date.now() - started }
	}
	expect((await refused('https://example.com')).error).toMatch(/ERR_NAME_NOT_RESOLVED|ERR_PROXY_CONNECTION_FAILED/)
	// TEST-NET-1: reserved for documentation, never routed.
	const literal = await refused('http://192.0.2.1/')
	expect(literal.error).toMatch(/ERR_PROXY_CONNECTION_FAILED/)
	expect(literal.ms).toBeLessThan(3_000)
	await page.goto('/')
	await expect(page.getByRole('heading', { name: 'Recordings' })).toBeVisible()
})
