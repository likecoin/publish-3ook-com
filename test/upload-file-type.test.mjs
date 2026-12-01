// Lives outside app/ so Nuxt never auto-imports it into the bundle.
import './helpers/app-loader.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'

const { normalizeUploadFileType } = await import('../app/utils/uploadFileType.ts')
const { UPLOAD_ACCEPT_ATTRIBUTE, UPLOADABLE_FILE_TYPE_BY_EXTENSION, UPLOADABLE_FILE_TYPES }
  = await import('../app/constant/index.ts')

const typeOf = (name, type) => normalizeUploadFileType(new File(['x'], name, { type })).type

const UNUSABLE_TYPES = ['', 'application/octet-stream', 'application/zip', 'text/plain']

test('falls back to the extension when the reported type is unusable', () => {
  for (const reported of UNUSABLE_TYPES) {
    for (const [extension, expected] of UPLOADABLE_FILE_TYPE_BY_EXTENSION) {
      assert.equal(typeOf(`book.${extension}`, reported), expected)
      assert.equal(typeOf(`BOOK.${extension.toUpperCase()}`, reported), expected)
    }
  }
})

test('reads only the last extension', () => {
  assert.equal(typeOf('CWUR1.v1.2-tc.epub', ''), 'application/epub+zip')
  assert.equal(typeOf('book.epub.zip', 'application/zip'), 'application/zip')
})

test('leaves unsupported files as they are', () => {
  for (const name of ['book.mobi', 'cover.svg', 'book', 'epub', 'book.', 'x.constructor']) {
    for (const reported of UNUSABLE_TYPES) {
      assert.equal(typeOf(name, reported), reported)
    }
  }
})

test('trusts a supported reported type over the extension', () => {
  for (const type of UPLOADABLE_FILE_TYPES) {
    const file = new File(['x'], 'book.epub', { type })
    assert.equal(normalizeUploadFileType(file), file)
  }
})

test('keeps the bytes, name and modification time of a retyped file', async () => {
  const file = normalizeUploadFileType(new File(['bytes'], '書.EPUB', { lastModified: 123 }))
  assert.equal(await file.text(), 'bytes')
  assert.equal(file.name, '書.EPUB')
  assert.equal(file.lastModified, 123)
})

test('covers every uploadable type by extension', () => {
  assert.deepEqual(
    new Set(UPLOADABLE_FILE_TYPE_BY_EXTENSION.values()),
    new Set(UPLOADABLE_FILE_TYPES),
  )
})

test('offers both types and extensions in the picker', () => {
  const accepted = UPLOAD_ACCEPT_ATTRIBUTE.split(',')
  assert.ok(UPLOADABLE_FILE_TYPES.every(type => accepted.includes(type)))
  assert.ok(accepted.includes('.epub'))
  assert.ok(accepted.includes('.pdf'))
})
