import test from 'node:test'
import assert from 'node:assert/strict'

import { ONE_FILE, fileNotes, inOrder, isCoverFile, nameFilePages, pageSpan, suggestPairs } from '../app/utils/inddFiles.ts'

const numbers = (first, last) => Array.from({ length: last - first + 1 }, (_, i) => String(first + i))
const row = (name, pages, more = {}) => ({ name: `${name}.indd`, pages, pdf: `${name}.pdf`, pdfPages: pages.length, likeness: 0.99, ...more })
const problems = rows => fileNotes(rows).map(({ problem, name, other }) => [problem, name, other])

test('PDFs go with the INDD of the same name, number, or count of pages, but only where one alone does', () => {
  const of = (...all) => all.map(([name, count]) => ({ name, count }))
  assert.deepEqual(suggestPairs(of(['01 山林.indd', 9], ['02 木橋.indd', 8]), of(['02 木橋.pdf', 8], ['01 山林.PDF', 9])), ['01 山林.PDF', '02 木橋.pdf'])
  assert.deepEqual(suggestPairs(of(['01 山林.indd', 9], ['02 木橋.indd', 9]), of(['2_print.pdf', 9], ['1_print.pdf', 9])), ['1_print.pdf', '2_print.pdf'])
  assert.deepEqual(suggestPairs(of(['山林.indd', 9], ['木橋.indd', 8]), of(['a.pdf', 8], ['b.pdf', 9])), ['b.pdf', 'a.pdf'])
  assert.deepEqual(suggestPairs(of(['山林.indd', 9], ['木橋.indd', 9]), of(['a.pdf', 9], ['b.pdf', 9])), [null, null])
  assert.deepEqual(suggestPairs(of(['01.indd', 9], ['02.indd', 8]), of(['01.pdf', 9])), ['01.pdf', null])
})

test('files stand in the order of their page numbers, prefaces in Roman numerals first', () => {
  const rows = [row('c', numbers(53, 74)), row('b', ['1', 'ii', 'iii', 'iv']), row('a', numbers(1, 52)), row('z', ['v', 'vi'])]
  assert.deepEqual(inOrder(rows).map(({ name }) => name), ['b.indd', 'z.indd', 'a.indd', 'c.indd'])
})

test('files that each begin at page 1 stand in the order of the numbers in their names', () => {
  assert.deepEqual(inOrder(['10', '2', '1'].map(name => row(name, numbers(1, 20)))).map(({ name }) => name), ['1.indd', '2.indd', '10.indd'])
  const chapters = ['一', '二', '三', '四', '五', '六', '九', '十', '十一', '二十', '二十一', '一百零二']
  for (const nameOf of [one => `第${one}章`, one => `${one}、山林`, one => `卷${one}`]) {
    const names = chapters.map(nameOf)
    assert.deepEqual(inOrder([...names].reverse().map(name => row(name, numbers(1, 20)))).map(({ name }) => name), names.map(name => `${name}.indd`))
  }
  // What only begins with such a sign is no number.
  assert.deepEqual(inOrder(['一個人', '2'].map(name => row(name, numbers(1, 20)))).map(({ name }) => name), ['2.indd', '一個人.indd'])
  assert.deepEqual(problems([row('1', numbers(1, 20)), row('2', numbers(1, 24)), row('3', numbers(1, 20))]), [])
})

test('a file without its PDF, or with one of another text, is in the way', () => {
  const rows = [row('01', numbers(1, 9)), row('02', numbers(10, 19), { likeness: 0.02 }), row('03', numbers(20, 30), { pdf: null, pdfPages: 0, likeness: null })]
  assert.deepEqual(problems(rows), [['wrong-pdf', '02.indd', '02.pdf'], ['no-pdf', '03.indd', undefined]])
})

