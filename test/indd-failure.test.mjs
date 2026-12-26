// Lives outside app/ so Nuxt never auto-imports it into the bundle.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

import { INDD_CONVERTER_VERSION, createErrorId, describeInddRun, isEventAlone, onlyListed, scrubMessage } from '../app/utils/inddFailure.ts'
import { getInddErrorReason, getInddVersion, isMemoryError, isUntestedVersion } from '../app/utils/indd-convert.ts'

const run = {
  page: 'indd-to-epub', step: 'convert', reason: 'newer', fileSize: 10, pdfSize: 20,
  version: { major: 23, minor: 1 }, epubPackage: '1.0.0', site: 'build', userAgent: 'Browser',
}

test('the version given is the one the module was built from', () => {
  const folder = new URL('../wasm/indd/', import.meta.url)
  const [, revision] = /^indd_rev=(\w{7})/m.exec(fs.readFileSync(new URL('build.sh', folder), 'utf8'))
  const patch = fs.readdirSync(new URL('patches/', folder)).sort().at(-1).slice(0, 4)
  assert.equal(INDD_CONVERTER_VERSION, `${revision}+${patch}`)
})

test('a message keeps nothing that may come from the book', () => {
  assert.equal(scrubMessage('corrupt database: object 12 has no data'), 'corrupt database: object 12 has no data')
  assert.equal(scrubMessage('Unexpected token \'a\', "a "word" here" is not JSON'), 'Unexpected token …, … is not JSON')
  assert.equal(scrubMessage('書名 is missing in Some Book.indd', ['Some Book', 'Some Book.indd']), '… is missing in …')
  assert.equal(scrubMessage('of a+b (1)', ['a+b (1)']), 'of …')
  assert.equal(scrubMessage('x'.repeat(999)).length, 300)
})

test('an error number is easy to read out', () => {
  assert.match(createErrorId(), /^INDD-[2-9A-HJKMNP-Z]{8}$/)
})

test('only what this page put in is sent', () => {
  const own = describeInddRun('INDD-1', run)
  const hint = { attachments: [{ filename: 'a.json', data: 'SECRET' }] }
  const event = onlyListed({
    event_id: '1', exception: { values: [] }, release: 'r', user: { id: 'SECRET' }, extra: { a: 'SECRET' },
    breadcrumbs: [{ message: 'SECRET' }], tags: { other: 'SECRET' }, contexts: { other: 'SECRET' }, request: { url: 'SECRET', cookies: 'SECRET' },
    sdkProcessingMetadata: { a: 'SECRET' }, transaction: 'SECRET',
  }, hint, own)
  assert.doesNotMatch(JSON.stringify([event, hint]), /SECRET/)
  assert.deepEqual(Object.keys(event).sort(), ['contexts', 'event_id', 'exception', 'fingerprint', 'level', 'release', 'request', 'tags'])
  assert.equal(event.tags['indd.version'], '23.1')
  assert.equal(event.level, 'error')
})

test('errors with no reason of their own are told apart, whatever the numbers in them', () => {
  const of = message => describeInddRun('1', { ...run, reason: 'other', problem: { name: 'Error', message } }).fingerprint
  assert.deepEqual(of('object 12 is missing'), of('object 345 is missing'))
  assert.notDeepEqual(of('object 12 is missing'), of('chunk failed'))
})

test('a version converted for the first time is no error', () => {
  assert.equal(describeInddRun('1', { ...run, reason: undefined }).level, 'info')
})

test('an envelope with a session or an attachment is told apart', () => {
  assert.equal(isEventAlone([{}, [[{ type: 'event' }, {}]]]), true)
  assert.equal(isEventAlone([{}, [[{ type: 'event' }, {}], [{ type: 'attachment' }, '']]]), false)
  assert.equal(isEventAlone([{}, [[{ type: 'session' }, {}]]]), false)
})

test('a cut file of a version that is read is damaged, not new', () => {
  const bytes = new Uint8Array(37)
  bytes.set([0x06, 0x06, 0xED, 0xF5, 0xD8, 0x1D, 0x46, 0xE5, 0xBD, 0x31, 0xEF, 0xE7, 0xFE, 0x74, 0xB7, 0x1D])
  bytes[24] = 1
  bytes[29] = 22
  assert.equal(getInddErrorReason('file truncated: need 9 bytes, got 8', bytes), 'incomplete')
  assert.equal(getInddErrorReason('corrupt database: x', bytes), 'newer')
  bytes[29] = 23
  assert.equal(getInddErrorReason('file truncated: need 9 bytes, got 8', bytes), 'newer')
})

test('the version is read in both byte orders', () => {
  const signature = [0x06, 0x06, 0xED, 0xF5, 0xD8, 0x1D, 0x46, 0xE5, 0xBD, 0x31, 0xEF, 0xE7, 0xFE, 0x74, 0xB7, 0x1D]
  for (const isLittleEndian of [true, false]) {
    const bytes = new Uint8Array(37)
    bytes.set(signature)
    bytes[24] = isLittleEndian ? 1 : 2
    const view = new DataView(bytes.buffer)
    view.setUint32(29, 21, isLittleEndian)
    view.setUint32(33, 3, isLittleEndian)
    assert.deepEqual(getInddVersion(bytes), { major: 21, minor: 3 })
    assert.equal(getInddErrorReason('unreachable', bytes), 'other')
    view.setUint32(29, 23, isLittleEndian)
    assert.equal(getInddErrorReason('unreachable', bytes), 'newer')
  }
  assert.equal(getInddVersion(new Uint8Array(37)), null)
  assert.equal(getInddVersion(new Uint8Array(signature)), null)
  assert.equal(isUntestedVersion({ major: 21, minor: 9 }), false)
  assert.equal(isUntestedVersion({ major: 22, minor: 0 }), true)
  assert.equal(isUntestedVersion(null), false)
})

test('a want of memory is known by its words', () => {
  for (const message of ['Array buffer allocation failed', 'Out of memory', 'WebAssembly.Memory.grow(): Unable to grow instance memory']) {
    assert.equal(isMemoryError(message), true)
  }
  assert.equal(isMemoryError('Invalid array length'), false)
})
