import test from 'node:test'
import assert from 'node:assert/strict'

import { cleanMeta, isPdfRefused } from '../app/utils/docxToEpub.ts'
import { confirmedTitles, isPdfFileName, possibleTitles } from '../app/utils/inddToEpub.ts'

test('isPdfFileName goes by the extension, whatever its case', () => {
  assert.equal(isPdfFileName('book.PDF'), true)
  assert.equal(isPdfFileName('book.pdf.zip'), false)
})

test('possibleTitles lists short lines in larger print that are no titles yet, unticked', () => {
  const para = (index, text, fontSizePt, extra = {}) => ({ index, text, fontSizePt, inTable: false, ...extra })
  const paragraphs = [para(0, '第一章', 20), para(1, '正文'.repeat(50), 10), para(2, '解說', 14), para(3, '大字'.repeat(40), 14), para(4, '格', 14, { inTable: true })]
  assert.deepEqual(possibleTitles(paragraphs, [{ index: 0 }]).map(({ index, isHeading }) => [index, isHeading]), [[2, false]])
})

test('confirmedTitles keeps what was ticked by hand and AI names no longer', () => {
  const row = (index, checked) => ({ index, text: `第${index}行`, level: 2, source: 'ai', isHeading: true, checked })
  const rows = [row(0, true), row(1, true), row(2, false), row(3, true)]
  assert.deepEqual(confirmedTitles(rows, new Set([0, 1, 2]), [{ index: 0 }]), [{ index: 1, text: '第1行', level: 2, source: 'ai', isHeading: true }])
})

test('isPdfRefused tells a bad PDF from what else can fail on the way', () => {
  const named = name => Object.assign(new Error('x'), { name })
  assert.deepEqual(['PasswordException', 'InvalidPDFException', 'UnknownErrorException'].map(name => isPdfRefused(named(name))), [true, true, true])
  assert.deepEqual([new TypeError('Failed to fetch'), new RangeError('allocation failed'), undefined].map(isPdfRefused), [false, false, false])
})

test('cleanMeta drops the fields left empty', () => {
  assert.deepEqual(cleanMeta({ title: ' 書 ', author: '甲', publisher: ' ', tags: ['a'] }), { title: '書', author: '甲', tags: ['a'] })
})
