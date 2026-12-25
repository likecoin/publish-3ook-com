import type { ParaInfo } from '@likecoin/docx-to-epub'
import type { HeadingCandidate } from './docxToEpub'

export const PDF_ACCEPT = '.pdf,application/pdf'

const MB = 1024 * 1024
/** Files above these may take more memory than a browser gives one page. */
export const INDD_SIZE_ADVISED = 200 * MB
export const PDF_SIZE_ADVISED = 300 * MB

export function isPdfFileName(name: string): boolean {
  return /\.pdf$/i.test(name)
}

const TITLE_MAX_CHARS = 60
const LARGER = 1.15

/** Short lines in larger print that nothing took for a title, listed unticked so that whoever makes the book can. */
export function possibleTitles(paragraphs: ParaInfo[], known: { index: number }[]): HeadingCandidate[] {
  const chars = new Map<number, number>()
  for (const { fontSizePt, text } of paragraphs) {
    if (fontSizePt) { chars.set(fontSizePt, (chars.get(fontSizePt) ?? 0) + text.length) }
  }
  const usual = [...chars].sort((a, b) => b[1] - a[1])[0]?.[0] ?? Infinity
  const listed = new Set(known.map(({ index }) => index))
  return paragraphs
    .filter(({ index, text, fontSizePt, inTable }) => (
      !listed.has(index) && !inTable && (fontSizePt ?? 0) >= usual * LARGER && text.trim() && Array.from(text.trim()).length <= TITLE_MAX_CHARS
    ))
    .map(({ index, text }) => ({ index, text, level: 1, source: 'number', isHeading: false }))
}
