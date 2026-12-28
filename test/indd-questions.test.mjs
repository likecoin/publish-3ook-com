import test from 'node:test'
import assert from 'node:assert/strict'

import { hasAuthors, isNavLevelUnsure, isOfVersions, isPublisherOf, isSameTitle, isTitleOf, isTitlePrinted, levelNotes, levelOfMost, navLevelWithin, outlineOfParts, partLines, suggestNavLevel, titleTextsOf, titlesToMove, withFound } from '../app/utils/inddQuestions.ts'

test('isSameTitle passes over spaces, punctuation and a subtitle that one of them lacks', () => {
  assert.ok(isSameTitle('甲乙丙', '《甲乙丙》'))
  assert.ok(isSameTitle('甲乙 丙！', '甲乙丙'))
  assert.ok(isSameTitle('甲乙丙', '甲乙丙：丁的故事'))
  assert.ok(isSameTitle('甲乙丙', '甲乙丙 丁的故事'))
  assert.ok(isSameTitle('甲乙丙——丁的故事', '甲乙丙'))
  assert.ok(isSameTitle('Ａ Book', 'a book'))
})

test('letters written in two ways are the same, and what was typed is not changed', () => {
  assert.ok(isSameTitle('貓在台北的線', '猫在臺北的綫'))
  assert.ok(isTitleOf('貓先生—小島的故事', '猫先生', '猫先生——小島的故事'))
  assert.ok(!isTitleOf('小島的故事', '猫先生', '猫先生——小島的故事'))
})

test('isTitleOf takes the title with its subtitle or without, and not the subtitle alone', () => {
  const of = typed => isTitleOf(typed, '甲乙丙', '甲乙丙──丁的故事（1945–1974）')
  assert.deepEqual(['甲乙丙', '甲乙丙──丁的故事（1945–1974）', '甲乙丙：丁的故事', '丁的故事（1945–1974）', '丁的故事', '甲乙丙：戊的故事'].map(of), [true, true, true, false, false, false])
})

test('isSameTitle tells other titles apart, one that begins alike among them', () => {
  assert.ok(!isSameTitle('甲乙', '甲乙丙'))
  assert.ok(!isSameTitle('丁的故事', '甲乙丙：丁的故事'))
  assert.ok(!isSameTitle('甲乙丙', '戊己庚'))
})

test('isPublisherOf takes a name of four Chinese letters or more without its kind of company, and no other part of it', () => {
  const of = typed => isPublisherOf(typed, '甲乙丙丁戊有限公司')
  assert.deepEqual(['甲乙丙丁戊有限公司', '甲乙丙丁戊', '甲乙 丙丁'].map(of), [true, true, false])
  assert.ok(isPublisherOf('甲乙丙丁', '甲乙丙丁（香港）文化事業有限公司'))
  assert.ok(isPublisherOf('甲乙丙丁出版', '甲乙丙丁出版社有限公司'))
  assert.ok(isPublisherOf('甲乙書局', '甲乙書局（香港）有限公司'))
  for (const body of ['甲乙丙大學', '甲乙研究院', '甲乙丙教會']) { assert.ok(!isPublisherOf(body, `${body}出版社`)) }
  assert.ok(!isPublisherOf('甲乙丙丁', '甲乙丙丁社'))
  assert.deepEqual(['', '甲乙丙', '乙丙丁戊', '甲乙丙丁戊文化', '甲乙AB'].map(of), [false, false, false, false, false])
  assert.ok(!isPublisherOf('Penguin', 'PenguinBooks'))
})

test('hasAuthors asks for every author in print, in any order', () => {
  assert.ok(hasAuthors('甲、乙', '乙／甲'))
  assert.ok(hasAuthors('甲、乙', '甲'))
  assert.ok(hasAuthors('John Smith', 'John  Smith'))
  assert.ok(!hasAuthors('甲', '甲、乙'))
  assert.ok(!hasAuthors('丙', '甲'))
  assert.ok(hasAuthors('甲乙', '甲乙 @ 《甲乙講古》'))
  assert.ok(!hasAuthors('甲乙', '甲乙丙'))
  assert.ok(!hasAuthors('', '甲乙'))
  assert.ok(!hasAuthors('John Smith', 'John Smith and Jane Doe'))
  assert.ok(!hasAuthors('甲乙', '甲乙 丙丁'))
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
  // One made text comes back as it was.
  assert.deepEqual(titlesToMove([row(1, 2, false), row(2, 2, false, false)], new Set([2])).map(({ index }) => index), [2])
})

