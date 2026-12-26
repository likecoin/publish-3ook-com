import test from 'node:test'
import assert from 'node:assert/strict'

import { isInPlace, isInStep, pairedItems, unpairedItems } from '../app/utils/inddPairPages.ts'
import { inEnglish } from '../app/utils/inddReportEnglish.ts'

const pages = Array.from({ length: 4 }, (_, i) => ({ label: String(i + 11) }))
const match = { offset: 0, votes: 20, cast: 20, against: 0 }

test('a book is in place where its stories begin on the pages told', () => {
  assert.equal(isInPlace({ layout: { pages }, match }), true)
  assert.equal(isInPlace({ layout: { pages }, match: { ...match, votes: 18 } }), true)
  assert.equal(isInPlace({ layout: { pages }, match: { ...match, votes: 17 } }), false)
  assert.equal(isInPlace({ layout: { pages }, match: { ...match, votes: 5, cast: 6 } }), false)
  assert.equal(isInPlace({ layout: { pages }, match: { ...match, offset: 2 } }), false)
  assert.equal(isInStep({ layout: { pages }, match: { ...match, offset: 2 } }), true)
  assert.equal(isInPlace({ layout: { pages: [...pages, { label: '', isAdded: true }] }, match }), false)
})

test('files put together page by page are told of, with the pages that were not matched', () => {
  const pair = { name: 'a.indd', pages: ['11', '12', '13', '14'], pdfPages: 6 }
  assert.deepEqual(pairedItems([{ ...pair, aligned: null }]), [])
  assert.deepEqual(pairedItems([{ ...pair, aligned: { own: [1, 2, 3, 4], added: [], unsure: [] } }]), [])
  const [item] = pairedItems([{ ...pair, aligned: { own: [1, 2, null, 6], added: [3], unsure: [4, 5] } }])
  assert.equal(item.level, 'yellow')
  assert.deepEqual(item.detail.split('\n'), [
    'a.indd：INDD 有 4 頁，PDF 有 6 頁',
    '只在 PDF 的頁，內容沒有放入電子書：PDF 的第 3 頁',
    '未能確定屬於哪一頁，沒有用來核對文字和擷取圖片：PDF 的第 4–5 頁',
    '在 PDF 找不到，文字已保留，但不能核對，也不能擷取圖片：INDD 的第 13 頁',
  ])
  assert.doesNotMatch(inEnglish(item).message + inEnglish(item).detail, /\p{Script=Han}/u)
})

test('of files that do not go together, each picture is told of with its page', () => {
  const layout = { pages: pages.map((page, i) => ({ ...page, file: i < 2 ? 1 : 2 })), graphics: [{ page: 0, file: 'x.jpg' }, { page: 3, file: 'y.jpg' }, { page: 3, file: 'y.jpg' }] }
  const report = [{ level: 'yellow', code: 'pictures-judged', message: '', detail: 'PDF 第 4 頁：1 張' }]
  assert.deepEqual(unpairedItems([], { layout }, report), [])
  const [item] = unpairedItems([{ name: 'b.indd', pages: ['13', '14'], pdfPages: 3, file: 2, aligned: null }], { layout }, report)
  assert.deepEqual([item.level, item.detail.split('\n')], ['yellow', ['b.indd：INDD 有 2 頁，PDF 有 3 頁', 'INDD 第 14 頁：y.jpg', 'PDF 第 4 頁：1 張']])
  assert.match(inEnglish(item).message, /^1 INDD files have another number/)
})
