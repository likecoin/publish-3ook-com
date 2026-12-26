import test from 'node:test'
import assert from 'node:assert/strict'

import { leftOutItems, pageList } from '../app/utils/inddLeftOut.ts'
import { nameItemPages } from '../app/utils/inddFiles.ts'
import { inEnglish } from '../app/utils/inddReportEnglish.ts'

const NONE = { files: [], pages: [], unsurePages: [], textPages: [], hasCover: true }
const file = (name, more) => ({ name, pages: 44, isCover: false, isNotFound: false, ...more })

test('pages in a row are told as one', () => {
  assert.equal(pageList([1, 2, 3, 7, 9, 10]), '1–3、7、9–10')
})

test('files left out are to be confirmed, each with why', () => {
  assert.deepEqual(leftOutItems(NONE), [])
  const [item] = leftOutItems({ ...NONE, files: [file('04 a.indd', { isNotFound: true }), file('05.indd', { pages: 1 })] })
  assert.equal(item.level, 'yellow')
  assert.equal(item.message, '有 2 份 InDesign 檔沒有放入電子書，這些檔案的內容都不在書中。請確認是否不需要')
  assert.equal(item.detail, '04 a.indd（在 PDF 找不到，共 44 頁）\n05.indd（你選擇不放入，共 1 頁）')
  assert.match(inEnglish(item).message, /^2 InDesign files were left out/)
  assert.equal(inEnglish(item).detail, '04 a.indd (not found in the PDF, 44 pages)\n05.indd (you left it out, 1 page)')
  assert.match(inEnglish(leftOutItems({ ...NONE, files: [file('05.indd')] })[0]).message, /^1 InDesign file was left out, so none of its/)
})

test('pages of no file are to be confirmed only where they have text', () => {
  const [plain] = leftOutItems({ ...NONE, pages: [1, 2, 9] })
  assert.equal(plain.level, 'green')
  assert.equal(plain.message, '全書 PDF 有 3 頁不屬於任何 InDesign 檔，內容沒有放入電子書')
  assert.equal(inEnglish(plain).detail, 'Pages 1–2, 9 of the whole PDF')
  const [text] = leftOutItems({ ...NONE, pages: [1, 9, 10], textPages: [9, 10] })
  assert.equal(text.level, 'yellow')
  assert.match(text.message, /電子書。其中第 9–10 頁有正文，可能欠了一份 InDesign 檔$/)
  assert.match(inEnglish(text).message, /^3 pages of the PDF belong .*\. Pages 9–10 have text, so an InDesign file may be missing$/)
  const [one] = leftOutItems({ ...NONE, pages: [9], textPages: [9] })
  assert.match(inEnglish(one).message, /^1 page of the PDF belongs .*\. Page 9 has text/)
  assert.equal(inEnglish(one).detail, 'Page 9 of the whole PDF')
  // These numbers are of the whole PDF, not of the files' pages.
  assert.equal(nameItemPages(one, { files: ['02'], pages: new Map([[9, { file: '02', page: '5' }]]) }).detail, '全書 PDF 的第 9 頁')
})

test('a cover is told of by its name, and the image only where there is one', () => {
  const files = [file('00 Cover.indd', { isCover: true })]
  const [item] = leftOutItems({ ...NONE, files })
  assert.equal(item.level, 'green')
  assert.equal(item.message, '00 Cover.indd 似是封面，沒有放入正文；封面使用你上載的圖片')
  assert.equal(inEnglish(item).message, '00 Cover.indd looks like the cover, so it is not in the text; the cover is the image you uploaded')
  const [without] = leftOutItems({ ...NONE, files, hasCover: false })
  assert.equal(without.message, '00 Cover.indd 似是封面，沒有放入正文')
  assert.equal(inEnglish(without).message, '00 Cover.indd looks like the cover, so it is not in the text')
})

test('pages of the PDF that could not be matched are told of on their own', () => {
  const [item, ...others] = leftOutItems({ ...NONE, unsurePages: [5, 6] })
  assert.deepEqual([item.level, item.code, item.detail, others.length], ['yellow', 'pdf-pages-unsure', '全書 PDF 的第 5–6 頁', 0])
  assert.match(inEnglish(item).message, /^2 pages of the PDF could not/)
  assert.equal(inEnglish(item).detail, 'Pages 5–6 of the whole PDF')
})
