import { describe, expect, it, vi } from 'vitest'
import { createQueue, KEEP_MS } from './queue.js'

const later = () => {
	let resolve
	let reject
	const promise = new Promise((res, rej) => {
		resolve = res
		reject = rej
	})
	return { promise, resolve, reject }
}

const settle = () => new Promise((resolve) => setImmediate(resolve))

describe('queue', () => {
	it('runs one job at a time, in the order added', async () => {
		const queue = createQueue()
		const started = []
		const gates = [later(), later()]
		const a = queue.add('upload', () => {
			started.push('a')
			return gates[0].promise
		})
		const b = queue.add('upload', () => {
			started.push('b')
			return gates[1].promise
		})
		await settle()
		expect(started).toEqual(['a'])
		expect([queue.get(a).state, queue.get(b).state]).toEqual(['running', 'queued'])
		gates[0].resolve({ n: 1 })
		await settle()
		expect(started).toEqual(['a', 'b'])
		expect(queue.get(a)).toMatchObject({ state: 'done', result: { n: 1 }, error: null })
		expect(queue.get(b).state).toBe('running')
		gates[1].resolve({ n: 2 })
		await settle()
		expect(queue.get(b)).toMatchObject({ state: 'done', result: { n: 2 } })
	})

	it('reports the step the work is on', async () => {
		const queue = createQueue()
		const gate = later()
		const id = queue.add('upload', async (setStep) => {
			setStep('probe')
			await gate.promise
			setStep('transcript')
			return {}
		})
		expect(queue.get(id).step).toBe('probe')
		gate.resolve()
		await settle()
		expect(queue.get(id)).toMatchObject({ step: 'transcript', state: 'done' })
	})

	it('marks a failed job error with its message and goes on to the next', async () => {
		const queue = createQueue()
		const bad = queue.add('upload', async () => {
			throw new Error('cannot read the file')
		})
		const good = queue.add('enrollment', async () => 'ok')
		await settle()
		expect(queue.get(bad)).toMatchObject({ state: 'error', error: 'cannot read the file', result: null })
		expect(queue.get(good)).toMatchObject({ state: 'done', result: 'ok', kind: 'enrollment' })
	})

	it('shows only plain refusals to the browser and logs anything else as an internal error', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {})
		const queue = createQueue()
		const coded = Object.assign(new Error('EACCES: permission denied, open /secret/path'), { code: 'EACCES' })
		const ids = [
			queue.add('upload', async () => {
				throw new Error('the sample has 2 voices; enrolment needs one')
			}),
			queue.add('upload', async () => {
				throw coded
			}),
			queue.add('upload', async () => {
				throw new TypeError('cannot read properties of undefined')
			}),
			queue.add('upload', async () => {
				throw 'a string'
			}),
			queue.add('upload', () => {
				throw new Error('thrown before any await')
			}),
		]
		await settle()
		expect(ids.map((id) => queue.get(id).error)).toEqual([
			'the sample has 2 voices; enrolment needs one',
			'internal error',
			'internal error',
			'internal error',
			'thrown before any await',
		])
		expect(ids.map((id) => queue.get(id).state)).toEqual(Array(5).fill('error'))
		expect(error).toHaveBeenCalledWith(coded)
		expect(error).toHaveBeenCalledTimes(3)
		error.mockRestore()
	})

	it('is busy only while a job runs', async () => {
		const queue = createQueue()
		expect(queue.busy()).toBe(false)
		const gate = later()
		queue.add('upload', () => gate.promise)
		expect(queue.busy()).toBe(true)
		gate.resolve()
		await settle()
		expect(queue.busy()).toBe(false)
	})

	it('lists newest first, stamps times from the clock and drops jobs finished over an hour ago', async () => {
		let t = Date.parse('2026-01-01T00:00:00Z')
		const queue = createQueue({ now: () => t })
		const old = queue.add('upload', async () => 1)
		await settle()
		t += 1000
		const fresh = queue.add('upload', async () => 2)
		await settle()
		expect(queue.list().map((j) => j.id)).toEqual([fresh, old])
		expect(queue.get(old)).toEqual({
			id: old,
			kind: 'upload',
			state: 'done',
			step: null,
			result: 1,
			error: null,
			createdAt: '2026-01-01T00:00:00.000Z',
			finishedAt: '2026-01-01T00:00:00.000Z',
		})
		t += KEEP_MS
		expect(queue.get(old)).toBeUndefined()
		expect(queue.list().map((j) => j.id)).toEqual([fresh])
		t += 1
		expect(queue.list()).toEqual([])
	})
})
