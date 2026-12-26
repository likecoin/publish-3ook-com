import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { PDF_FILE_MISSING, getInddErrorReason } from '../app/utils/indd-convert.ts'
import { knownMessage } from '../app/utils/inddMessages.ts'

const ROOT = path.join(fileURLToPath(import.meta.url), '../..')

// nuxt.config.ts copies these folders to the site, and one that an upgrade moved would only be missed by readers.
test('pdf.js has what it loads where the site takes it from, with the licences', () => {
  for (const [folder, name] of [['cmaps', 'Adobe-CNS1-UCS2.bcmap'], ['iccs', 'CGATS001Compat-v2-micro.icc'], ['standard_fonts', 'FoxitSymbol.pfb'], ['wasm', 'qcms_bg.wasm']]) {
    const files = fs.readdirSync(path.join(ROOT, 'node_modules/pdfjs-dist', folder))
    assert.ok(files.includes(name), `${folder}/${name}`)
    assert.ok(files.some(file => file.startsWith('LICENSE')), `${folder}/LICENSE`)
  }
})

test('a file that pdf.js could not load is a reason of its own, told in the records', () => {
  assert.equal(getInddErrorReason(PDF_FILE_MISSING), 'unloaded')
  assert.equal(knownMessage(PDF_FILE_MISSING)?.text, PDF_FILE_MISSING)
})
