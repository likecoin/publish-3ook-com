import test from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'

import { alignPages, findRanges, idmlText, isBlankImage, isInRow, isInSpreads, isScan, overlapping, pageGaps, pageLines, sparePages, spreadCount, usualWidth, widthOf, withBlanks } from '../app/utils/inddRanges.ts'

// Made-up text: each page is a run of characters of its own.
const words = (seed, length = 120) => Array.from({ length }, (_, i) => String.fromCodePoint(0x4E00 + (seed * 7919 + i * i * 31 + i * 17 * seed) % 20000)).join('')
const page = (text, ...numbers) => [{ text, isEdge: false }, ...numbers.map(text => ({ text, isEdge: true }))]
const BLANK = []

/** A file of pages from number `first`; the page at each of `plain` has no text and no number. */
function fileOf(seed, first, count, plain = []) {
  const pages = Array.from({ length: count }, (_, i) => String(first + i))
  const texts = pages.map((_, i) => plain.includes(i) ? '' : words(seed * 100 + i))
  return { file: { pages, texts }, printed: pages.map((number, i) => plain.includes(i) ? BLANK : page(texts[i], number)) }
}
const A = fileOf(1, 1, 8, [7])
const B = fileOf(2, 9, 6, [0, 5])
const C = fileOf(3, 15, 5, [0])
const FILES = [A, B, C].map(({ file }) => file)
const spans = ({ ranges }) => ranges.map(range => range && [range.from, range.to])
const without = (all, at) => all.filter((_, i) => i !== at)

test('each file is found, with the empty pages between two by the numbers beside them', () => {
  const printed = [...A.printed, ...B.printed, ...C.printed]
  assert.deepEqual(spans(findRanges(FILES, printed)), [[1, 8], [9, 14], [15, 19]])
  assert.deepEqual(sparePages(findRanges(FILES, printed).ranges, printed.length), [])
})

test('files in another order are found where they are', () => {
  assert.deepEqual(spans(findRanges(FILES, [...B.printed, ...A.printed, ...C.printed])), [[7, 14], [1, 6], [15, 19]])
})

test('a page missing at an edge, or one put in, leaves the pages there to be given', () => {
  const missing = [...A.printed, ...without(B.printed, 0), ...C.printed]
  const { ranges } = findRanges(FILES, missing)
  assert.deepEqual(spans({ ranges }), [[1, 7], [9, 13], [14, 18]])
  assert.deepEqual(sparePages(ranges, missing.length), [{ from: 8, to: 8, kind: 'between' }])
  const added = [...A.printed, page('彩頁'), ...B.printed, ...C.printed]
  assert.deepEqual(sparePages(findRanges(FILES, added).ranges, added.length), [{ from: 8, to: 10, kind: 'between' }])
})

test('empty pages go to the file before, but not from one that may open the next', () => {
  const ranges = [{ from: 1, to: 7 }, { from: 11, to: 14 }]
  assert.deepEqual(withBlanks(ranges, 16, new Set([8, 9, 10, 15])), [{ from: 1, to: 10 }, { from: 11, to: 14 }])
  assert.deepEqual(withBlanks(ranges, 16, new Set([8, 10])), [{ from: 1, to: 8 }, { from: 11, to: 14 }])
})

test('a page missing within a file leaves it shorter and the rest where they are, and is told', () => {
  const printed = [...A.printed, ...without(B.printed, 3), ...C.printed]
  const { ranges } = findRanges(FILES, printed)
  assert.deepEqual(spans({ ranges }), [[1, 8], [9, 13], [14, 18]])
  assert.deepEqual(pageGaps(ranges[1], FILES[1], printed), [{ pages: ['12'], count: 1 }])
  assert.deepEqual(pageGaps(ranges[0], FILES[0], printed), [])
})

test('colour plates put in within a file are told, and the files after are found', () => {
  const plates = [page('圖一'), page('圖二')]
  const printed = [...A.printed.slice(0, 4), ...plates, ...A.printed.slice(4), ...B.printed, ...C.printed]
  const { ranges } = findRanges(FILES, printed)
  assert.deepEqual(spans({ ranges }), [[1, 10], [11, 16], [17, 21]])
  assert.deepEqual(pageGaps(ranges[0], FILES[0], printed), [])
})

test('a part title without a number goes to the file it opens', () => {
  const printed = [...A.printed, page('第二部'), ...B.printed.slice(1), ...C.printed]
  assert.deepEqual(spans(findRanges(FILES, printed)), [[1, 8], [9, 14], [15, 19]])
})

