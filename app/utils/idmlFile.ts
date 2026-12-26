import type JSZip from 'jszip'
import { ZIP_LOCAL_HEADER, startsWith } from './ebookType.ts'
import { isMemoryError } from './indd-convert.ts'
import { InddConversionError, toErrorMessage } from './indd-worker-run.ts'
import { stemOf } from './inddFiles.ts'

const NEEDED_PARTS = ['Resources/Styles.xml', 'Resources/Preferences.xml']

export const isIdmlFileName = (name: string) => /\.idml$/i.test(name)

/**
 * Leaves out one of an INDD and an IDML of the same name, which would put the book in twice: that which was there
 * before, or the IDML where both are new, as the INDD is what the page is for. `instead` are the names of those
 * that the ones left out gave way to.
 */
export function withoutDoubles<T extends { name: string }>(files: T[], before: T[]): { files: T[], instead: string[] } {
  const keyOf = ({ name }: T) => stemOf(name).toLowerCase()
  const isNew = (file: T) => !before.includes(file)
  const dropped = new Set<T>()
  const instead: string[] = []
  for (const key of new Set(files.map(keyOf))) {
    const own = files.filter(file => keyOf(file) === key)
    const idmls = own.filter(({ name }) => isIdmlFileName(name))
    const indds = own.filter(file => !idmls.includes(file))
    if (!idmls.length || !indds.length) { continue }
    const [kept, left] = idmls.some(isNew) && !indds.some(isNew) ? [idmls, indds] : [indds, idmls]
    for (const file of left) { dropped.add(file) }
    instead.push(...kept.map(({ name }) => name))
  }
  return { files: files.filter(file => !dropped.has(file)), instead }
}

/** Whether a file is a zip, as an IDML is and an INDD is not, whatever its name says. */
export async function isZip(file: Blob): Promise<boolean> {
  try { return startsWith(new Uint8Array(await file.slice(0, ZIP_LOCAL_HEADER.length).arrayBuffer()), ZIP_LOCAL_HEADER) }
  catch { return false }
}

/** The bytes of a zip once it is known to be an IDML; it fails as an INDD does in its conversion. */
export async function readIdmlFile(file: Blob): Promise<Uint8Array<ArrayBuffer>> {
  const idml = new Uint8Array(await file.arrayBuffer())
  const fail = (reason: 'not_indd' | 'incomplete', error = 'The file is no IDML') => new InddConversionError({ ok: false, error, reason, name: 'IdmlError' })
  const { default: Zip } = await import('jszip')
  let zip: JSZip
  // All of it is unpacked, as damage would else only show once it is read, with no file to name.
  try { zip = await Zip.loadAsync(idml, { checkCRC32: true }) }
  catch (error) { throw isMemoryError(toErrorMessage(error)) ? error : fail('incomplete') }
  if (!zip.file('designmap.xml')) { throw fail('not_indd', 'designmap.xml is not in the IDML') }
  const missing = NEEDED_PARTS.find(path => !zip.file(path))
  if (missing) { throw fail('incomplete', `${missing} is not in the IDML`) }
  return idml
}
