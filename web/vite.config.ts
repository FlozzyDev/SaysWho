import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'

export default defineConfig(({ mode }) => {
	// API_URL points the proxy at another API, as the browser test does; preview uses the same proxy.
	const api = loadEnv(mode, '.', '').API_URL ?? 'http://localhost:5006'
	return {
		plugins: [react(), tailwindcss()],
		server: {
			port: 5173,
			proxy: { '/api': { target: api, changeOrigin: true } },
		},
		test: {
			environment: 'jsdom',
			globals: true,
			css: { include: /tailwind\.css/ },
			setupFiles: ['./src/test-setup.ts'],
		},
	}
})