test('a PDF that is somewhat unlike, has no text, or has other pages is told of', () => {
  assert.deepEqual(problems([row('01', numbers(1, 9), { likeness: 0.7 })]), [['unlike-pdf', '01.indd', '01.pdf']])
  assert.deepEqual(problems([row('01', numbers(1, 9), { likeness: null })]), [['unproved-pdf', '01.indd', '01.pdf']])
  assert.deepEqual(problems([row('01', numbers(1, 9), { pdfPages: 8 })]), [['fewer-pdf-pages', '01.indd', '9／8']])
  assert.deepEqual(problems([row('01', numbers(1, 9), { pdfPages: 11 })]), [['more-pdf-pages', '01.indd', '9／11']])
  // Of spreads.
  assert.deepEqual(problems([row('01', numbers(1, 10), { pdfPages: 6 })]), [])
})

test('files out of order, twice there, or not there are told of by the names on either side', () => {
  const [first, second, third] = [row('01', numbers(1, 9)), row('02', numbers(10, 19)), row('03', numbers(20, 30))]
  assert.deepEqual(problems([first, second, third]), [])
  assert.deepEqual(problems([first, third]), [['pages-missing', '01.indd', '03.indd']])
  assert.deepEqual(problems([second, { ...second, name: '02 copy.indd' }, third]), [['same-pages', '02.indd', '02 copy.indd']])
  // Where each begins at 1, only a copy of both files tells.
  const [one, two] = ['03.indd', '03 copy.indd'].map(name => ({ ...second, name, pages: numbers(1, second.pages.length), pdf: name.replace('indd', 'pdf'), sizes: '4096/900' }))
  assert.deepEqual(problems([one, two]), [['same-pages', '03.indd', '03 copy.indd']])
  assert.deepEqual(problems([one, { ...two, sizes: '4096/901' }]), [])
  assert.deepEqual(problems([first, third, second]), [['pages-missing', '01.indd', '03.indd'], ['pages-overlap', '03.indd', '02.indd']])
})

test('a jacket is known by its name or width, and only where it has few pages', () => {
  const usual = 420
  assert.equal(isCoverFile({ name: 'Cover.indd', count: 1, width: 420 }, usual), true)
  assert.equal(isCoverFile({ name: '05.indd', count: 2, width: 1000 }, usual), true)
  assert.equal(isCoverFile({ name: '05.indd', count: 2, width: 420 }, usual), false)
  assert.equal(isCoverFile({ name: '書衣設計史.indd', count: 90, width: 420 }, usual), false)
})

test('pageSpan shows a file by its first and last page', () => {
  assert.equal(pageSpan(['i', 'ii', 'iii']), 'i–iii')
  assert.equal(pageSpan(['7']), '7')
})

test('pages in a report go by file and printed number', () => {
  const places = { files: ['00 序', '01 山林', '02 木橋'], pages: new Map([[1, { file: '00 序', page: 'i' }], [2, { file: '01 山林', page: '1' }], [3, { file: '01 山林', page: '2' }], [4, { file: '02 木橋', page: null }], [5, { file: '02 木橋', page: '3' }]]) }
  assert.equal(nameFilePages('PDF 第 3 頁：晨霧\nPDF 第 1 頁之後：鐘聲', places), '01 山林，第 2 頁：晨霧\n00 序，第 i 頁之後：鐘聲')
  assert.equal(nameFilePages('PDF 第 1、2、3 頁：同一幅圖', places), '00 序，第 i 頁；01 山林，第 1、2 頁：同一幅圖')
  assert.equal(nameFilePages('PDF page 2, 3: a picture', places), '01 山林, page 1, 2: a picture')
  assert.equal(nameFilePages('At most 80. PDF pages 2, 5 will not be', places), 'At most 80. 01 山林, page 1; 02 木橋, page 3 will not be')
  assert.equal(nameFilePages('INDD 第 2#2、3#i 頁：晨霧', places), '01 山林，第 2 頁；02 木橋，第 i 頁：晨霧')
  // No such page in InDesign.
  assert.equal(nameFilePages('PDF 第 4 頁：晨霧', places), 'PDF 第 4 頁：晨霧')
  assert.equal(nameFilePages('PDF 第 3 頁：晨霧', ONE_FILE), 'PDF 第 3 頁：晨霧')
})

