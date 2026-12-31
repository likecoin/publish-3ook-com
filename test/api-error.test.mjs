import test from 'node:test'
import assert from 'node:assert/strict'

import { getApiErrorMessage, UploadInterruptedError } from '../app/utils/apiError.ts'

const t = key => `t:${key}`

test('getApiErrorMessage explains an interrupted upload instead of "Failed to fetch"', () => {
  const error = new UploadInterruptedError(new TypeError('Failed to fetch'))
  assert.equal(getApiErrorMessage(error, t), 't:errors.upload_interrupted')
})

test('getApiErrorMessage still passes through a plain error message', () => {
  assert.equal(getApiErrorMessage(new Error('boom'), t), 'boom')
  assert.equal(getApiErrorMessage(undefined, t), 't:errors.unknown')
})
