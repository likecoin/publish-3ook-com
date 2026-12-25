import test from 'node:test'
import assert from 'node:assert/strict'

import { applyUserEdits, cleanMeta, detectStructure, isPdfRefused, outlineFromLabels } from '../app/utils/docxToEpub.ts'
import { confirmedTitles, isPdfFileName, isSpoken, keptEdits, possibleTitles, reviewTitles } from '../app/utils/inddToEpub.ts'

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

// A reply as AI has been seen to give it, taking a line of dialogue for a title.
const SAID = '「殺人是一門藝術。」'
const review = async (lines, isTrusted, reply) => {
  const paragraphs = lines.map(([text, headingLevel = 0], index) => ({ index, text, headingLevel, inTable: false, fontSizePt: 10, bold: false, centered: false, pageBreakBefore: headingLevel > 0, styleName: '' }))
  const { labels } = await detectStructure([paragraphs], async () => ({ labels: reply }))
  const { candidates, labels: settled } = reviewTitles(paragraphs, labels, isTrusted)
  const outline = edits => outlineFromLabels(paragraphs, applyUserEdits(settled, edits)).map(({ text }) => text)
  return { ticked: candidates.filter(row => row.isHeading).map(({ text }) => text), listed: candidates.map(({ text }) => text), outline }
}

test('what AI adds to a full run of chapters is only suggested, a line of dialogue among it', async () => {
  const lines = [['一', 1], ['正文。'], ['二', 1], [SAID], ['木橋'], ['三', 1]]
  const got = await review(lines, true, [{ index: 0, role: 'h1' }, { index: 2, role: 'body' }, { index: 3, role: 'h2' }, { index: 4, role: 'h2' }])
  assert.deepEqual(got.ticked, ['一', '二', '三'])
  assert.deepEqual(got.outline(new Map()), ['一', '二', '三'])
  assert.deepEqual(got.listed, ['一', '二', SAID, '木橋', '三'])
  // Whoever makes the book may still have it.
  assert.deepEqual(got.outline(new Map([[4, 'h2']])), ['一', '二', '木橋', '三'])
})

test('in a book without numbered chapters AI titles start ticked, but never a sentence', async () => {
  const lines = [['山谷'], ['正文。'], [SAID], ['誰在敲鐘？'], ['第一章　誰在敲鐘？'], ['鐘聲'], ['為甚麼？', 1]]
  const got = await review(lines, false, [0, 2, 3, 4, 5].map(index => ({ index, role: 'h1' })))
  assert.deepEqual(got.ticked, ['山谷', '第一章　誰在敲鐘？', '鐘聲', '為甚麼？'])
  assert.deepEqual(got.outline(new Map()), got.ticked)
  assert.equal(got.listed.length, 6)
  assert.ok(got.outline(new Map([[3, 'h1']])).includes('誰在敲鐘？'))
})

test('a numbered chapter starts ticked however its name reads, whether the numbers or AI told of it', async () => {
  const lines = [['山谷：第一章：晨霧'], ['正文。'], ['山谷：第二章：誰在敲鐘？'], ['正文。'], ['山谷：第三章：細雨']]
  for (const reply of [[], [0, 2, 4].map(index => ({ index, role: 'h1' }))]) {
    assert.deepEqual((await review(lines, false, reply)).ticked, [0, 2, 4].map(index => lines[index][0]))
  }
})

test('a number before a name tells a title, and not a sentence that happens to open with one', async () => {
  const lines = [['一、山谷'], ['二、誰在敲鐘？'], ['四、細雨'], ['第一回見面是甚麼時候？']]
  assert.deepEqual((await review(lines, false, lines.map((_, index) => ({ index, role: 'h1' })))).ticked, ['一、山谷', '二、誰在敲鐘？', '四、細雨'])
})

test('isSpoken tells sentences and quotations from titles', () => {
  for (const text of [SAID, '殺人是一門藝術。', '「走吧！」', '真的嗎?', '「山谷」', '“The valley”', '‘Come in’', '「走吧」「好」', '「他說「好」」', 'He never came back.']) { assert.equal(isSpoken(text), true, text) }
  for (const text of ['山谷', '「山谷」與「鐘聲」', '《山谷》', '如果⋯⋯', '一', 'Martin Luther King Jr.', 'The End.', 'Chapter 1']) { assert.equal(isSpoken(text), false, text) }
})

test('keptEdits keeps what was turned down by hand for when AI names it again', () => {
  const edits = new Map([[0, 'h1'], [1, 'h1'], [2, 'body'], [3, 'body']])
  assert.deepEqual([...keptEdits(edits, new Set([0, 1, 2]), [{ index: 0 }])], [[0, 'h1'], [2, 'body']])
})

test('isPdfRefused tells a bad PDF from what else can fail on the way', () => {
  const named = name => Object.assign(new Error('x'), { name })
  assert.deepEqual(['PasswordException', 'InvalidPDFException', 'UnknownErrorException'].map(name => isPdfRefused(named(name))), [true, true, true])
  assert.deepEqual([new TypeError('Failed to fetch'), new RangeError('allocation failed'), undefined].map(isPdfRefused), [false, false, false])
})

test('cleanMeta drops the fields left empty', () => {
  assert.deepEqual(cleanMeta({ title: ' 書 ', author: '甲', publisher: ' ', tags: ['a'] }), { title: '書', author: '甲', tags: ['a'] })
})
