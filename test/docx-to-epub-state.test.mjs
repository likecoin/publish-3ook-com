import test from 'node:test'
import assert from 'node:assert/strict'
import { setUpNuxt } from './helpers/nuxt.mjs'

/** What the converter was asked to build, and whether it can. */
let built = []
let canBuild = true
let merged = []
const planned = names => names.map((name, index) => ({ index, name, title: name, titleFrom: 'text', isOutline: false, isUnplaced: false, tabNames: index ? [] : ['分頁 1'] }))
const converter = {
  planMerge: async files => ({ parts: planned(files.map(({ name }) => name)), missing: [], duplicates: [] }),
  mergeDocx: async (files) => {
    merged.push(files.map(({ name, keepTabNames }) => [name, keepTabNames]))
    return new Uint8Array()
  },
  analyze: async () => ({ headingsConsistent: true, paragraphs: [], outline: [] }),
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
  globals: { useI18n: () => ({ t: key => key }), useLikeCoApiFetch: () => async () => ({}) },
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
  for (const keepTabNames of [undefined, false, true]) {
    const { book, stop } = await bookOf('a.docx', 'b.docx')
    book.parts.value = book.parts.value.map((part, i) => ({ ...part, isIncluded: !i, keepTabNames }))
    await nextTick()
    await book.runAnalyze()
    assert.deepEqual(merged, [[['a.docx', keepTabNames]]])
    stop()
  }
})

test('a file by itself, or the only one kept that has no tab names, is taken as it is', async () => {
  const one = await bookOf('a.docx')
  await one.book.runAnalyze()
  assert.deepEqual(merged, [])
  one.stop()
  const other = await bookOf('a.docx', 'b.docx')
  other.book.parts.value = other.book.parts.value.map((part, i) => ({ ...part, isIncluded: !!i }))
  await nextTick()
  await other.book.runAnalyze()
  assert.deepEqual(merged, [])
  other.stop()
})
