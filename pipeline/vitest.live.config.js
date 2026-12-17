import { defineConfig } from 'vitest/config'

// The live files share recordings under data/, so they run one at a time.
export default defineConfig({
	test: { include: ['test/live/**/*.test.js'], testTimeout: 600000, fileParallelism: false },
})