test('running heads and the names of files on every page say nothing of whose it is', () => {
  const heads = (printed, name) => printed.map((lines, i) => [...lines, { text: `${name} 內文排版完成檔案最後修訂版本 ${i} 2020/1/1 下午 10:07`, isEdge: true }, { text: '一本書的名字印在每頁的上方作為書眉一本書的名字印在每頁的上方作為書眉一本書的名字', isEdge: true }])
  const printed = heads([...A.printed, ...B.printed, ...C.printed], '01.indd')
  const withHead = FILES.map((file, i) => i ? file : { ...file, texts: [...file.texts, '一本書的名字印在每頁的上方作為書眉一本書的名字印在每頁的上方作為書眉一本書的名字'] })
  assert.deepEqual(spans(findRanges(withHead, printed)), [[1, 8], [9, 14], [15, 19]])
})

test('covers and pages after the last file are of none', () => {
  const printed = [page(words(999)), BLANK, ...A.printed, ...B.printed, ...C.printed, BLANK]
  const { ranges } = findRanges(FILES, printed)
  assert.deepEqual(spans({ ranges }), [[3, 10], [11, 16], [17, 21]])
  assert.deepEqual(sparePages(ranges, printed.length), [{ from: 1, to: 2, kind: 'outside' }, { from: 22, to: 22, kind: 'outside' }])
})

test('a file that is not there, or there twice, is given no pages', () => {
  assert.deepEqual(spans(findRanges(FILES, [...A.printed, ...C.printed])), [[1, 8], null, [9, 13]])
  const twice = findRanges(FILES, [...A.printed, ...B.printed, ...C.printed, ...B.printed])
  assert.deepEqual(spans(twice), [[1, 8], null, [15, 19]])
  assert.equal(twice.places[1].length, 2)
})

test('pages that two files have alike are given to neither', () => {
  // The same glossary is the whole of D, and the end of A.
  const glossary = fileOf(8, 9, 4)
  const long = { file: { pages: [...A.file.pages, ...glossary.file.pages], texts: [...A.file.texts, ...glossary.file.texts] } }
  const printed = [...A.printed, ...glossary.printed, ...glossary.printed]
  const found = findRanges([long.file, glossary.file], printed)
  assert.equal(found.ranges[1], null)
  assert.ok(sparePages(found.ranges, printed.length).length)
  assert.deepEqual(spans(findRanges([glossary.file, glossary.file], [...glossary.printed, ...glossary.printed])), [null, null])
})

test('pages alike within a file that is then too long are not taken as its own', () => {
  const shared = fileOf(8, 1, 4)
  const own = { pages: A.file.pages, texts: [...A.file.texts, ...shared.file.texts] }
  const printed = [...A.printed.slice(0, 4), ...shared.printed, ...A.printed.slice(4)]
  assert.deepEqual(spans(findRanges([own, shared.file], printed)), [null, null])
})

test('numbers within the text do not pass for those of the pages', () => {
  const printed = [...A.printed, ...B.printed, ...C.printed]
  printed[9] = page(printed[9][0].text, '12', '10')
  printed[6] = page(printed[6][0].text, '3')
  assert.deepEqual(spans(findRanges(FILES, printed)), [[1, 8], [9, 14], [15, 19]])
})

test('chapters that each begin at 1, and roman numbers', () => {
  const [one, two] = [fileOf(4, 1, 6, [5]), fileOf(5, 1, 6, [0])]
  assert.deepEqual(spans(findRanges([two.file, one.file], [...one.printed, ...two.printed])), [[7, 12], [1, 6]])
  const front = fileOf(6, 1, 4, [3])
  const roman = ['i', 'ii', 'iii', 'iv']
  const printed = [...front.printed.map((lines, i) => lines.length ? page(lines[0].text, roman[i]) : lines), ...two.printed]
  assert.deepEqual(spans(findRanges([{ ...front.file, pages: ['I', 'II', 'III', 'IV'] }, two.file], printed)), [[1, 4], [5, 10]])
})

test('ranges that share pages, and PDFs of spreads, are told', () => {
  assert.deepEqual(overlapping([{ from: 1, to: 5 }, { from: 5, to: 8 }, null, { from: 9, to: 9 }]), [0, 1])
  assert.equal(isInSpreads([148, 296, 296, 296], 148), true)
  assert.equal(isInSpreads([450, 148, 148, 154], 148), false)
})

