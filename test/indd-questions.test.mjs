import test from 'node:test'
import assert from 'node:assert/strict'

import { contentsTeller, hasAuthors, isNavLevelUnsure, isOfVersions, isSameTitle, levelOfMost, navLevelWithin, outlineOfParts, printedLevelNow, suggestNavLevel, titlesToMove } from '../app/utils/inddQuestions.ts'

test('isSameTitle passes over spaces, punctuation and a subtitle that one of them lacks', () => {
  assert.ok(isSameTitle('甲乙丙', '《甲乙丙》'))
  assert.ok(isSameTitle('甲乙 丙！', '甲乙丙'))
  assert.ok(isSameTitle('甲乙丙', '甲乙丙：丁的故事'))
  assert.ok(isSameTitle('甲乙丙', '甲乙丙 丁的故事'))
  assert.ok(isSameTitle('甲乙丙——丁的故事', '甲乙丙'))
  assert.ok(isSameTitle('Ａ Book', 'a book'))
})

test('isSameTitle tells other titles apart, one that begins alike among them', () => {
  assert.ok(!isSameTitle('甲乙', '甲乙丙'))
  assert.ok(!isSameTitle('丁的故事', '甲乙丙：丁的故事'))
  assert.ok(!isSameTitle('甲乙丙', '戊己庚'))
})

test('hasAuthors asks for every author in print, in any order', () => {
  assert.ok(hasAuthors('甲、乙', '乙／甲'))
  assert.ok(hasAuthors('甲、乙', '甲'))
  assert.ok(hasAuthors('John Smith', 'John  Smith'))
  assert.ok(!hasAuthors('甲', '甲、乙'))
  assert.ok(!hasAuthors('丙', '甲'))
})

test('the contents go as deep as in print, or two levels, which is unsure only where it leaves titles out', () => {
  assert.deepEqual([3, null, undefined].map(suggestNavLevel), [3, 2, 2])
  assert.equal(isNavLevelUnsure(null, [1, 2, 3]), true)
  assert.equal(isNavLevelUnsure(null, [1, 2]), false)
  assert.equal(isNavLevelUnsure(1, [1, 2, 3]), false)
})

test('isOfVersions knows the reports of files that differ', () => {
  assert.deepEqual(['versions-differ', 'pdf-differs', 'note-mismatch'].map(code => isOfVersions({ code })), [true, true, false])
})

test('navLevelWithin keeps to levels that have titles, and never empties the contents', () => {
  assert.equal(navLevelWithin(2, [1, 2, 3]), 2)
  assert.equal(navLevelWithin(2, [1, 3]), 1)
  assert.equal(navLevelWithin(2, [3]), 3)
  assert.equal(navLevelWithin(1, [2, 3]), 2)
  assert.equal(navLevelWithin(2, []), 2)
})

const row = (index, level, checked = true, isHeading = true) => ({ index, text: `題${index}`, level, checked, isHeading })

test('a group has the level of most of its ticked titles, and moves without those unticked alone', () => {
  assert.equal(levelOfMost([row(1, 2), row(2, 2), row(3, 1), row(4, 3, false)]), 2)
  assert.equal(levelOfMost([row(1, 2, false)]), 0)
  assert.deepEqual(titlesToMove([row(1, 2), row(2, 2, false)]).map(({ index }) => index), [1])
  assert.deepEqual(titlesToMove([row(1, 2, false), row(2, 2, false, false)]).map(({ index }) => index), [1])
})

test('contentsTeller finds long titles anywhere in the contents, and short ones only as a whole entry', () => {
  const isListed = contentsTeller(['第一章', '山谷裏的人 …… 12', '序 3', '海邊'])
  assert.ok(isListed('第一章　山谷裏的人'))
  assert.ok(isListed('序'))
  assert.ok(!isListed('山谷'))
  assert.ok(!isListed('山谷外的人'))
  assert.ok(!isListed(''))
})

test('printedLevelNow follows the titles the contents lists to their new level', () => {
  const group = (given, level, listed = 5) => ({ given, level, count: 5, listed })
  assert.equal(printedLevelNow(2, [group(1, 1), group(2, 2), group(3, 3, 0)]), 2)
  assert.equal(printedLevelNow(2, [group(1, 1), group(2, 3), group(2, 4, 0)]), 3)
  assert.equal(printedLevelNow(2, [group(1, 1), group(2, 0)]), 1)
  assert.equal(printedLevelNow(null, [group(1, 2)]), null)
})

test('outlineOfParts puts chapters under the title before them, without lower or unticked titles', () => {
  const parts = outlineOfParts([row(1, 1), row(2, 1), row(3, 2), row(4, 3), row(5, 2, false), row(6, 2), row(7, 1)])
  assert.deepEqual(parts.map(({ title, chapters }) => [title.index, chapters.map(({ index }) => index)]), [[1, []], [2, [3, 6]], [7, []]])
})
