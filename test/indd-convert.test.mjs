// Lives outside app/ so Nuxt never auto-imports it into the bundle.
import test from 'node:test'
import assert from 'node:assert/strict'

import { isInddFileName, toIdmlFileName, dedupeFileNames, groupInddWarnings } from '../app/utils/indd-convert.ts'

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

test('warnings are counted by kind, the most serious first', () => {
  assert.deepEqual(
    groupInddWarnings([
      'ink 3: neutral density is outside 0.001–10; left out',
      'story 1: endnote range 2 spans several paragraph style ranges; left out',
      'story 1: endnote range 4 crosses a hyperlink or a tracked change; left out',
      'story 1: hyperlink source 5 holds an anchored object; left out',
      'story 6: text orientation of its frames is not known or differs; written as horizontal',
      'story 1: import options left out: corrupt database: x',
      // Only the article's name and member list, not its text.
      'article 9 left out: no name',
      // An unknown number of links, so not one missing link.
      'story 1: hyperlink sources left out: corrupt database: x',
      'story 7 left out: corrupt database: x',
      'story 1: table left out: corrupt database: x',
      'item 8 contains itself; left out',
    ]),
    [
      { kind: 'content', count: 3 },
      { kind: 'endnote', count: 2 },
      { kind: 'hyperlink', count: 1 },
      { kind: 'orientation', count: 1 },
      { kind: 'other', count: 4 },
    ],
  )
  assert.deepEqual(groupInddWarnings([]), [])
})
