import test from 'node:test'
import assert from 'node:assert/strict'

import { nameItemPages } from '../app/utils/inddFiles.ts'
import { isBetter, isInPlace, isInStep, pagesToRead, pairedItems, unevenPairs, unpairedItems } from '../app/utils/inddPairPages.ts'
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
  const read = { layout: { pages }, keptPages: [2] }
  assert.deepEqual(pairedItems([{ ...pair, aligned: null }], read), [])
  assert.deepEqual(pairedItems([{ ...pair, aligned: { own: [1, 2, 3, 4], added: [], unsure: [] } }], read), [])
  const [item] = pairedItems([{ ...pair, aligned: { own: [1, 2, null, 6], added: [3], unsure: [4, 5] } }], read)
  assert.equal(item.level, 'yellow')
  assert.deepEqual(item.detail.split('\n'), [
    'a.indd：INDD 有 4 頁，PDF 有 6 頁',
    '只在 PDF 的頁，內容沒有放入電子書：PDF 的第 3 頁',
    '未能確定屬於哪一頁，沒有用來核對文字和擷取圖片：PDF 的第 4–5 頁',
    '在 PDF 找不到，文字已保留，但不能核對，也不能擷取圖片：INDD 的第 13 頁。請核對前後的圖片位置',
  ])
  assert.doesNotMatch(inEnglish(item).message + inEnglish(item).detail, /\p{Script=Han}/u)
})

test('of the pages that the PDF lacks, only those whose text is in the book are told as kept', () => {
  // Two pages have the same name, and one was put in for the PDF before those of the second file.
  const layout = { pages: [{ label: '1#1', file: 1 }, { label: '1#1', file: 1, isAdded: true }, { label: '2#1', file: 2 }, { label: '2#2', file: 2 }, { label: '2#1', file: 2 }] }
  const pair = { name: 'b.indd', pages: ['1', '2', '1'], pdfPages: 1, file: 2, aligned: { own: [null, 1, null], added: [], unsure: [] } }
  const linesWith = keptPages => pairedItems([pair], { layout, keptPages })[0].detail.split('\n').slice(1)
  const kept = '在 PDF 找不到，文字已保留，但不能核對，也不能擷取圖片：INDD 的第 1 頁。請核對前後的圖片位置'
  const others = '在 PDF 找不到，不能擷取圖片：INDD 的第 1 頁。這些頁如有文字，請看「沒有放入 EPUB」的項目'
  assert.deepEqual(linesWith([4]), [kept, others])
  assert.deepEqual(linesWith([2, 4]), [kept.replace('第 1 頁', '第 1、1 頁')])
  assert.deepEqual(linesWith([]), [others.replace('第 1 頁', '第 1、1 頁')])
  assert.doesNotMatch(inEnglish(pairedItems([pair], { layout, keptPages: [4] })[0]).detail, /\p{Script=Han}/u)
})

test('of files that do not go together, each picture is told of with its page', () => {
  // In a book of several files, the converter puts the place of the file before the number.
  const layout = { pages: ['1#1', '1#2', '2#1', '2#2'].map((label, i) => ({ label, file: i < 2 ? 1 : 2 })), graphics: [{ page: 0, file: 'x.jpg' }, { page: 3, file: 'y.jpg' }, { page: 3, file: 'y.jpg' }] }
  const report = [{ level: 'yellow', code: 'pictures-judged', message: '', detail: 'PDF 第 4 頁：1 張' }]
  assert.deepEqual(unpairedItems([], { layout, keptPages: [] }, report), [])
  const [item] = unpairedItems([{ name: 'b.indd', pages: ['1', '2'], pdfPages: 3, file: 2, aligned: null }], { layout, keptPages: [] }, report)
  assert.deepEqual([item.level, item.detail.split('\n')], ['yellow', ['b.indd：INDD 有 2 頁，PDF 有 3 頁', 'INDD 第 2#2 頁：y.jpg', 'PDF 第 4 頁：1 張']])
  assert.match(inEnglish(item).message, /^1 INDD files have another number/)

  // Both files begin at 1.
  const page = (file, page) => ({ file, page })
  const places = { files: ['a', 'b'], pages: new Map([[1, page('a', '1')], [2, page('a', '2')], [3, page('b', '1')], [4, page('b', '2')]]) }
  assert.deepEqual(nameItemPages(item, places).detail.split('\n').slice(1), ['b，第 2 頁：y.jpg', 'b，第 2 頁：1 張'])
  assert.match(nameItemPages(inEnglish(item), places).detail, /^b, page 2: y\.jpg$/m)
})

