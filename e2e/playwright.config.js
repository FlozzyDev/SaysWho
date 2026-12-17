import { defineConfig, devices } from '@playwright/test'
import { BLOCK_EXTERNAL, WEB_PORT } from './env.js'

export default defineConfig({
	testDir: '.',
	globalSetup: './setup.js',
	outputDir: './test-results',
	timeout: 180_000,
	expect: { timeout: 10_000 },
	workers: 1,
	reporter: 'list',
	use: {
		baseURL: `http://localhost:${WEB_PORT}`,
		screenshot: 'only-on-failure',
		trace: 'retain-on-failure',
		// The test browser may reach only this machine: other host names fail to resolve, and every non-loopback
		// request (an IP literal too) goes to a proxy on a dead local port. Chromium never proxies loopback.
		launchOptions: BLOCK_EXTERNAL
			? { args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost', '--proxy-server=http://127.0.0.1:9'] }
			: {},
	},
	// The flow test starts from an empty list, so the analysis test runs after the others, and the long recording last.
	projects: [
		{ name: 'chromium', testIgnore: ['analysis.spec.js', 'long.spec.js'], use: { ...devices['Desktop Chrome'] } },
		{
			name: 'analysis',
			testMatch: 'analysis.spec.js',
			dependencies: ['chromium'],
			use: { ...devices['Desktop Chrome'] },
		},
		{
			name: 'long',
			testMatch: 'long.spec.js',
			dependencies: ['analysis'],
			use: { ...devices['Desktop Chrome'] },
		},
	],
})
