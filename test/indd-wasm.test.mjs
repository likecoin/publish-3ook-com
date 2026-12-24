// Lives outside app/ so Nuxt never auto-imports it into the bundle.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { initSync, convert } from '../app/wasm/indd/indd_wasm.js'

const WASM_FILE = path.join(fileURLToPath(import.meta.url), '../../app/wasm/indd/indd_wasm_bg.wasm')
initSync({ module: fs.readFileSync(WASM_FILE) })

test('rejects bytes that are not an INDD file', () => {
  assert.throws(() => convert(new Uint8Array([1, 2, 3]), 'x.indd'))
})

// Set INDD_FIXTURE to a real .indd to check a full conversion locally.
test('converts a real INDD to a zip package', (t) => {
  const fixture = process.env.INDD_FIXTURE
  if (!fixture) return t.skip('INDD_FIXTURE not set')
  const { idml, warnings } = convert(fs.readFileSync(fixture), path.basename(fixture))
  assert.equal(String.fromCharCode(idml[0], idml[1]), 'PK')
  assert.ok(Array.isArray(warnings))
})