test('each file is read with the pages it goes with, and told of where they are not all in a row', () => {
  const row = (name, own, isInRow) => ({ name, pages: ['1', '2', '3'], taken: null, inRow: null, printed: null, pair: { name, pages: ['1', '2', '3'], pdfPages: 4, aligned: own && { own, added: [], unsure: [], isInRow } } })
  const [even, gap, inRow, unknown] = [{ ...row('a'), pair: null }, row('b', [1, 3, 4], false), row('c', [null, 1, 2], true), row('d', null)]
  const whole = { name: 'e', pages: ['1', '2'], taken: [1, 3], inRow: [1, 2, 3], printed: 3, pair: null }
  const inStep = { layout: { pages }, match }
  const outOfStep = { layout: { pages: [{ label: '', isAdded: true }] }, match }
  const told = (files, taken, read = inStep) => unevenPairs(files, taken, read).map(({ name, file, aligned }) => [name, file, !!aligned])

  const files = [even, gap, inRow, unknown, whole]
  assert.deepEqual(pagesToRead(files), [null, [1, 3, 4], [null, 1, 2], null, [1, 3]])
  assert.deepEqual(told(files, pagesToRead(files)), [['b', 2, true], ['c', 3, true], ['d', 4, false]])
  // All read by their ranges after all.
  assert.deepEqual(told(files, files.map(({ inRow }) => inRow)), [['b', 2, false], ['d', 4, false], ['e', 5, false]])

  // Two pages side by side are taken apart by the converter.
  assert.deepEqual(told([{ ...whole, taken: [1], inRow: [1], printed: 2 }], [[1]]), [])
  assert.deepEqual(told([{ ...whole, pages: ['1', '2', '3'], taken: [1, 2, 3], printed: 4 }], [[1, 2, 3]]), [['e', undefined, false]])
  assert.equal(unevenPairs([{ ...gap, isDoubtful: true }], [[1, 3, 4]], inStep)[0].aligned.isDoubtful, true)
  assert.deepEqual(told([{ ...whole, isDoubtful: true }], [[1, 3]]), [['e', undefined, false]])
  assert.deepEqual(told([{ ...whole, taken: [1, 2, 3] }], [[1, 2, 3]]), [['e', undefined, false]])

  assert.deepEqual(pagesToRead([inRow]), [null])
  assert.deepEqual(told([inRow], [null]), [])
  assert.deepEqual(told([inRow], [null], outOfStep), [['c', undefined, false]])
  assert.deepEqual(told([even], [null], outOfStep), [])
})

test('other pages are read only where more of the stories go by them', () => {
  const of = (votes, cast) => ({ match: { ...match, votes, cast } })
  assert.equal(isBetter(of(6, 6), of(4, 6)), true)
  assert.equal(isBetter(of(5, 6), of(5, 6)), false)
  assert.equal(isBetter(of(4, 6), of(5, 6)), false)
  // Pages all shifted alike agree among themselves, but those at the end are not read.
  assert.equal(isBetter(of(10, 10), of(8, 8)), true)
})

test('files put together by numbers that may be of others have their pictures told of, and the pages with no match', () => {
  const pair = { name: 'a.indd', pages: ['11', '12'], pdfPages: 3, aligned: { own: [1, 2], added: [3], unsure: [], isDoubtful: true } }
  assert.deepEqual(pairedItems([pair], { layout: { pages }, keptPages: [] }), [])
  const [item] = unpairedItems([pair], { layout: { pages, graphics: [{ page: 1, file: 'x.jpg' }] }, keptPages: [] }, [])
  assert.deepEqual(item.detail.split('\n'), ['a.indd：INDD 有 2 頁，PDF 有 3 頁', '只在 PDF 的頁，內容沒有放入電子書：PDF 的第 3 頁', 'INDD 第 12 頁：x.jpg'])
})
