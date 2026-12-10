// Lives outside app/ so Nuxt never auto-imports it into the bundle.
import './helpers/app-loader.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { computed, createSSRApp, ref, watch } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { storeToRefs } from 'pinia'

let calls

// The component leans on Nuxt auto-imports, so provide them before loading it.
Object.assign(globalThis, {
  ref,
  computed,
  watch,
  storeToRefs,
  HTMLElement: class {},
  useI18n: () => ({ t: (key, params) => params ? `${key} ${params.fileName}` : key }),
  useWalletStore: () => ({ wallet: ref('0xabc'), validateWalletConsistency: async () => {} }),
  useToastComposable: () => ({
    showErrorToast: (title, options) => calls.errors.push([title, options.description]),
  }),
  useLogEvent: () => {},
  useArweaveUpload: () => ({
    uploadFileRecordsToArweave: async records => calls.uploads.push(...records),
  }),
  useArweaveUploadPrecheck: () => ({
    isArweaveSponsored: ref(true),
    arweaveRemainingUploads: ref(),
    arweaveRequiredUploads: ref(0),
    checkUploadQuota: async () => {},
  }),
  useEbookProcessing: () => ({
    epubMetadataList: ref([]),
    validateEpub: async () => ({ hasIssues: false }),
    processEPub: async ({ file }) => calls.epubs.push(file),
    openPdf: async buffer => (
      new TextDecoder().decode(buffer) === 'encrypted' ? { isEncrypted: true } : { pdf: {} }
    ),
    processPdf: async ({ file }) => {
      calls.pdfs.push(file)
      return {}
    },
    removeMetadataForDeletedFile: () => {},
  }),
  getFileInfo: async file => ({
    fileBytes: await file.arrayBuffer(),
    fileSHA256: `sha-${file.name}`,
    ipfsHash: `ipfs-${file.name}`,
  }),
  fileToDataUrl: async file => `data:${file.type};base64,`,
})

const { useManualCover } = await import('../app/composables/useManualCover.ts')
Object.assign(globalThis, { useManualCover })
const { default: UploadForm } = await import('../app/components/UploadForm.vue')

async function mountForm() {
  calls = { errors: [], uploads: [], epubs: [], pdfs: [] }
  let form
  // Rendering nothing runs the real setup without its template's components.
  await renderToString(createSSRApp({
    ...UploadForm,
    setup(props, context) {
      form = UploadForm.setup(props, context)
      return () => null
    },
  }))
  return form
}

async function dropFiles(...files) {
  const form = await mountForm()
  await form.onFileUpload({ dataTransfer: { files } })
  return form
}

for (const type of ['', 'application/octet-stream', 'application/zip']) {
  test(`processes and uploads files reported as "${type}" by extension`, async () => {
    const form = await dropFiles(
      new File(['c'], 'cover.PNG', { type }),
      new File(['p'], 'book.Pdf', { type }),
      new File(['e'], 'book.EPUB', { type }),
    )
    assert.deepEqual(calls.errors, [])
    assert.deepEqual(calls.epubs.map(file => file.name), ['book.EPUB'])
    assert.deepEqual(calls.pdfs.map(file => file.name), ['book.Pdf'])

    await form.onSubmit()
    assert.deepEqual(
      calls.uploads.map(({ fileName, fileType, fileBlob }) => [fileName, fileType, fileBlob.type]),
      [
        ['book.Pdf', 'application/pdf', 'application/pdf'],
        ['book.EPUB', 'application/epub+zip', 'application/epub+zip'],
        ['cover.PNG', 'image/png', 'image/png'],
      ],
    )
    assert.equal(calls.uploads[2].fileData, 'data:image/png;base64,')
  })
}

test('lets a mistyped file compete for the slot its extension names', async () => {
  await dropFiles(
    new File(['1'], 'old.epub', { type: 'application/epub+zip' }),
    new File(['2'], 'new.epub', { type: '' }),
  )
  assert.deepEqual(calls.epubs.map(file => file.name), ['new.epub'])
})

test('still rejects unsupported files', async () => {
  const form = await dropFiles(
    new File(['m'], 'book.mobi', { type: '' }),
    new File(['s'], 'cover.svg', { type: 'image/svg+xml' }),
  )
  assert.deepEqual(calls.errors.map(([, description]) => description), [
    'upload_form.unsupported_file_type book.mobi',
    'upload_form.unsupported_file_type cover.svg',
  ])
  assert.deepEqual(form.fileRecords.value, [])
})

test('keeps the reported type of a supported file', async () => {
  const form = await dropFiles(new File(['p'], 'book.epub', { type: 'application/pdf' }))
  assert.equal(form.fileRecords.value[0].fileType, 'application/pdf')
  assert.equal(calls.epubs.length, 0)
})

test('rejects an encrypted PDF and keeps the one it would have replaced', async () => {
  const form = await dropFiles(new File(['p'], 'old.pdf', { type: 'application/pdf' }))
  await form.onFileUpload({ dataTransfer: { files: [
    new File(['encrypted'], 'locked.pdf', { type: 'application/pdf' }),
  ] } })
  assert.deepEqual(calls.errors, [
    ['upload_form.pdf_encrypted_title', 'upload_form.pdf_encrypted locked.pdf'],
  ])
  assert.deepEqual(calls.pdfs.map(file => file.name), ['old.pdf'])
  assert.deepEqual(form.fileRecords.value.map(record => record.fileName), ['old.pdf'])
})