test('outlineOfParts puts chapters under the title before them, without lower or unticked titles', () => {
  const parts = outlineOfParts([row(1, 1), row(2, 1), row(3, 2), row(4, 3), row(5, 2, false), row(6, 2), row(7, 1)])
  assert.deepEqual(parts.map(({ title, chapters }) => [title.index, chapters.map(({ index }) => index)]), [[1, []], [2, [3, 6]], [7, []]])
})

test('levelNotes tells of a level left empty and of a group no longer apart, for what was changed alone', () => {
  const group = (text, given, level) => ({ given, level, titles: [{ text }], listed: 0 })
  const groups = [group('部', 1, 1), group('章', 2, 3), group('節', 3, 3)]
  assert.deepEqual(groups.map(one => levelNotes(one, groups)), [{ missing: [], same: null }, { missing: [2], same: '節' }, { missing: [], same: null }])
  const without = [group('部', 1, 1), group('章', 2, 0), group('節', 3, 3)]
  assert.deepEqual(levelNotes(without[1], without), { missing: [2], same: null })
  const topless = [group('部', 1, 2), group('章', 2, 2), group('節', 3, 3)]
  assert.deepEqual(levelNotes(topless[0], topless), { missing: [1], same: '章' })
  // A level the book never had is nobody's doing.
  const given = [group('部', 1, 1), group('節', 3, 3), group('項', 4, 3)]
  assert.deepEqual(levelNotes(given[2], given), { missing: [], same: '節' })
})

test('partLines lets only the last chapter of the last part go, and what follows it in', () => {
  const lines = parts => partLines(outlineOfParts(parts), new Set([1, 4])).flatMap(({ title, move }) => move ? [[title.index, move]] : [])
  const before = [row(0, 1), row(1, 1), row(2, 2), row(3, 2), row(4, 1), row(5, 2), row(6, 2), row(7, 1), row(8, 1)]
  assert.deepEqual(lines(before), [[6, 'h1'], [7, 'h2']])
  assert.deepEqual(lines(before.map(one => one.index === 6 ? row(6, 1) : one)), [[5, 'h1'], [6, 'h2']])
  // A part with its only chapter gone can have it back.
  assert.deepEqual(lines(before.map(one => one.index > 4 ? row(one.index, 1) : one)), [[5, 'h2']])
})

test('withFound puts a title found later with those set alike, and leaves out one like none', () => {
  const infos = [18, 14, 10, 14, 18, 12].map(fontSizePt => ({ styleName: '', fontSizePt, bold: false, centered: false }))
  const groups = [{ level: 1, own: [0] }, { level: 2, own: [1] }]
  const found = [0, 3, 4, 5, 9].map(index => ({ index, level: 1 }))
  assert.deepEqual(withFound(groups, found, infos).map(({ own }) => own), [[0, 4], [1, 3]])
  // Of two set alike, the one of its level.
  assert.deepEqual(withFound([{ level: 1, own: [0] }, { level: 2, own: [4] }], [{ index: 6, level: 2 }], [...infos, infos[0]]).map(({ own }) => own), [[0], [4, 6]])
  assert.deepEqual(withFound([{ level: 1, own: [0], isSection: true }], [{ index: 6, level: 1 }], [...infos, infos[0]]).map(({ own }) => own), [[0]])
  assert.deepEqual(withFound([], found, []), [])
})

const texts = (own, near = own, isSure = true) => ({ own, near, isSure })

test('isTitlePrinted looks for a title on each page, with or without its subtitle', () => {
  assert.equal(isTitlePrinted('甲乙丙：丁的故事', texts(['甲乙丙丁的故事戊著'])), true)
  assert.equal(isTitlePrinted('甲乙丙——丁的故事', texts(['', '甲乙　丙'])), true)
  assert.equal(isTitlePrinted('甲乙丙――丁的故事', texts(['甲乙丙'])), true)
  assert.equal(isTitlePrinted('《甲乙丙》：丁的故事', texts(['甲乙丙'])), true)
  assert.equal(isTitlePrinted('甲乙丁', texts(['甲乙丙'])), false)
})

test('isTitlePrinted does not take a word or two of a title for it', () => {
  assert.equal(isTitlePrinted('The Great Gatsby', texts(['All rights reserved by the publisher'])), null)
  assert.equal(isTitlePrinted('甲乙 掌故', texts(['甲乙中環某街一號'])), null)
  assert.equal(isTitlePrinted('甲', texts(['甲乙'])), null)
  assert.equal(isTitlePrinted('', texts(['甲乙'])), null)
})

