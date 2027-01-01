import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FetchError } from 'ofetch'
import * as vue from 'vue'
import { setUpNuxt } from './helpers/nuxt.mjs'

/** What went to AI, by where it went. */
let sent = []
let ask = async () => ({ pictures: [], labels: [] })
let built = []
let onDraw = () => {}
let prepare = async () => {}
let contents = new Set()
const infos = [{ index: 0, text: '山谷的燈火', headingLevel: 0, inTable: false, styleName: '' }]
const page = async () => ({ items: [] })
setUpNuxt({
  mocks: {
    '@likecoin/docx-to-epub/idml': {
      pdfTrims: async () => new Map(),
      hasChapterSequence: () => false,
      imprintOf: () => new Set(),
      joinIdml: async ([one]) => one,
      pagesOfFiles: () => new Map(),
      titleInfos: () => infos,
      lineAfterTitle: () => null,
      joinTitles: () => {},
      partTitle: () => [],
      labelsByGroup: (_, labels) => labels,
      numbersUnder: (_, labels) => labels,
      comparePair: async () => ({ pages: ['1', '2', '3'] }),
      readIdml: async ({ pdf, onProgress }) => {
        for (let number = 1; number <= pdf.numPages; number += 1) {
          await pdf.page(number)
          onProgress({ stage: 'read-texts', done: number, total: pdf.numPages })
        }
        onProgress({ stage: 'read-pages' })
        await pdf.pictures(1)
        return { infos, contents, possible: [], print: [{ letters: '山谷' }], report: [], sections: new Set(), signedTitles: new Set(), repeated: [], joined: new Map(), layout: { pages: [] }, paragraphs: [], match: { offset: 0 }, keptPages: [] }
      },
      pagesToJudge: () => [1, 2],
      pageToJudge: async ({ pdf, number }) => {
        await pdf.render(number, 1)
        return { page: { number }, items: [], image: new Uint8Array() }
      },
      prepareIdml: input => prepare(input),
      buildIdml: async (input) => {
        await input.pdf.render(1, 2)
        input.onProgress({ stage: 'cut-pictures', done: 1, total: 2 })
        await input.pdf.render(2, 2)
        built.push(input)
        return { epub: new Uint8Array([1]), report: [], outline: [], contents: [], counts: {} }
      },
    },
    '~/utils/pdf': {
      isPdfIncomplete: () => false,
      getPdfDocument: async () => ({ numPages: 3, destroy: async () => {}, cleanup: async () => {} }),
      pdfSource: () => ({ numPages: 3, page, pictures: async () => ({}), render: async (...args) => onDraw(...args) }),
    },
    '~/utils/idmlFile': { isZip: async () => true, readIdmlFile: async () => new Uint8Array() },
  },
  globals: {
    useI18n: () => ({ t: key => key }),
    useLikeCoApiFetch: () => async (url, options) => {
      sent.push(url.split('/').at(-1))
      return ask(url, options)
    },
    // What is asked about the book has no say in these.
    useInddQuestions: () => ({ navLevel: vue.ref(1), isSignedInNav: vue.ref(false), jacket: vue.shallowRef([]) }),
    useInddFailure: () => ({ report: () => null, noteUntested: () => {} }),
  },
})
for (const name of ['useWorkProgress', 'usePictureJudging', 'useHeadingReview', 'useInddFiles', 'useWholePdf']) {
  globalThis[name] = (await import(`~/composables/${name}`))[name]
}
globalThis.titleLinesOf = (await import('~/composables/useHeadingReview')).titleLinesOf
const { useInddToEpub } = await import('~/composables/useInddToEpub')

async function start(t, { hasConsent = true } = {}) {
  sent = []
  built = []
  onDraw = () => {}
  prepare = async () => {}
  contents = new Set()
  ask = async () => ({ pictures: [], labels: [] })
  const scope = vue.effectScope()
  t.after(() => scope.stop())
  const book = scope.run(() => useInddToEpub())
  book.indds.value = [new File(['x'], 'a.idml')]
  book.pdfs.value = [new File(['x'], 'a.pdf')]
  book.meta.value = { title: '山谷', author: '漁人', lang: 'zh-TW' }
  book.hasConsent.value = hasConsent
  return book
}
const until = async (isSo) => { for (let i = 0; i < 1000 && !isSo(); i += 1) { await new Promise(resolve => setImmediate(resolve)) } }

test('nothing goes to AI without leave, which the titles then tell', async (t) => {
  const book = await start(t, { hasConsent: false })
  await book.runRead()
  await until(() => false)
  assert.ok(book.book.value)
  assert.deepEqual(sent, [])
  assert.equal(book.headings.isAiDue.value, true)
  assert.equal(book.pictures.isUndecided.value, true)
})

test('with leave the pictures are judged behind the page, and the EPUB waits for them', async (t) => {
  const book = await start(t)
  contents = new Set([0])
  const replies = []
  ask = () => new Promise(resolve => replies.push(() => resolve({ pictures: [] })))
  await book.runRead()
  await until(() => replies.length === 2)
  assert.equal(book.progress.value, '')
  assert.deepEqual(sent, ['pictures', 'pictures'])
  const building = book.runBuild()
  await until(() => false)
  assert.equal(built.length, 0)
  assert.deepEqual(book.work.count.value, { done: 0, total: 2 })
  for (const reply of replies) { reply() }
  await building
  assert.equal(built[0].judged.length, 2)
  assert.ok(book.result.value)
  assert.equal(book.progress.value, '')
})

