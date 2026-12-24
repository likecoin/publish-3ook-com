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

export type InddErrorReason = 'not_indd' | 'unsupported' | 'incomplete' | 'other'

const INDD_SIGNATURE = [
  0x06, 0x06, 0xED, 0xF5, 0xD8, 0x1D, 0x46, 0xE5,
  0xBD, 0x31, 0xEF, 0xE7, 0xFE, 0x74, 0xB7, 0x1D,
]
const DAMAGED_MESSAGE = /^(?:file truncated|no object database|corrupt database|contiguous object)/

/**
 * Why a conversion failed. The signature is checked here because the
 * converter reports any very short file as truncated, whatever it holds.
 */
export function getInddErrorReason(message: string, bytes?: Uint8Array): InddErrorReason {
  // InDesign 1.x files have no signature, but the converter knows them.
  if (message.startsWith('not supported yet')) return 'unsupported'
  if (bytes && INDD_SIGNATURE.slice(0, bytes.length).some((byte, index) => bytes[index] !== byte)) {
    return 'not_indd'
  }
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