test('isTitlePrinted knows a short title only by a line of its own', () => {
  assert.equal(isTitlePrinted('甲乙', texts(['甲乙丙丁'])), null)
  assert.equal(isTitlePrinted('甲乙', texts(['香港甲乙出版社'])), null)
  assert.equal(isTitlePrinted('甲乙丙：錯題', texts(['甲乙丙丁的故事'])), null)
  assert.equal(isTitlePrinted('甲乙丙丁', texts(['某某著\n甲乙\n丙丁\n出版社'])), true)
})

test('isTitlePrinted looks for Latin titles by their words', () => {
  assert.equal(isTitlePrinted('Wrong Book', texts(['The Great Gatsby by F Scott Fitzgerald rowing'])), false)
  assert.equal(isTitlePrinted('The Great Gatsby', texts(['The Great Gatsby\nF Scott Fitzgerald'])), true)
})

test('isTitlePrinted says that a title is missing only where that is sure', () => {
  assert.equal(isTitlePrinted('甲乙丙', texts(['丁著'], ['丁著'], false)), null)
  assert.equal(isTitlePrinted('甲乙丙', texts(['甲乙丙'], [], false)), true)
  // A short main title alone, letters stored out of order, and a page after one that seems to have a title.
  assert.equal(isTitlePrinted('活著：副題', texts(['活著'])), null)
  assert.equal(isTitlePrinted('甲乙丙 丁戊', texts(['甲乙丙'])), null)
  assert.equal(isTitlePrinted('山海之間', texts(['山間海之'])), null)
  assert.equal(isTitlePrinted('甲乙丙', texts(['丁著'], ['丁著', '甲乙丙'])), null)
})

test('titleTextsOf takes the short pages before the first title and the imprint, and is sure where nothing there is drawn', () => {
  const page = (text, more = {}) => ({ letters: text, text, isContents: false, isImprint: false, hasArt: false, ...more })
  const [title, blank, contents, chapter, imprint] = [page('書名', { letters: '名' }), page(''), page('目錄', { isContents: true }), page('第一章'), page('版權', { isImprint: true })]
  const found = titleTextsOf([title, blank, contents, chapter, imprint], 3)
  assert.deepEqual(found.own, ['名', '書名', '版權', '版權'])
  assert.ok(found.near.includes('第一章'))
  assert.equal(found.isSure, true)
  const isSure = (pages, first) => titleTextsOf(pages, first).isSure
  assert.equal(isSure([title, chapter, imprint], null), false)
  assert.equal(isSure([title, chapter], 1), false)
  assert.equal(isSure([blank, chapter, imprint], 1), false)
  assert.equal(isSure([{ ...title, hasArt: true }, chapter, imprint], 1), false)
  assert.equal(isSure([title, page('長'.repeat(400)), chapter, imprint], 2), false)
  assert.equal(isSure([title, page('版'.repeat(400), { isImprint: true }), chapter], 2), true)
})

test('a name in English that is typed in part is not the same', () => {
  assert.equal(isSameTitle('The', 'The Great Valley'), false)
  assert.equal(isPublisherOf('Valley', 'Valley Books'), false)
  for (const name of ['Valley Books Ltd', 'Valley Books Co., Ltd.', 'Valley Books, Inc.']) { assert.ok(isPublisherOf('Valley Books', name) && isPublisherOf(name, 'Valley Books'), name) }
  assert.equal(isPublisherOf('Valley Books Ltd', 'Valley Books Inc'), false)
  assert.equal(isPublisherOf('Val', 'Valco'), false)
  assert.equal(isSameTitle('The Great Valley', 'The Great Valley: A Story'), true)
  assert.equal(isSameTitle('The Great Valley', 'The Great Valley - A Story'), true)
})

test('hasAuthors takes authors joined by a word as those joined by a sign', () => {
  assert.equal(hasAuthors('Jane Doe and John Roe', 'Jane Doe, John Roe'), true)
  assert.equal(hasAuthors('Jane Doe, John Roe', 'Jane Doe and John Roe'), true)
  assert.equal(hasAuthors('山田與林木', '山田、林木'), true)
  assert.equal(hasAuthors('山田、林木', '山田和林木'), true)
  assert.equal(hasAuthors('和田', '和田'), true)
  assert.equal(hasAuthors('山田', '山田與林木'), false)
})
