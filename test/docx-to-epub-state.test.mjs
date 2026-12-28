import test from 'node:test'
import assert from 'node:assert/strict'
import { FetchError } from 'ofetch'
import { setUpNuxt } from './helpers/nuxt.mjs'

/** What the converter was asked to build, and whether it can. */
let built = []
let canBuild = true
let isConsistent = true
/** How often the AI was asked, and whether the login lets it be. */
let asked = 0
let isSignedIn = false
let merged = []
let tabNames = ['分頁 1']
let aiLabels = []
let analysis = null
let isTabNamed = false
let report = []
let openPdf = async () => ({ destroy: async () => {} })
const planned = names => names.map((name, index) => ({ index, name, title: name, titleFrom: 'text', isOutline: false, isUnplaced: false, tabNames: index ? [] : tabNames }))
const converter = {
  planMerge: async files => ({ parts: planned(files.map(({ name }) => name)), missing: [], duplicates: [] }),
  mergeDocx: async (files) => {
    merged.push(files.map(({ name, keepTabNames }) => [name, keepTabNames]))
    return new Uint8Array()
  },
  analyze: async () => analysis ?? ({ headingsConsistent: isConsistent, paragraphs: [{ index: 0, text: '第一章', headingLevel: 0, inTable: false, styleName: '' }], outline: [] }),
  captureTables: async () => ({ hasText: true, tables: [] }),
  build: async (request) => {
    if (!canBuild) { throw new Error('out of memory') }
    built.push(request)
    return { epub: new Uint8Array([1]), report, tables: [], outline: [], tabName: isTabNamed ? '分頁 1' : null }
  },
}
setUpNuxt({
  mocks: {
    '@likecoin/docx-to-epub': converter,
    '@likecoin/docx-to-epub/package.json': { version: '0.0.0' },
    '~/utils/pdf': { getPdfDocument: () => openPdf(), pdfSource: () => ({}) },
  },
  globals: { useI18n: () => ({ t: key => key }), useLikeCoApiFetch: () => async () => {
    asked += 1
    if (!isSignedIn) { throw Object.assign(new FetchError('refused'), { statusCode: 401, data: 'TOKEN_EXPIRED' }) }
    return { labels: aiLabels }
  } },
})
const { useDocxToEpub } = await import('~/composables/useDocxToEpub')
const { itemKey } = await import('~/utils/docxToEpub')

const file = name => new File(['x'], name)
async function bookOf(...names) {
  built = []
  canBuild = true
  merged = []
  const scope = effectScope()
  const book = scope.run(() => useDocxToEpub())
  await book.setFiles(names.map(file))
  await nextTick()
  return { book, stop: () => scope.stop() }
}

test('an EPUB with the tables of another PDF cannot be gone on with where a new one cannot be made', async () => {
  const { book, stop } = await bookOf('a.docx')
  await book.runAnalyze()
  await book.setTablePdfs([file('one.pdf')])
  assert.equal(book.hasUnappliedChoices.value, false)
  for (const next of [[file('two.pdf')], []]) {
    canBuild = false
    await assert.rejects(book.setTablePdfs(next), /out of memory/)
    assert.equal(book.hasUnappliedChoices.value, true)
    canBuild = true
    await book.runBuild()
    assert.equal(book.hasUnappliedChoices.value, false)
    assert.equal(!!built.at(-1).tables, next.length > 0)
  }
  stop()
})

test('what was said of the tab names of a file holds where it is the only one kept of several', async () => {
  const two = ['分頁 1', '分頁 2']
  for (const [names, keepTabNames, dropTabName, isMerged] of [
    [['分頁 1'], undefined, true, false],
    [['分頁 1'], true, false, false],
    [two, undefined, undefined, true],
    [two, true, false, false],
  ]) {
    tabNames = names
    const { book, stop } = await bookOf('a.docx', 'b.docx')
    book.parts.value = book.parts.value.map((part, i) => ({ ...part, isIncluded: !i, keepTabNames }))
    await nextTick()
    await book.runAnalyze()
    await book.runBuild()
    assert.deepEqual(merged, isMerged ? [[['a.docx', keepTabNames]]] : [])
    assert.equal(built[0].options.dropTabName, dropTabName)
    stop()
  }
})

test('a file by itself, or the only one kept that has no tab names, is taken as it is', async () => {
  const one = await bookOf('a.docx')
  await one.book.runAnalyze()
  assert.deepEqual([merged, one.book.choices.value.dropTabName], [[], undefined])
  one.stop()
  const other = await bookOf('a.docx', 'b.docx')
  other.book.parts.value = other.book.parts.value.map((part, i) => ({ ...part, isIncluded: !!i }))
  await nextTick()
  await other.book.runAnalyze()
  assert.deepEqual(merged, [])
  other.stop()
})

for (const [name, change, goesOn] of [
  ['nothing is changed', () => {}, true],
  ['the page is left', ({ stop }) => stop()],
  ['the next step is taken', async ({ book }) => {
    await book.runBuild()
    book.step.value = 3
  }],
  ['the next step is taken and its build fails', async ({ book }) => {
    canBuild = false
    await assert.rejects(book.runBuild())
  }],
  ['the author goes back and returns', ({ book }) => {
    book.step.value = 1
    book.step.value = 2
  }],
  ['another file is chosen', ({ book }) => book.setFiles([file('b.docx')])],
  ['the sign-in is cancelled', () => { isSignedIn = false }],
]) {
  test(`the AI ${goesOn ? 'goes on' : 'is not asked'} after signing in where ${name}`, async () => {
    isConsistent = false
    isSignedIn = false
    const opened = await bookOf('a.docx')
    const { book, stop } = opened
    await book.runAnalyze()
    book.step.value = 2
    assert.equal(book.aiFailure.value, 'permission')
    asked = 0
    isSignedIn = true
    const signIn = Promise.withResolvers()
    const resuming = book.resumeAiAfter(() => signIn.promise)
    await change(opened)
    signIn.resolve(isSignedIn)
    await resuming
    assert.equal(asked, goesOn ? 1 : 0)
    stop()
    isConsistent = true
  })
}

