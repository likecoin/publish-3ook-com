// Lives outside app/ so Nuxt never auto-imports it into the bundle.
import test from 'node:test'
import assert from 'node:assert/strict'

import { InddConversionError, runInddConversion } from '../app/utils/indd-worker-run.ts'

function fakeWorker(respond) {
  const worker = {
    terminated: false,
    terminate() { worker.terminated = true },
    postMessage(file) { if (respond) queueMicrotask(() => respond(worker, file)) },
  }
  return worker
}

const file = { name: 'a.indd' }

test('a reply resolves the conversion and the worker is ended', async () => {
  const worker = fakeWorker(w => w.onmessage({ data: { ok: true, idml: 'blob', warnings: [] } }))
  const response = await runInddConversion(() => worker, file)
  assert.equal(response.ok, true)
  assert.equal(worker.terminated, true)
})

test('a worker that dies fails only its file and is ended', async () => {
  const worker = fakeWorker(w => w.onerror({ message: 'chunk not found', preventDefault() {} }))
  const response = await runInddConversion(() => worker, file)
  assert.deepEqual(response, { ok: false, error: 'chunk not found', reason: 'other' })
  assert.equal(worker.terminated, true)
})

test('a worker that runs out of memory is told apart', async () => {
  const worker = fakeWorker(w => w.onerror({ message: 'Uncaught RangeError: Array buffer allocation failed', preventDefault() {} }))
  const response = await runInddConversion(() => worker, file)
  assert.equal(new InddConversionError(response).reason, 'memory')
})

test('a reply that cannot be read fails the file', async () => {
  const worker = fakeWorker(w => w.onmessageerror({}))
  const response = await runInddConversion(() => worker, file)
  assert.equal(response.ok, false)
  assert.equal(worker.terminated, true)
})

test('a worker that cannot be created fails the file', async () => {
  const response = await runInddConversion(() => { throw new Error('blocked') }, file)
  assert.deepEqual(response, { ok: false, error: 'blocked', reason: 'other' })
})

test('aborting ends the worker at once', async () => {
  const worker = fakeWorker()
  const controller = new AbortController()
  const pending = runInddConversion(() => worker, file, controller.signal)
  controller.abort()
  assert.equal((await pending).ok, false)
  assert.equal(worker.terminated, true)
})

test('no worker starts once aborted', async () => {
  const controller = new AbortController()
  controller.abort()
  let isStarted = false
  const response = await runInddConversion(() => {
    isStarted = true
    return fakeWorker()
  }, file, controller.signal)
  assert.equal(response.ok, false)
  assert.equal(isStarted, false)
})
