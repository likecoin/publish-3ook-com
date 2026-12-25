import './helpers/app-loader.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'

const { readUploadBlob } = await import('../app/utils/arweave.ts')
const { UploadInterruptedError } = await import('../app/utils/apiError.ts')

const failingBlob = error => ({ arrayBuffer: () => Promise.reject(error) })

// Chrome's errors for a picked file that was changed, and one that was deleted.
for (const name of ['NotReadableError', 'NotFoundError']) {
  test(`readUploadBlob reports ${name} as an interrupted upload`, async () => {
    await assert.rejects(readUploadBlob(failingBlob(new DOMException('gone', name))), UploadInterruptedError)
  })
}

test('readUploadBlob passes other failures through', async () => {
  const error = new RangeError('Array buffer allocation failed')
  await assert.rejects(readUploadBlob(failingBlob(error)), error)
})