test('the lines of a page, and a PDF without text', () => {
  const item = (str, x, y, width = 20) => ({ str, width, transform: [10, 0, 0, 10, x, y] })
  const lines = pageLines({ view: [0, 0, 400, 600], items: [item('正文', 100, 300), item('第二', 120, 300.4), item('書名', 200, 20), item('48', 40, 20), item('9', 60, 20, 5)] })
  assert.deepEqual(lines, [{ text: '正文第二', isEdge: false }, { text: '書名 489', isEdge: true }])
  const texts = FILES.flatMap(file => file.texts)
  assert.equal(isScan([...A.printed, ...B.printed, ...C.printed], texts), false)
  assert.equal(isScan(A.printed.map(() => page('', '1')), texts), true)
  // A book of pictures has all of its few words.
  assert.equal(isScan([A.printed[0], ...Array.from({ length: 20 }, () => page('', '1'))], [A.printed[0].map(({ text }) => text).join('')]), false)
})

test('the text of an IDML, story by story', async () => {
  const zip = new JSZip()
  zip.file('Stories/Story_a.xml', '<Content>甲乙</Content><Br/><Content>丙&amp;丁</Content>')
  zip.file('Stories/Story_b.xml', '<Content>戊</Content>')
  const frame = (x, inside) => `<Rectangle ItemTransform="1 0 0 1 ${x} 0"><PathPointType Anchor="0 0" /><PathPointType Anchor="50 80" />${inside}</Rectangle>`
  const page = x => `<Page GeometricBounds="0 0 600 400" ItemTransform="1 0 0 1 ${x} 0" />`
  zip.file('designmap.xml', '<idPkg:Spread src="Spreads/1.xml" /><idPkg:Spread src="Spreads/2.xml" />')
  zip.file('Spreads/1.xml', `<Spread ItemTransform="1 0 0 1 0 0">${page(0)}${frame(100, '')}</Spread>`)
  zip.file('Spreads/2.xml', `<Spread ItemTransform="1 0 0 1 0 900">${page(-400)}${page(0)}<Group ItemTransform="1 0 0 1 300 0">${frame(-200, '<Image Name="a" />')}</Group></Spread>`)
  zip.file('Resources/Preferences.xml', '<DocumentPreference PageHeight="600" PageWidth="425.2"/>')
  assert.deepEqual(await idmlText(await zip.generateAsync({ type: 'uint8array' })), { texts: ['甲乙丙丁', '戊'], onPages: ['', '', ''], pageWidth: 425.2, widths: [400, 400, 400], count: 3, pictured: new Set([2]), filled: new Set([0, 2]) })
})

test('a page of one colour is empty, whatever the printer has beside it', () => {
  const image = (dark) => {
    const data = new Uint8ClampedArray(100 * 100 * 4).fill(255)
    for (const [x, y] of dark) { data.fill(0, (y * 100 + x) * 4, (y * 100 + x) * 4 + 3) }
    return { data, width: 100, height: 100 }
  }
  const trim = [0.1, 0.1, 0.9, 0.9]
  assert.equal(isBlankImage(image([[5, 50], [50, 95]]), trim), true)
  assert.equal(isBlankImage(image([[50, 80]]), trim), false)
})

test('the width of the book is that of most pages, not of a cover or a spine', () => {
  assert.equal(usualWidth([{ pageWidth: 450, count: 1 }, { pageWidth: 30, count: 1 }, { pageWidth: 298, count: 40 }, { pageWidth: null, count: 9 }]), 298)
  assert.equal(usualWidth([{ pageWidth: null, count: 3 }]), null)
})

test('each page of a file is lined up with its own in the PDF, over plates put in and pages missing', () => {
  const range = { from: 1, to: 10 }
  const plates = [page('圖一'), page('圖二')]
  assert.deepEqual(alignPages({ from: 1, to: 8 }, FILES[0], A.printed), { own: [1, 2, 3, 4, 5, 6, 7, 8], added: [], unsure: [] })
  assert.deepEqual(alignPages(range, FILES[0], [...A.printed.slice(0, 4), ...plates, ...A.printed.slice(4)]), { own: [1, 2, 3, 4, 7, 8, 9, 10], added: [5, 6], unsure: [] })
  assert.deepEqual(alignPages({ from: 1, to: 7 }, FILES[0], without(A.printed, 3)).own.filter(one => one === null).length, 1)
})

