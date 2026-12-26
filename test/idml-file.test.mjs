import test from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'

import { isIdmlFileName, isZip, readIdmlFile, withoutDoubles } from '../app/utils/idmlFile.ts'

const zipOf = async (...names) => {
  const zip = new JSZip()
  for (const name of names) { zip.file(name, '<a/>'.repeat(500)) }
  return zip.generateAsync({ type: 'uint8array' })
}
const reasonOf = async bytes => readIdmlFile(new Blob([bytes])).then(() => 'read', ({ reason }) => reason)

test('an IDML is known by its name and by what it holds', async () => {
  assert.equal(isIdmlFileName('a.IDML'), true)
  assert.equal(isIdmlFileName('a.idml.zip'), false)
  const idml = await zipOf('mimetype', 'designmap.xml', 'Resources/Styles.xml', 'Resources/Preferences.xml')
  assert.deepEqual(await readIdmlFile(new Blob([idml])), idml)
  assert.equal(await reasonOf(idml.slice(0, idml.length / 2)), 'incomplete')
  const damaged = idml.slice()
  damaged[60] ^= 0xFF
  assert.equal(await reasonOf(damaged), 'incomplete')
  assert.equal(await reasonOf(await zipOf('designmap.xml')), 'incomplete')
  assert.equal(await reasonOf(await zipOf('word/document.xml')), 'not_indd')
  assert.equal(await isZip(new Blob([idml])), true)
  assert.equal(await isZip(new Blob(['hello'])), false)
  assert.equal(await isZip(new Blob()), false)
})

test('of an INDD and an IDML of the same name, the newer stays, or the INDD', () => {
  const [indd, idml, other] = ['1.indd', '1.idml', '2.idml'].map(name => ({ name }))
  const names = (files, before) => {
    const { files: kept, instead } = withoutDoubles(files, before)
    return [kept.map(({ name }) => name), instead]
  }
  assert.deepEqual(names([idml, indd, other], []), [['1.indd', '2.idml'], ['1.indd']])
  assert.deepEqual(names([indd, other, idml], [indd, other]), [['2.idml', '1.idml'], ['1.idml']])
  assert.deepEqual(names([idml, indd], [idml]), [['1.indd'], ['1.indd']])
  assert.deepEqual(names([indd, { name: '1.IDML' }, { name: '1.indt' }], [indd]), [['1.indd', '1.indt'], ['1.indd', '1.indt']])
  assert.deepEqual(names([{ name: 'A1.indd' }, { name: 'a1 .idml' }], []), [['A1.indd'], ['A1.indd']])
  assert.deepEqual(names([indd, other], []), [['1.indd', '2.idml'], []])
})
