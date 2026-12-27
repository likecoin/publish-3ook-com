import test from 'node:test'
import assert from 'node:assert/strict'

import { hasAuthors, isNavLevelUnsure, isOfVersions, isSameTitle, suggestNavLevel } from '../app/utils/inddQuestions.ts'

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
  const rows = (...levels) => levels.map(level => ({ level, checked: true }))
  assert.equal(isNavLevelUnsure(null, rows(1, 2, 3)), true)
  assert.equal(isNavLevelUnsure(null, rows(1, 2)), false)
  assert.equal(isNavLevelUnsure(1, rows(1, 2, 3)), false)
  assert.equal(isNavLevelUnsure(null, [{ level: 3, checked: false }]), false)
})

test('isOfVersions knows the reports of files that differ', () => {
  assert.deepEqual(['versions-differ', 'pdf-differs', 'note-mismatch'].map(code => isOfVersions({ code })), [true, true, false])
})