test('of pages that have no number, those with the text of the file are told from plates, and others are not guessed', () => {
  const bare = A.printed.map((lines, i) => i === 4 ? lines.filter(({ isEdge }) => !isEdge) : lines)
  assert.deepEqual(alignPages({ from: 1, to: 9 }, FILES[0], [...bare.slice(0, 4), page('圖一'), ...bare.slice(4)]), { own: [1, 2, 3, 4, 6, 7, 8, 9], added: [5], unsure: [] })
  const drawn = A.printed.map((lines, i) => i === 4 ? page('圖') : lines)
  assert.deepEqual(alignPages({ from: 1, to: 9 }, FILES[0], [...drawn.slice(0, 4), page('圖一'), ...drawn.slice(4)]), { own: [1, 2, 3, 4, null, 7, 8, 9], added: [], unsure: [5, 6] })
  const unnumbered = A.printed.map(lines => lines.filter(({ isEdge }) => !isEdge))
  assert.equal(alignPages({ from: 1, to: 7 }, FILES[0], unnumbered.slice(1)), null)
})

test('what was seen of the pages tells a picture from an empty page, and a page with text is kept beside those not told apart', () => {
  const bare = lines => lines.filter(({ isEdge }) => !isEdge)
  // The file's pages 5 and 6 have no number, the second only a picture; one page is put in between.
  const printed = [...A.printed.slice(0, 4), bare(A.printed[4]), BLANK, page('圖'), ...A.printed.slice(6)]
  const range = { from: 1, to: 9 }
  const own = [1, 2, 3, 4, 5, 7, 8, 9]
  assert.deepEqual(alignPages(range, FILES[0], printed, { pictured: new Set([5]), filled: new Set([5]), blank: new Set([6]) }), { own, added: [6], unsure: [] })
  assert.deepEqual(alignPages(range, FILES[0], printed), { own: own.with(5, null), added: [], unsure: [6, 7] })
  assert.deepEqual(alignPages(range, FILES[0], printed, { pictured: new Set(), filled: new Set(), blank: new Set([6]) }), { own: own.with(5, 6), added: [7], unsure: [] })
  // With a few words or a table on it, the file's page is not the empty one.
  assert.deepEqual(alignPages(range, FILES[0], printed, { pictured: new Set(), filled: new Set([5]), blank: new Set([6]) }), { own: own.with(5, null), added: [], unsure: [6, 7] })
})

test('a short file is not read with empty pages, nor by one number that stands alone', () => {
  const short = fileOf(9, 1, 5)
  const bare = short.printed.map(lines => lines.filter(({ isEdge }) => !isEdge))
  assert.equal(alignPages({ from: 1, to: 4 }, short.file, without(bare, 2)), null)
  const contents = bare.map((lines, i) => i === 2 ? [...lines, { text: '第一章 5', isEdge: true }] : lines)
  assert.deepEqual(alignPages({ from: 1, to: 5 }, short.file, contents), { own: [1, 2, 3, 4, 5], added: [], unsure: [] })
  assert.deepEqual(pageGaps({ from: 1, to: 5 }, short.file, contents), [])
})

test('a plate with the running head of the book is not taken for a page of the file', () => {
  const head = { text: '這是全書每頁都有的書眉', isEdge: true }
  const file = { pages: A.file.pages, texts: [...A.file.texts, head.text] }
  const printed = A.printed.map((lines, i) => i === 4 ? [page('')[0], head] : [...lines, head])
  const plate = [{ text: words(77, 35), isEdge: false }, head]
  const { unsure } = alignPages({ from: 1, to: 9 }, file, [...printed.slice(0, 5), plate, ...printed.slice(5)])
  assert.deepEqual(unsure, [5, 6])
})

test('a plate that bears the number of the next page does not take its place', () => {
  const printed = [...A.printed.slice(0, 4), page('圖', '5'), ...A.printed.slice(4)]
  assert.deepEqual(alignPages({ from: 1, to: 9 }, FILES[0], printed), { own: [1, 2, 3, 4, 6, 7, 8, 9], added: [5], unsure: [] })
})

test('pages beside one that the PDF lacks are told of, as they are not read', () => {
  const bare = A.printed.map((lines, i) => i > 1 && i < 5 ? lines.filter(({ isEdge }) => !isEdge) : lines)
  assert.deepEqual(alignPages({ from: 1, to: 7 }, FILES[0], without(bare, 3)), { own: [1, 2, null, null, null, 5, 6, 7], added: [], unsure: [3, 4] })
})

