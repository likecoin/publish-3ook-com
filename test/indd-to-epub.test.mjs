import test from 'node:test'
import assert from 'node:assert/strict'

import { joinedTitle } from '@likecoin/docx-to-epub/idml'

import { isPdfFileName, titleParagraphs } from '../app/utils/inddToEpub.ts'

const infos = ['目錄', '一 7', '一', '山谷', '正文'].map((text, index) => ({ index, text }))

test('titleParagraphs leaves out the printed contents and joins a title set in two', () => {
  const found = titleParagraphs({ infos, contents: new Set([0, 1]), joined: new Map([[2, 3]]) }, joinedTitle)
  assert.deepEqual(found.map(({ index, text }) => [index, text]), [[2, '一\u3000山谷'], [4, '正文']])
})

test('isPdfFileName goes by the extension, whatever its case', () => {
  assert.equal(isPdfFileName('book.PDF'), true)
  assert.equal(isPdfFileName('book.pdf.zip'), false)
})