/** A manuscript with headings of its own, or none, and what the AI says of it. */
async function analysed(paragraphs, isTrusted) {
  analysis = { headingsConsistent: isTrusted, paragraphs: paragraphs.map(([text, headingLevel], index) => ({ index, text, headingLevel, inTable: false, styleName: '' })), outline: [] }
  isSignedIn = true
  const opened = await bookOf('a.docx')
  await opened.book.runAnalyze()
  analysis = null
  return opened
}
const checkedOf = book => book.rows.value.filter(({ checked }) => checked).map(({ index, level }) => [index, level])

test('a heading of a trusted Word file is shown as it is built', async () => {
  const { book, stop } = await analysed([['第一集', 1], ...[1, 2, 3, 4, 5].map(n => [`第${n}章`, 1])], true)
  assert.equal(checkedOf(book).length, 6)
  stop()
})

test('what was settled by hand outlasts another look by the AI, and one that fails changes nothing', async () => {
  aiLabels = [{ index: 0, role: 'h1' }, { index: 2, role: 'h1' }]
  const { book, stop } = await analysed([['晨霧', 0], ['樹影在水上。', 0], ['木橋', 0], ['鐘聲', 0]], false)
  book.setRole(2, 'h2')
  const before = checkedOf(book)
  assert.ok(before.some(([index, level]) => index === 2 && level === 2))
  isSignedIn = false
  await book.runAi()
  assert.equal(book.aiFailure.value, 'permission')
  assert.deepEqual(checkedOf(book), before)
  isSignedIn = true
  aiLabels = [{ index: 0, role: 'h1' }]
  await book.runAi()
  assert.deepEqual(checkedOf(book), before)
  // What was turned down stays so when AI names it again.
  book.setRole(2, 'body')
  await book.runAi()
  aiLabels = [{ index: 0, role: 'h1' }, { index: 2, role: 'h1' }]
  await book.runAi()
  assert.deepEqual(checkedOf(book), [[0, 1]])
  aiLabels = []
  stop()
})

test('a PDF is not said to be damaged where pdf.js could not be loaded', async () => {
  const { book, stop } = await bookOf('a.docx')
  await book.runAnalyze()
  openPdf = async () => { throw new TypeError('Failed to fetch dynamically imported module') }
  await assert.rejects(book.setTablePdfs([file('one.pdf')]), /Failed to fetch/)
  assert.equal(book.tablePdfError.value, '')
  assert.deepEqual(book.tablePdfs.value, [])
  openPdf = async () => { throw Object.assign(new Error('bad'), { name: 'InvalidPDFException' }) }
  await book.setTablePdfs([file('one.pdf')])
  assert.equal(book.tablePdfError.value, 'docx_to_epub.tables_pdf_damaged')
  openPdf = async () => ({ destroy: async () => {} })
  stop()
})

test('what was confirmed of the tables of one PDF is asked again of another', async () => {
  const { book, stop } = await bookOf('a.docx')
  await book.runAnalyze()
  await book.setTablePdfs([file('one.pdf')])
  report = [{ level: 'yellow', code: 'table-cell-split', paragraph: 3 }, { level: 'yellow', code: 'contents-dropped' }]
  const [table, other] = report.map(itemKey)
  await book.runBuild()
  book.confirmed.value = new Set([table, other])
  await book.runBuild()
  assert.deepEqual([...book.confirmed.value], [table, other])
  await book.setTablePdfs([file('two.pdf')])
  assert.deepEqual([...book.confirmed.value], [other])
  report = []
  stop()
})

test('chapters are split by the headings left once the tab name is dropped, and blank lines are asked of again', async () => {
  isTabNamed = true
  const { book, stop } = await analysed([['分頁 1', 1], ['晨霧', 2], ['文字。', 0], ['木橋', 2], ['文字。', 0]], true)
  await book.runBuild()
  assert.equal(built.at(-1).options.splitLevel, 1)
  book.choices.value = { ...book.choices.value, dropTabName: true, sceneBreaks: [] }
  // The last EPUB stays on the page where the next cannot be made.
  canBuild = false
  await assert.rejects(book.runBuild(), /out of memory/)
  assert.ok(book.result.value)
  canBuild = true
  await book.runBuild()
  assert.equal(built.at(-1).options.splitLevel, 2)
  assert.equal(built.at(-1).options.sceneBreaks, undefined)
  assert.ok(book.result.value)
  assert.equal(book.hasUnappliedChoices.value, false)
  isTabNamed = false
  stop()
})

test('a heading that reads as the tab name already dropped still counts for where chapters are split', async () => {
  isTabNamed = true
  tabNames = ['分頁 1']
  analysis = { headingsConsistent: true, paragraphs: [['分頁 1', 1], ['分頁 1', 1], ['晨霧', 2], ['木橋', 2]].map(([text, headingLevel], index) => ({ index, text, headingLevel, inTable: false, styleName: '' })), outline: [{ index: 1, text: '分頁 1', level: 1 }] }
  const { book, stop } = await bookOf('a.docx', 'b.docx')
  book.parts.value = book.parts.value.map((part, i) => ({ ...part, isIncluded: !i }))
  await nextTick()
  await book.runAnalyze()
  await book.runBuild()
  assert.equal(built.at(-1).options.splitLevel, 1)
  assert.equal(book.splitLevel.value, 1)
  assert.ok(book.result.value)
  analysis = null
  isTabNamed = false
  stop()
})