test('pages one after another need nothing told, but for a title page that the PDF lacks', () => {
  const widths = [300, 300, 300, 300]
  assert.equal(isInRow([3, 4, 5, 6], widths), true)
  assert.equal(isInRow([1, 2, 5, 6], widths), false)
  assert.equal(isInRow([1, null, 2, 3], widths), false)
  assert.equal(isInRow([null, 1, 2, 3], widths), false)
  assert.equal(isInRow([null, 1, 2, 3], [700, 300, 300, 300]), true)
  assert.equal(isInRow([null, null], [300, 300]), false)
})

test('pages numbered anew after some were taken out are told by the text left over at the end', () => {
  const { file, printed } = fileOf(7, 1, 12)
  // Its 5th and 6th are gone, and what were its 7th to 12th are numbered 5 to 10.
  const cut = { pages: file.pages.slice(0, 10), texts: file.texts.toSpliced(4, 2) }
  const { own, isDoubtful } = alignPages({ from: 1, to: 12 }, cut, printed)
  assert.deepEqual([own.at(-1), isDoubtful], [10, true])
  assert.equal('isDoubtful' in alignPages({ from: 1, to: 13 }, file, [...printed.slice(0, 4), page('彩頁'), ...printed.slice(4)]), false)
})

test('pages side by side are counted from the width at which they are taken apart, but for those as wide in the file', () => {
  assert.equal(spreadCount([300, 600, 510], 300, [300, 300, 300]), 1)
  assert.equal(spreadCount([700, 300, 300], 300, [700, 300, 300]), 0)
})

test('idmlText keeps the words beside a mark of InDesign', async () => {
  const zip = new JSZip()
  zip.file('designmap.xml', '<Document/>')
  zip.file('Stories/Story_a.xml', '<Content><?ACE 4?>\t註文很長</Content><Content>正文&amp;山谷</Content>')
  const { texts } = await idmlText(await zip.generateAsync({ type: 'uint8array' }))
  assert.deepEqual(texts, ['\t註文很長正文山谷'])
})

test('widthOf goes by how a page is seen', () => {
  const view = [0, 0, 595, 842]
  assert.deepEqual([widthOf({ view }), widthOf({ view, rotate: 90 }), widthOf({ view, rotate: 180 }), widthOf({ view, trim: [10, 10, 400, 600] })], [595, 842, 595, 390])
})

test('the title page after a jacket that the PDF lacks is told by its text and by the page beside it', () => {
  const [title, jacket] = [words(900, 24), words(901, 60)]
  const { file, printed } = fileOf(9, 5, 8)
  const pages = ['1', '2', '3', '4', ...file.pages]
  const onPages = [jacket, `${title}\n${jacket}`, `${title}\n${jacket.slice(0, 5)}`, title, ...file.texts]
  const own = [null, null, null, 1, 2, 3, 4, 5, 6, 7, 8, 9]
  const known = { pages, texts: [...file.texts, jacket, title], onPages }
  const range = { from: 1, to: 9 }
  assert.deepEqual(alignPages(range, known, [page(title), ...printed]), { own, added: [], unsure: [] })
  // Another page there, or one with next to nothing, stays with none.
  for (const other of [words(902, 24), title.slice(0, 5)]) { assert.deepEqual(alignPages(range, known, [page(other), ...printed]), { own: own.with(3, null), added: [], unsure: [1] }) }
  // So does one that the file has twice, or whose text is but a part of what the file's page has.
  for (const other of [onPages.with(3, ''), onPages.with(0, title), onPages.with(3, title + jacket)]) { assert.deepEqual(alignPages(range, { ...known, onPages: other }, [page(title), ...printed]).unsure, [1]) }
})

