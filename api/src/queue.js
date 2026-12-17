// How long a finished job stays visible to the browser.
export const KEEP_MS = 60 * 60 * 1000

// Only the pipeline's own refusals (a plain Error with no code) reach the browser; anything else is a fault.
function shownError(e) {
	if (e instanceof Error && e.constructor === Error && e.code === undefined) return e.message
	console.error(e)
	return 'internal error'
}

// Runs one job at a time, in the order they were added. `work(setStep)` resolves to the job's result.
export function createQueue({ now = Date.now } = {}) {
	const jobs = new Map()
	const waiting = []
	let nextId = 1
	let busy = false

	const stamp = () => new Date(now()).toISOString()
	const shown = ({ work, ...job }) => job

	function prune() {
		for (const [id, job] of jobs) if (job.finishedAt && now() - Date.parse(job.finishedAt) > KEEP_MS) jobs.delete(id)
	}

	async function drain() {
		if (busy) return
		busy = true
		while (waiting.length) {
			const job = waiting.shift()
			job.state = 'running'
			try {
				job.result = await job.work((step) => {
					job.step = step
				})
				job.state = 'done'
			} catch (e) {
				job.state = 'error'
				job.error = shownError(e)
			}
			job.finishedAt = stamp()
		}
		busy = false
	}

	return {
		add(kind, work) {
			prune()
			const job = {
				id: nextId++,
				kind,
				state: 'queued',
				step: null,
				result: null,
				error: null,
				createdAt: stamp(),
				finishedAt: null,
				work,
			}
			jobs.set(job.id, job)
			waiting.push(job)
			drain()
			return job.id
		},
		busy: () => busy,
		get(id) {
			prune()
			const job = jobs.get(id)
			return job && shown(job)
		},
		list() {
			prune()
			return [...jobs.values()].reverse().map(shown)
		},
	}
}
