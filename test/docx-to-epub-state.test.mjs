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
const planned = names => names.map((name, index) => ({ index, name, title: name, titleFrom: 'text', isOutline: false, isUnplaced: false, tabNames: index ? [] : tabNames }))
const converter = {
  planMerge: async files => ({ parts: planned(files.map(({ name }) => name)), missing: [], duplicates: [] }),
  mergeDocx: async (files) => {
    merged.push(files.map(({ name, keepTabNames }) => [name, keepTabNames]))
    return new Uint8Array()
  },
  analyze: async () => ({ headingsConsistent: isConsistent, paragraphs: [{ index: 0, text: '第一章', headingLevel: 0, inTable: false, styleName: '' }], outline: [] }),
  captureTables: async () => ({ hasText: true, tables: [] }),
  build: async (request) => {
    if (!canBuild) { throw new Error('out of memory') }
    built.push(request)
    return { epub: new Uint8Array([1]), report: [], tables: [], outline: [] }
  },
}
setUpNuxt({
  mocks: {
    '@likecoin/docx-to-epub': converter,
    '@likecoin/docx-to-epub/package.json': { version: '0.0.0' },
    '~/utils/pdf': { getPdfDocument: async () => ({ destroy: async () => {} }), pdfSource: () => ({}) },
  },
  globals: { useI18n: () => ({ t: key => key }), useLikeCoApiFetch: () => async () => {
    asked += 1
    if (!isSignedIn) { throw Object.assign(new FetchError('refused'), { statusCode: 401, data: 'TOKEN_EXPIRED' }) }
    return { labels: [] }
  } },
})
const { useDocxToEpub } = await import('~/composables/useDocxToEpub')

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