test('a title page is told whether its letters run down it or the printer has a line on every page, and is not asked about', () => {
  const [title, jacket] = [words(900, 24), words(901, 60)]
  const { file, printed } = fileOf(9, 3, 8)
  const known = { pages: ['1', '2', ...file.pages], texts: [...file.texts, jacket, title], onPages: [jacket, `${title.slice(0, 10)}\n${title.slice(10)}`, ...file.texts] }
  const range = { from: 1, to: 9 }
  const down = [...title].map(text => ({ text, isEdge: false }))
  const slug = i => ({ text: `book.indd ${i} 2026/12/29 10:22`, isEdge: true })
  for (const all of [[down, ...printed], [page(title), ...printed].map((lines, i) => [...lines, slug(i)])]) {
    const { own, unsure } = alignPages(range, known, all)
    assert.deepEqual([own.slice(0, 3), unsure], [[null, 1, 2], []])
    assert.deepEqual(pageGaps(range, known, all, own), [{ pages: ['1'], count: 1 }])
  }
  // What was not lined up is asked about as a whole.
  const all = [page(title), ...printed]
  assert.deepEqual(pageGaps(range, known, all), [{ pages: ['1', '2'], count: 1 }])
  assert.deepEqual(pageGaps(range, known, all, [1, 2, 3, 4, 5, 6, 7, 8, 9]), [{ pages: ['1', '2'], count: 1 }])
})

test('a long run of pages without numbers is told soon', () => {
  const texts = Array.from({ length: 82 }, (_, i) => words(300 + i, 800))
  const pages = texts.map((_, i) => String(i + 1))
  const printed = texts.map((text, i) => i < 2 || i > 79 ? page(text, pages[i]) : page(text)).toSpliced(40, 1)
  const start = performance.now()
  const { own, unsure } = alignPages({ from: 1, to: 81 }, { pages, texts, onPages: texts }, printed)
  assert.ok(performance.now() - start < 3000)
  assert.deepEqual([own[39], own[40], own[41], unsure], [40, null, 41, []])
})

test('the imprint before pages that the PDF lacks at the end is told by its text', () => {
  const imprint = words(910, 50)
  const { file, printed } = fileOf(9, 1, 8)
  const known = { pages: [...file.pages, '9', '10', '11'], texts: [...file.texts, imprint], onPages: [...file.texts, imprint, '', ''] }
  assert.deepEqual(alignPages({ from: 1, to: 9 }, known, [...printed, page(imprint)]), { own: [1, 2, 3, 4, 5, 6, 7, 8, 9, null, null], added: [], unsure: [] })
})

test('idmlText tells the text that stands on one page alone', async () => {
  const zip = new JSZip()
  const frame = (story, x, more = '') => `<TextFrame ParentStory="${story}" ${more} ItemTransform="1 0 0 1 ${x} 0"><PathPointType Anchor="10 10"/><PathPointType Anchor="90 90"/></TextFrame>`
  const at = x => `<Page GeometricBounds="0 0 100 100" ItemTransform="1 0 0 1 ${x} 0"/>`
  zip.file('designmap.xml', '<Document><Layer Self="off" Visible="false"/><Layer Self="on" Visible="true"/><idPkg:Spread src="Spreads/Spread_a.xml"/></Document>')
  const unseen = [frame('d', 0, 'ItemLayer="off"'), frame('d', 0, 'Nonprinting="true"'), `<Group Visible="false" ItemTransform="1 0 0 1 0 0">${frame('d', 0)}</Group>`]
  zip.file('Spreads/Spread_a.xml', `<Spread>${at(0)}${at(100)}${frame('a', 0, 'ItemLayer="on"')}${frame('b', 0)}${frame('b', 100)}${frame('c', 100)}${unseen[0]}</Spread>`)
  for (const [name, text] of [['a', '書名'], ['b', '正文'], ['c', '作者'], ['d', '舊書名']]) { zip.file(`Stories/Story_${name}.xml`, `<Content>${text}</Content>`) }
  const told = async () => (await idmlText(await zip.generateAsync({ type: 'uint8array' }))).onPages
  assert.deepEqual(await told(), ['書名\n', '作者\n'])
  // In two frames on one page, or just over the fold, it stands on one; above or below a page, on none.
  const tall = (story, x, y, right = 90) => `<TextFrame ParentStory="${story}" ItemTransform="1 0 0 1 ${x} ${y}"><PathPointType Anchor="10 10"/><PathPointType Anchor="${right} 90"/></TextFrame>`
  zip.file('Spreads/Spread_a.xml', `<Spread>${at(0)}${at(100)}${tall('a', 0, 0, 50)}${tall('a', 40, 0, 50)}${tall('c', 0, 0, 104)}${tall('d', 0, 300)}${tall('b', 0, 0, 150)}</Spread>`)
  assert.deepEqual(await told(), ['書名\n作者\n', ''])
  for (const one of unseen) {
    zip.file('Spreads/Spread_a.xml', `<Spread>${at(0)}${frame('a', 0)}${one}</Spread>`)
    assert.deepEqual(await told(), ['書名\n'])
  }
})
