// Lives outside app/ so Nuxt never auto-imports it into the bundle.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { getInddErrorReason } from '../app/utils/indd-convert.ts'
import { knownMessage } from '../app/utils/inddMessages.ts'
import { initSync, convert } from '../app/wasm/indd/indd_wasm.js'

const WASM_FILE = path.join(fileURLToPath(import.meta.url), '../../app/wasm/indd/indd_wasm_bg.wasm')
initSync({ module: fs.readFileSync(WASM_FILE) })

test('rejects bytes that are not an INDD file', () => {
  assert.throws(() => convert(new Uint8Array([1, 2, 3]), 'x.indd'))
})

function failureReason(bytes) {
  try {
    convert(bytes, 'x.indd')
  }
  catch (error) {
    // A sentence that is not known would be left out of the records.
    assert.ok(knownMessage(error.message), error.message)
    return getInddErrorReason(error.message, bytes)
  }
  return 'converted'
}

// Runs the real module, so a reworded converter message fails here.
test('failures are told apart by what the user can do', () => {
  const signature = [0x06, 0x06, 0xED, 0xF5, 0xD8, 0x1D, 0x46, 0xE5, 0xBD, 0x31, 0xEF, 0xE7, 0xFE, 0x74, 0xB7, 0x1D]
  assert.equal(failureReason(new TextEncoder().encode('hello')), 'not_indd')
  assert.equal(failureReason(new Uint8Array(8192)), 'not_indd')
  assert.equal(failureReason(new Uint8Array(signature)), 'incomplete')
  const indesign1 = new Uint8Array(8192)
  indesign1.set(new TextEncoder().encode('DOCUMENT'), 0x5C)
  assert.equal(failureReason(indesign1), 'unsupported')
  assert.equal(failureReason(new Uint8Array()), 'incomplete')
  // A new format fails like damage, so what saved the file tells them apart.
  const savedBy = (version, isLittleEndian = true) => {
    const bytes = new Uint8Array(40)
    bytes.set(signature)
    bytes[24] = isLittleEndian ? 1 : 2
    new DataView(bytes.buffer).setUint32(29, version, isLittleEndian)
    return failureReason(bytes)
  }
  assert.equal(savedBy(21), 'incomplete')
  assert.equal(savedBy(22), 'incomplete')
  assert.equal(savedBy(23), 'newer')
  assert.equal(savedBy(23, false), 'newer')
  assert.equal(getInddErrorReason('unreachable', new Uint8Array(signature)), 'other')
  assert.equal(getInddErrorReason('The file could not be read'), 'other')
})

// Set INDD_FIXTURE to a real .indd to check a full conversion locally.
test('converts a real INDD to a zip package', (t) => {
  const fixture = process.env.INDD_FIXTURE
  if (!fixture) return t.skip('INDD_FIXTURE not set')
  const { idml, warnings } = convert(fs.readFileSync(fixture), path.basename(fixture))
  assert.equal(String.fromCharCode(idml[0], idml[1]), 'PK')
  assert.ok(Array.isArray(warnings))
})
