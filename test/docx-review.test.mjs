import test from 'node:test'
import assert from 'node:assert/strict'
import { FetchError } from 'ofetch'

import { completeReview, filesWithContent, isEmail, REVIEW_LIMITS, reviewFailureOf, reviewFileName, reviewProblem, UploadRefusedError, uploadResumable } from '../app/utils/docxReview.ts'

const refused = (statusCode, data) => Object.assign(new FetchError('refused'), { statusCode, data })
const sized = (kind, size) => ({ kind, name: kind, data: { size } })

test('names what is over the limits of a request', () => {
  const { fileBytes, docx } = REVIEW_LIMITS
  assert.equal(reviewProblem([sized('docx', fileBytes), sized('epub', fileBytes)]), null)
  assert.equal(reviewProblem([sized('docx', fileBytes + 1)]), 'file_size')
  assert.equal(reviewProblem([sized('docx', fileBytes), sized('epub', fileBytes), sized('details', 1)]), 'total_size')
  assert.equal(reviewProblem(Array.from({ length: docx + 1 }, () => sized('docx', 1))), 'file_count')
  assert.equal(reviewProblem([...Array.from({ length: docx }, () => sized('docx', 1)), sized('cover', 1)]), null)
  assert.equal(reviewProblem([sized('cover', 1), sized('details', 1)]), 'no_docx')
})

test('hands over no empty file, but any other, whatever is in it', () => {
  const files = [sized('docx', 1), sized('cover', 0), sized('pdf', 0), sized('pdf', 1), sized('details', 1)]
  assert.deepEqual(filesWithContent(files), [files[0], files[3], files[4]])
})

test('knows an email address, and keeps the end of a long file name', () => {
  assert.ok(isEmail(' writer@example.com '))
  for (const text of ['', 'writer', 'writer@example', 'a b@example.com']) { assert.ok(!isEmail(text), text) }
  assert.equal(reviewFileName(`${'長'.repeat(300)}.docx`).length, 255)
  assert.ok(reviewFileName(`${'長'.repeat(300)}.docx`).endsWith('.docx'))
})

test('tells the author what they can do about a failure', () => {
  assert.equal(reviewFailureOf(refused(403, 'DAILY_QUOTA_EXCEEDED')), 'quota')
  assert.equal(reviewFailureOf(refused(403, 'LIKE_WALLET_NOT_SUPPORTED')), 'wallet')
  assert.equal(reviewFailureOf(undefined), 'failed')
  for (const [status, code] of [[401, 'TOKEN_EXPIRED'], [401, undefined], [403, 'INSUFFICIENT_PERMISSION']]) {
    assert.equal(reviewFailureOf(refused(status, code)), 'permission')
  }
  // Of the store, where the login has no say.
  assert.equal(reviewFailureOf(new UploadRefusedError(401)), 'failed')
})

/** A store that takes what each reply in turn allows. */
function storeOf(...replies) {
  const calls = []
  const send = async (url, { headers, body, onProgress }) => {
    calls.push([headers['Content-Range'] ?? null, body ? await body.text() : null])
    const reply = replies.shift()
    if (reply instanceof Error) { throw reply }
    if (body) { onProgress?.(body.size) }
    return { range: null, ...reply }
  }
  return { calls, send, wait: async () => {} }
}
const data = new Blob(['0123456789'])

test('sends a file whole', async () => {
  const { calls, ...store } = storeOf({ status: 200 })
  const seen = []
  await uploadResumable('url', data, { ...store, onProgress: n => seen.push(n) })
  assert.deepEqual(calls, [[null, '0123456789']])
  assert.equal(seen.at(-1), 10)
})

test('goes on from what has arrived after a broken connection', async () => {
  const { calls, ...store } = storeOf(new Error('network'), { status: 308, range: 'bytes=0-3' }, { status: 200 })
  await uploadResumable('url', data, store)
  assert.deepEqual(calls, [[null, '0123456789'], ['bytes */10', null], ['bytes 4-9/10', '456789']])
})

test('starts again where nothing has arrived, and sends nothing where all has', async () => {
  const none = storeOf({ status: 308 }, { status: 201 })
  await uploadResumable('url', data, { ...none, isResuming: true })
  assert.deepEqual(none.calls, [['bytes */10', null], [null, '0123456789']])
  const all = storeOf({ status: 200 })
  await uploadResumable('url', data, { ...all, isResuming: true })
  assert.equal(all.calls.length, 1)
})

test('gives up at once when refused, without naming the URL', async () => {
  const { calls, ...store } = storeOf({ status: 403 })
  await assert.rejects(uploadResumable('https://secret', data, store), error => (
    error instanceof UploadRefusedError && !String(error).includes('secret')
  ))
  assert.equal(calls.length, 1)
})

test('gives up after a few tries, and at once when cancelled', async () => {
  const { calls, ...store } = storeOf(...Array.from({ length: 5 }, () => new Error('network')))
  await assert.rejects(uploadResumable('url', data, store), /UPLOAD_FAILED/)
  assert.equal(calls.length, 5)
  const cancelled = storeOf()
  await assert.rejects(uploadResumable('url', data, { ...cancelled, signal: AbortSignal.abort('x') }))
  assert.equal(cancelled.calls.length, 0)
})

test('waits for an earlier try that is still being sent, and gives up on anything else', async () => {
  const sending = Object.assign(new FetchError('sending'), { statusCode: 409, data: 'DOCX_REVIEW_SENDING' })
  const run = async (ends) => {
    const waits = []
    const complete = async () => {
      const end = ends.length > 1 ? ends.shift() : ends[0]
      if (end instanceof Error) { throw end }
      return end
    }
    const result = await completeReview(complete, async (ms) => { waits.push(ms) }).catch(error => error)
    return { result, waits }
  }
  assert.deepEqual(await run([sending, sending, 'sent']), { result: 'sent', waits: [10000, 10000] })
  const lost = new Error('no network')
  const denied = refused(403, 'INSUFFICIENT_PERMISSION')
  const unsent = Object.assign(new FetchError('unsent'), { statusCode: 502, data: 'DOCX_REVIEW_EMAIL_FAILED' })
  assert.deepEqual(await run([sending, denied]), { result: denied, waits: [10000] })
  assert.deepEqual(await run([sending, unsent]), { result: unsent, waits: [10000] })
  // Heard nothing of the first try yet, so there is nothing to wait for.
  assert.deepEqual(await run([lost]), { result: lost, waits: [] })
  assert.deepEqual(await run([sending, lost, 'sent']), { result: 'sent', waits: [10000, 10000] })
  // Longer than the five minutes after which the API lets another request take over.
  const { result, waits } = await run([sending])
  assert.equal(result, sending)
  assert.ok(waits.reduce((sum, ms) => sum + ms) > 5 * 60 * 1000)
  assert.equal(reviewFailureOf(sending), 'sending')
})
