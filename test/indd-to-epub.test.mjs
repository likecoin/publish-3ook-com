import test from 'node:test'
import assert from 'node:assert/strict'

import { joinedTitle } from '@likecoin/docx-to-epub/idml'

import { isPdfFileName, labelsForHalves, possibleTitles, titleParagraphs } from '../app/utils/inddToEpub.ts'

const infos = ['目錄', '一 7', '一', '山谷', '正文'].map((text, index) => ({ index, text }))

test('titleParagraphs leaves out the printed contents and joins a title set in two', () => {
  const found = titleParagraphs({ infos, contents: new Set([0, 1]), joined: new Map([[2, 3]]) }, joinedTitle)
  assert.deepEqual(found.map(({ index, text }) => [index, text]), [[2, '一\u3000山谷'], [4, '正文']])
})

test('isPdfFileName goes by the extension, whatever its case', () => {
  assert.equal(isPdfFileName('book.PDF'), true)
  assert.equal(isPdfFileName('book.pdf.zip'), false)
})

test('possibleTitles lists short lines in larger print that are no titles yet, unticked', () => {
  const para = (index, text, fontSizePt, extra = {}) => ({ index, text, fontSizePt, inTable: false, ...extra })
  const paragraphs = [para(0, '第一章', 20), para(1, '正文'.repeat(50), 10), para(2, '解說', 14), para(3, '大字'.repeat(40), 14), para(4, '格', 14, { inTable: true })]
  assert.deepEqual(possibleTitles(paragraphs, [{ index: 0 }]).map(({ index, isHeading }) => [index, isHeading]), [[2, false]])
})

test('labelsForHalves settles both halves of a title set in two', () => {
  assert.deepEqual(
    labelsForHalves([{ index: 2, role: 'body' }, { index: 5, role: 'h2' }], new Map([[2, 3]])),
    [{ index: 2, role: 'body' }, { index: 3, role: 'body' }, { index: 5, role: 'h2' }],
  )
})
