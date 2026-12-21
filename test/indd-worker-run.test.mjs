// Lives outside app/ so Nuxt never auto-imports it into the bundle.
import test from 'node:test'
import assert from 'node:assert/strict'

import { runInddConversion } from '../app/utils/indd-worker-run.ts'

function fakeWorker(respond) {
  const worker = {
    terminated: false,
    terminate() { worker.terminated = true },
    postMessage(request) { queueMicrotask(() => respond(worker, request)) },
  }
  return worker
}

const request = { id: 'a', file: { name: 'a.indd' } }

test('a reply resolves the conversion and the worker is ended', async () => {
  const worker = fakeWorker((w, req) => w.onmessage({ data: { id: req.id, ok: true, idml: new Uint8Array([80, 75]), warnings: [] } }))
  const response = await runInddConversion(() => worker, request)
  assert.equal(response.ok, true)
  assert.equal(worker.terminated, true)
})

test('a worker that dies fails only its file and is ended', async () => {
  const worker = fakeWorker(w => w.onerror({ message: 'chunk not found', preventDefault() {} }))
  const response = await runInddConversion(() => worker, request)
  assert.deepEqual(response, { id: 'a', ok: false, error: 'chunk not found' })
  assert.equal(worker.terminated, true)
})

test('a reply that cannot be read fails the file', async () => {
  const worker = fakeWorker(w => w.onmessageerror({}))
  const response = await runInddConversion(() => worker, request)
  assert.equal(response.ok, false)
  assert.equal(worker.terminated, true)
})

test('a worker that cannot be created fails the file', async () => {
  const response = await runInddConversion(() => { throw new Error('blocked') }, request)
  assert.deepEqual(response, { id: 'a', ok: false, error: 'blocked' })
})
