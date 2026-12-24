// Lives outside app/ so Nuxt never auto-imports it into the bundle.
import test from 'node:test'
import assert from 'node:assert/strict'

import { isInddFileName, toIdmlFileName, dedupeFileNames } from '../app/utils/indd-convert.ts'

test('INDD and INDT files are accepted in any case', () => {
  assert.equal(isInddFileName('書.INDD'), true)
  assert.equal(isInddFileName('a.indt'), true)
  assert.equal(isInddFileName('a.idml'), false)
  assert.equal(isInddFileName('indd'), false)
})

test('the IDML keeps the INDD name with only the extension changed', () => {
  assert.equal(toIdmlFileName('第一章.indd'), '第一章.idml')
  assert.equal(toIdmlFileName('a.b.INDT'), 'a.b.idml')
})

test('repeated names get a numbered suffix so a zip keeps every file', () => {
  assert.deepEqual(
    dedupeFileNames(['ch01.idml', 'ch02.idml', 'ch01.idml', 'ch01.idml']),
    ['ch01.idml', 'ch02.idml', 'ch01 (2).idml', 'ch01 (3).idml'],
  )
})