test('a file with no pages in the PDF of the whole book is told by why', () => {
  const row = { name: '01.indd', pages: ['1'], pdf: 'book.pdf', pdfPages: 0, likeness: null, range: null }
  const told = own => fileNotes([{ ...row, ...own }]).map(({ problem }) => problem)
  assert.deepEqual(told({}), ['no-range'])
  assert.deepEqual(told({ places: ['3–4'] }), ['unsure-range'])
  assert.deepEqual(told({ places: ['3–4', '9–10'] }), ['repeated-range'])
  assert.deepEqual(told({ range: '3', pdfPages: 1, likeness: 1, isOverlapping: true }), ['overlapping-range'])
  assert.deepEqual(told({ range: '3', pdfPages: 1, likeness: 0.1 }), ['wrong-range'])
})

test('one file taken with some pages of a PDF has its pages told by where they are in it', () => {
  const places = { files: [], pages: new Map(), whole: [3, 4, 5, 6] }
  assert.equal(nameFilePages('PDF 第 1、4 頁：晨霧', places), 'PDF 第 3、6 頁：晨霧')
  assert.equal(nameFilePages('PDF 第 1 頁：晨霧', { files: [], pages: new Map() }), 'PDF 第 1 頁：晨霧')
})

test('files go by their volumes, and those before and after the chapters stand there', () => {
  const sorted = names => inOrder(names.map(name => ({ name, pages: ['1', '2'] }))).map(({ name }) => name)
  assert.deepEqual(sorted(['山谷下冊', '山谷上冊', '山谷中冊']), ['山谷上冊', '山谷中冊', '山谷下冊'])
  assert.deepEqual(sorted(['山谷（下）', '山谷（上）']), ['山谷（上）', '山谷（下）'])
  assert.deepEqual(sorted(['後記', '附錄五', '附錄四', '第十一章', '第二章', '自序', '山谷_前言']), ['山谷_前言', '自序', '第二章', '第十一章', '附錄四', '附錄五', '後記'])
  // Numbers at the head go before all that a name says.
  assert.deepEqual(sorted(['03 附錄', '04 山谷', '01 後記', '02 序']), ['01 後記', '02 序', '03 附錄', '04 山谷'])
})

test('a name that only has cover within a word is of no cover', () => {
  const isCover = name => isCoverFile({ name: `${name}.indd`, count: 3, width: 420 }, 420)
  for (const name of ['03 Discovery', '03Recovery', 'undercover', 'Coverage', 'COVERED', 'Covert', 'Uncovered']) { assert.equal(isCover(name), false, name) }
  for (const name of ['cover_v2', 'BookCover', 'ValleyCover', 'back-cover', '01Jacket', 'CoverFinal', 'CoverTW', 'BookCoverTitle', 'CoverEdit', 'BookCoverEd2', 'CoverT1', 'coverv2', 'dustjacket', 'paperbackcover', 'COVER', '封面']) { assert.equal(isCover(name), true, name) }
})

test('pages missing after a file with a preface are told of', () => {
  const row = (name, pages) => ({ name, pages, pdf: `${name}.pdf`, pdfPages: pages.length, likeness: 1 })
  const numbers = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i))
  assert.deepEqual(problems([row('a', ['i', 'ii', 'iii', ...numbers(1, 10)]), row('b', numbers(15, 20))]).map(([problem]) => problem), ['pages-missing'])
  assert.deepEqual(problems([row('a', ['i', 'ii', 'iii']), row('b', numbers(5, 20))]), [])
})

test('a PDF that lacks pages is told of where it is known to have one page on each', () => {
  const told = isInSpreads => problems([{ name: 'a', pages: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'], pdf: 'a.pdf', pdfPages: 6, likeness: 1, isInSpreads }]).map(([problem]) => problem)
  assert.deepEqual([told(false), told(true), told(undefined)], [['fewer-pdf-pages'], [], []])
})
