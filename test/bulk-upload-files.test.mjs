// Lives outside app/ so Nuxt never auto-imports it into the bundle.
import './helpers/app-loader.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { computed, ref } from 'vue'

const savedEntries = []
const deletedKeys = []

// The composable leans on Nuxt auto-imports, so provide them before loading it.
Object.assign(globalThis, {
  ref,
  computed,
  onMounted: () => {},
  useI18n: () => ({ t: key => key }),
  useToastComposable: () => ({}),
  useNFTContractReader: () => ({}),
  usePublishBook: () => ({}),
  bulkUploadFileStore: {
    clearDraftFiles: async () => {},
    deleteDraftFiles: async (keys) => { deletedKeys.push(...keys) },
    // Hands back fresh File objects, standing in for the browser's stored copies.
    saveAndReloadDraftFiles: async (entries) => {
      savedEntries.push(...entries)
      await reloadGate
      if (isStoreFailing) { return null }
      return new Map(entries.map(([key, blob]) => [key, new File([blob], blob.name, { type: blob.type })]))
    },
  },
})

let reloadGate = Promise.resolve()
let isStoreFailing = false

const flush = () => new Promise(resolve => setImmediate(resolve))

const { useBulkUploadWizard } = await import('../app/composables/useBulkUploadWizard.ts')
const { deserializeBook, serializeBook } = await import('../app/utils/bulk-upload.ts')

function pickFiles(...files) {
  const wizard = useBulkUploadWizard()
  wizard.books.value = [{
    title: 'Book',
    coverImageFilename: 'cover.jpg',
    pdfFilename: 'book.pdf',
    epubFilename: 'book.epub',
  }]
  wizard.handleFilesChange({ target: { files } })
  return wizard
}

for (const type of ['', 'application/octet-stream', 'application/zip']) {
  test(`matches files reported as "${type}" to their book by extension`, async () => {
    savedEntries.length = 0
    const { books, unsupportedFiles } = pickFiles(
      new File(['c'], 'COVER.JPG', { type }),
      new File(['p'], 'book.Pdf', { type }),
      new File(['e'], 'book.EPUB', { type }),
    )
    const [book] = books.value
    const { fileNamespace } = book
    assert.equal(book.coverFile.type, 'image/jpeg')
    assert.equal(book.pdfFile.type, 'application/pdf')
    assert.equal(book.epubFile.type, 'application/epub+zip')
    assert.deepEqual(unsupportedFiles.value, [])

    // A resumed session rebuilds its files from these blobs, so they carry the type too.
    await flush()
    assert.deepEqual(
      savedEntries.map(([key, blob]) => [key, blob.type]),
      [
        [`${fileNamespace}/cover.jpg`, 'image/jpeg'],
        [`${fileNamespace}/book.pdf`, 'application/pdf'],
        [`${fileNamespace}/book.epub`, 'application/epub+zip'],
      ],
    )
  })
}

test('still sets unsupported files aside', () => {
  const files = [
    new File(['m'], 'book.mobi', { type: '' }),
    new File(['s'], 'cover.svg', { type: 'image/svg+xml' }),
  ]
  const { selectedFiles, unsupportedFiles } = pickFiles(...files)
  assert.deepEqual(selectedFiles.value, [])
  assert.deepEqual(unsupportedFiles.value.map(file => file.name), files.map(file => file.name))
})

test('swaps picked files for their stored copies once the batch is stored', async () => {
  const picked = new File(['p'], 'book.pdf', { type: 'application/pdf' })
  const { books } = pickFiles(picked)
  await flush()
  const [book] = books.value
  assert.notEqual(book.pdfFile, picked)
  assert.equal(book.pdfFile.name, 'book.pdf')
  assert.equal(book.pdfFile.type, 'application/pdf')
})

test('keeps picked files and drops only its own copies when storing fails', async () => {
  isStoreFailing = true
  deletedKeys.length = 0
  const picked = new File(['p'], 'book.pdf', { type: 'application/pdf' })
  const { books } = pickFiles(picked)
  await flush()
  isStoreFailing = false
  assert.equal(books.value[0].pdfFile, picked)
  assert.deepEqual(deletedKeys, [`${books.value[0].fileNamespace}/book.pdf`])
})

test('stores each selection under its own namespace and restores it from the session', () => {
  const { books, handleFilesChange } = pickFiles(new File(['p'], 'book.pdf', { type: 'application/pdf' }))
  const first = books.value[0].fileNamespace
  handleFilesChange({ target: { files: [new File(['q'], 'book.pdf', { type: 'application/pdf' })] } })
  const second = books.value[0].fileNamespace
  assert.ok(first && second)
  assert.notEqual(first, second)
  assert.equal(deserializeBook(serializeBook(books.value[0])).fileNamespace, second)
})

test('leaves a file re-picked during the write alone', async () => {
  let release
  reloadGate = new Promise((resolve) => { release = resolve })
  const { books } = pickFiles(new File(['p'], 'book.pdf', { type: 'application/pdf' }))
  await flush()
  const repicked = new File(['q'], 'book.pdf', { type: 'application/pdf' })
  books.value[0].pdfFile = repicked
  release()
  reloadGate = Promise.resolve()
  await flush()
  assert.equal(books.value[0].pdfFile, repicked)
})

test('keeps the reported type of a supported file', () => {
  const { books } = pickFiles(new File(['c'], 'cover.jpg', { type: 'image/png' }))
  assert.equal(books.value[0].coverFile.type, 'image/png')
})
