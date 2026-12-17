import { spawn } from 'node:child_process'

const children = [
	spawn(process.execPath, ['api/src/server.js'], { stdio: 'inherit' }),
	spawn('pnpm', ['--filter', 'web', 'dev'], { stdio: 'inherit', shell: true }),
]

let stopping = false
const stop = (code = 0) => {
	if (stopping) return
	stopping = true
	for (const c of children) c.kill()
	process.exit(code)
}

for (const c of children) c.on('exit', (code) => stop(code ?? 1))
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop())
