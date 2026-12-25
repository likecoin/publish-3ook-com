import type { ParaInfo, StructureLabel } from '@likecoin/docx-to-epub'
import { isNumberedTitle } from '@likecoin/docx-to-epub/rules'
import { applyUserEdits, headingCandidates, labelChapterNumbers } from './docxToEpub.ts'
import type { HeadingCandidate, HeadingRow } from './docxToEpub.ts'

export const PDF_ACCEPT = '.pdf,application/pdf'

type Role = StructureLabel['role']

const MB = 1024 * 1024
/** Files above these may take more memory than a browser gives one page. */
export const INDD_SIZE_ADVISED = 200 * MB
export const PDF_SIZE_ADVISED = 300 * MB

export function isPdfFileName(name: string): boolean {
  return /\.pdf$/i.test(name)
}

const TITLE_MAX_CHARS = 60
const LARGER = 1.15

const SENTENCE_END = /[。．！？!?][」』”’"'）)\]】]*$/u
const QUOTED = /^(?:\s*(?:「(?:[^「」]|「[^「」]*」)*」|『[^『』]*』|“[^“”]*”|‘[^‘’]*’|"[^"]*"))+$/u
// A full stop in Latin text may be of an abbreviation, so it takes a few words.
const LATIN_SENTENCE = /^(?:\S+\s+){2,}\S*[a-z]{2,}(?<!\b(?:etc|jr|sr|dr|mr|mrs|ms|st|inc|ltd|co|vol|no))\.["'”’)]*$/iu

/** Whether a line reads as something said, and not as a title. */
export function isSpoken(text: string): boolean {
  const line = text.trim()
  return SENTENCE_END.test(line) || QUOTED.test(line) || LATIN_SENTENCE.test(line)
}

/**
 * What the numbering and AI make of a book's titles. Those of the file itself stand; what else reads as a
 * sentence starts unticked, and so does all that AI adds where `isTrusted`.
 */
export function reviewTitles(paragraphs: ParaInfo[], labels: StructureLabel[], isTrusted: boolean) {
  const { labels: reviewed, numbered, doubtful } = labelChapterNumbers(paragraphs, labels, isTrusted)
  // A chapter's number, or the file itself, tells a title however it reads.
  const known = new Set([
    ...labelChapterNumbers(paragraphs, [], isTrusted).numbered,
    ...paragraphs.filter(({ headingLevel, text }) => headingLevel || isNumberedTitle(text)).map(({ index }) => index),
  ])
  const candidates = headingCandidates(paragraphs, reviewed, isTrusted).map((row): HeadingCandidate => ({
    ...row,
    ...(row.source === 'ai' && numbered.has(row.index) && { source: 'number' }),
    isHeading: row.isHeading && !doubtful.has(row.index) && (known.has(row.index) || !isSpoken(row.text)),
  }))
  return {
    candidates,
    // What starts unticked must stay out of the book too, even where the file's own titles stand.
    labels: applyUserEdits(isTrusted ? [] : reviewed, new Map(candidates.filter(row => !row.isHeading).map(({ index }) => [index, 'body']))),
  }
}

/** The titles someone ticked one by one that another look by AI no longer lists. */
export function confirmedTitles(rows: HeadingRow[], settled: Set<number>, listed: { index: number }[]): HeadingCandidate[] {
  const shown = new Set(listed.map(({ index }) => index))
  return rows
    .filter(({ index, checked }) => checked && settled.has(index) && !shown.has(index))
    .map(({ checked: _checked, ...row }) => row)
}

/**
 * The edits that outlast another look by AI: those made one by one. A title goes with its row, or it would
 * stay in the book unseen, while what was turned down stays so for when AI names it again.
 */
export function keptEdits(edits: Map<number, Role>, settled: Set<number>, listed: { index: number }[]): Map<number, Role> {
  const shown = new Set(listed.map(({ index }) => index))
  return new Map([...edits].filter(([index, role]) => settled.has(index) && (role === 'body' || shown.has(index))))
}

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