test('leave taken back stops the sending and keeps the answers', async (t) => {
  const book = await start(t)
  contents = new Set([0])
  ask = async () => { book.hasConsent.value = false; return { pictures: [] } }
  await book.runRead()
  await until(() => !book.pictures.count.value)
  const { length } = sent
  await until(() => false)
  assert.equal(sent.length, length)
})

test('once all of a stage are done, the next one is told of, with no count', async (t) => {
  const book = await start(t, { hasConsent: false })
  const shown = []
  const stop = vue.watch([book.work.text, book.work.count], ([text, count]) => shown.push([text, count && `${count.done}/${count.total}`].filter(Boolean).join(' ')), { flush: 'sync' })
  t.after(stop)
  await book.runRead()
  const from = shown.indexOf('indd_to_epub.stage_read_texts 2/3')
  assert.ok(from >= 0)
  assert.equal(shown[from + 1], 'indd_to_epub.stage_read_signs')
  assert.ok(!shown.some(one => one.endsWith('3/3')))
})

test('reading that is cancelled leaves the files, and can be begun again', async (t) => {
  const book = await start(t)
  const reading = book.runRead()
  await until(() => book.work.count.value)
  book.cancel()
  assert.equal(book.isCancelling.value, true)
  await reading
  assert.equal(book.book.value, null)
  assert.equal(book.isCancelling.value, false)
  assert.equal(book.progress.value, '')
  assert.equal(book.indds.value.length, 1)
  await book.runRead()
  assert.ok(book.book.value)
})

test('making the EPUB that is cancelled keeps the answers of AI', async (t) => {
  const book = await start(t)
  contents = new Set([0])
  await book.runRead()
  await until(() => !book.pictures.count.value)
  const { length } = sent
  onDraw = () => book.cancel()
  await book.runBuild()
  assert.equal(book.result.value, null)
  onDraw = () => {}
  await book.runBuild()
  assert.ok(book.result.value)
  assert.equal(built.at(-1).judged.length, 2)
  assert.equal(sent.length, length)
})

test('the package is told whether the author picked the levels that start a page', async (t) => {
  const book = await start(t)
  contents = new Set([0])
  await book.runRead()
  await until(() => !book.pictures.count.value)
  await book.runBuild()
  const suggested = book.headings.splitLevels.value
  assert.deepEqual([built[0].options.splitLevels, built[0].options.isSplitChosen], [suggested, false])
  book.headings.splitLevels.value = suggested
  await book.runBuild()
  assert.deepEqual([built[1].options.splitLevels, built[1].options.isSplitChosen], [suggested, true])
  await book.runRead()
  assert.equal(book.headings.isSplitChosen.value, false)
})

test('waiting for AI can be given up without stopping it', async (t) => {
  const book = await start(t)
  contents = new Set([0])
  const replies = []
  ask = () => new Promise(resolve => replies.push(() => resolve({ pictures: [] })))
  await book.runRead()
  await until(() => replies.length === 2)
  const building = book.runBuild()
  await until(() => book.progress.value)
  book.cancel()
  await building
  assert.equal(built.length, 0)
  assert.equal(book.progress.value, '')
  assert.ok(book.pictures.count.value)
  for (const reply of replies) { reply() }
  await until(() => !book.pictures.count.value)
  assert.equal(book.pictures.answered.value, 2)
})

test('AI that fails behind the page holds up the EPUB only until it is passed over', async (t) => {
  const book = await start(t)
  contents = new Set([0])
  ask = async () => { throw Object.assign(new FetchError('quota'), { statusCode: 403, data: { error: 'DAILY_QUOTA_EXCEEDED' } }) }
  await book.runRead()
  await until(() => !book.pictures.count.value)
  await book.runBuild()
  assert.equal(built.length, 0)
  book.pictures.skip()
  await book.runBuild()
  assert.equal(built.length, 1)
})

test('answers for files that were changed meanwhile are not for the next book', async (t) => {
  const book = await start(t)
  contents = new Set([0])
  const replies = []
  ask = () => new Promise(resolve => replies.push(() => resolve({ pictures: [] })))
  await book.runRead()
  await until(() => replies.length === 2)
  book.indds.value = [new File(['y'], 'b.idml')]
  for (const reply of replies) { reply() }
  await until(() => false)
  assert.equal(book.pictures.judged.value.length, 0)
  assert.equal(book.pictures.count.value, null)
})

test('pictures are cut out behind the page without leave, and no longer once the files change', async (t) => {
  const book = await start(t, { hasConsent: false })
  let input
  prepare = (one) => {
    input = one
    return new Promise(() => {})
  }
  await book.runRead()
  await until(() => input)
  assert.equal(input.book, book.book.value)
  assert.deepEqual(sent, [])
  assert.equal(book.progress.value, '')
  // Making the EPUB may be waiting for it, so stopping that does not stop this.
  book.pictures.skip()
  onDraw = () => book.cancel()
  await book.runBuild()
  assert.equal(input.signal.aborted, false)
  onDraw = () => {}
  await input.pdf.render(1, 1)
  book.indds.value = [new File(['y'], 'b.idml')]
  assert.equal(input.signal.aborted, true)
  await assert.rejects(input.pdf.render(1, 1), { name: 'AbortError' })
})

test('what fails behind the page is left for when the EPUB is made', async (t) => {
  const book = await start(t, { hasConsent: false })
  prepare = async () => { throw new Error('out of memory') }
  await book.runRead()
  await until(() => false)
  book.pictures.skip()
  await book.runBuild()
  assert.ok(book.result.value)
})
