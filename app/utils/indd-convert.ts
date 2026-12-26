import type { InddVersion } from './inddFailure'

const INDD_EXTENSION = /\.ind[dt]$/i
export const INDD_ACCEPT_ATTRIBUTE = '.indd,.indt'

export function isInddFileName(name: string): boolean {
  return INDD_EXTENSION.test(name)
}

export function toIdmlFileName(name: string): string {
  return name.replace(INDD_EXTENSION, '.idml')
}

export function dedupeFileNames(names: string[]): string[] {
  const used = new Set<string>()
  return names.map((name) => {
    const dot = name.lastIndexOf('.')
    const stem = dot > 0 ? name.slice(0, dot) : name
    const extension = dot > 0 ? name.slice(dot) : ''
    let candidate = name
    for (let n = 2; used.has(candidate); n += 1) {
      candidate = `${stem} (${n})${extension}`
    }
    used.add(candidate)
    return candidate
  })
}

export type InddErrorReason = 'not_indd' | 'unsupported' | 'newer' | 'incomplete' | 'memory' | 'unloaded' | 'other'

/** What reading the PDF fails with where a file that pdf.js needs could not be loaded. */
export const PDF_FILE_MISSING = 'a file needed to read the PDF could not be loaded'

const INDD_SIGNATURE = [
  0x06, 0x06, 0xED, 0xF5, 0xD8, 0x1D, 0x46, 0xE5,
  0xBD, 0x31, 0xEF, 0xE7, 0xFE, 0x74, 0xB7, 0x1D,
]
const BYTE_ORDER_OFFSET = 24 // 1 is little-endian
const VERSION_OFFSET = 29 // major version of the InDesign that saved the file
// Files of 22 are read too, but only a few were tried, so some may still fail.
const NEWEST_PROVEN_VERSION = 21
const NEWEST_READ_VERSION = 22
const DAMAGED_MESSAGE = /^(?:file truncated|no object database|corrupt database|contiguous object)/

const MINOR_VERSION_OFFSET = 33
const HEADER_LENGTH = 37

function isIndd(bytes: Uint8Array): boolean {
  return !INDD_SIGNATURE.slice(0, bytes.length).some((byte, index) => bytes[index] !== byte)
}

/** The version of the InDesign that saved the file, null where the file does not tell. */
export function getInddVersion(bytes: Uint8Array): InddVersion | null {
  if (bytes.length < HEADER_LENGTH || !isIndd(bytes)) { return null }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const isLittleEndian = bytes[BYTE_ORDER_OFFSET] === 1
  return { major: view.getUint32(VERSION_OFFSET, isLittleEndian), minor: view.getUint32(MINOR_VERSION_OFFSET, isLittleEndian) }
}

export async function readInddVersion(file: File): Promise<InddVersion | null> {
  try { return getInddVersion(new Uint8Array(await file.slice(0, HEADER_LENGTH).arrayBuffer())) }
  catch { return null }
}

export function isUntestedVersion(version: InddVersion | null): boolean {
  return !!version && version.major > NEWEST_PROVEN_VERSION
}

/** Whether the browser had no memory left, by the words of Chrome, Safari and Firefox. */
export function isMemoryError(message: string): boolean {
  return /out of memory|allocation failed|could not allocate|WebAssembly\.Memory\.grow/i.test(message)
}

/**
 * Why a conversion failed. The signature is checked here because the
 * converter reports any very short file as truncated, whatever it holds.
 */
export function getInddErrorReason(message: string, bytes?: Uint8Array): InddErrorReason {
  // InDesign 1.x files have no signature, but the converter knows them.
  if (message.startsWith('not supported yet')) return 'unsupported'
  if (isMemoryError(message)) return 'memory'
  if (message === PDF_FILE_MISSING) return 'unloaded'
  if (bytes && !isIndd(bytes)) return 'not_indd'
  // A format we cannot read yet looks the same to the converter as damage, or makes it stop.
  const version = bytes ? getInddVersion(bytes) : null
  const isCut = message.startsWith('file truncated') && (version?.major ?? 0) <= NEWEST_READ_VERSION
  if (!isCut && isUntestedVersion(version)) return 'newer'
  return DAMAGED_MESSAGE.test(message) ? 'incomplete' : 'other'
}

// Most serious first; this is also the display order.
const WARNING_PATTERNS = [
  ['content', /^(?:XML story|story|spread|master spread|item) \d+ (?:left out|contains itself|is nested)|: table left out/],
  ['endnote', /: endnote range \d+ /],
  ['hyperlink', /: hyperlink source \d+ /],
  ['orientation', /: text orientation /],
] as const

export type InddWarningKind = typeof WARNING_PATTERNS[number][0] | 'other'

export interface InddWarningGroup {
  kind: InddWarningKind
  count: number
}

/** Counts the converter's English warnings by what they mean to the user. */
export function groupInddWarnings(warnings: string[]): InddWarningGroup[] {
  const counts = new Map<InddWarningKind, number>()
  for (const warning of warnings) {
    const kind = WARNING_PATTERNS.find(([, pattern]) => pattern.test(warning))?.[0] ?? 'other'
    counts.set(kind, (counts.get(kind) ?? 0) + 1)
  }
  return [...WARNING_PATTERNS.map(([kind]) => kind), 'other' as const]
    .filter(kind => counts.has(kind))
    .map(kind => ({ kind, count: counts.get(kind)! }))
}
