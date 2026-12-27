import { lettersOf } from './inddRanges.ts'

// What the files tell of a book, held against what its maker typed, before the titles are looked over.

const wordsOf = (text: string) => lettersOf(text).toLowerCase()

const SUBTITLE_MARK = /[\s：:｜|—–―\-（(《〈]/gu
/** A title, and what it is without its subtitle, wherever that may begin. */
const titlesOf = (title: string) => {
  const trimmed = title.trim()
  return [trimmed, ...[...trimmed.matchAll(SUBTITLE_MARK)].map(({ index }) => trimmed.slice(0, index))].map(wordsOf).filter(Boolean)
}

/** One that only lacks the subtitle of the other is the same. */
export function isSameTitle(one: string, other: string): boolean {
  return titlesOf(one).includes(wordsOf(other)) || titlesOf(other).includes(wordsOf(one))
}

const authorsOf = (text: string) => text.split(/[、，,；;／/&\n]/).map(wordsOf).filter(Boolean)

/** Whether every author in print was typed too. */
export function hasAuthors(typed: string, printed: string): boolean {
  const names = authorsOf(typed)
  return authorsOf(printed).every(name => names.includes(name))
}

/** The reports of a reading that the INDD and the PDF are not of one version. */
const VERSION_CODES = ['versions-differ', 'pdf-differs', 'file-pair-differs']
export const isOfVersions = ({ code }: { code: string }) => VERSION_CODES.includes(code)

export type NavLevel = 1 | 2 | 3 | 4
const NAV_LEVEL_UNTOLD: NavLevel = 2

/** How deep the contents of the EPUB go: as in print, or two levels where print does not tell. */
export const suggestNavLevel = (printed: NavLevel | null | undefined): NavLevel => printed ?? NAV_LEVEL_UNTOLD

/** The deepest level the book has titles of that is within `depth`, or its highest, without which the contents would be empty. */
export function navLevelWithin(depth: NavLevel, levels: NavLevel[]): NavLevel {
  return levels.findLast(level => level <= depth) ?? levels[0] ?? depth
}

/** Whether that depth is a guess that leaves titles out. */
export function isNavLevelUnsure(printed: NavLevel | null | undefined, levels: number[]): boolean {
  return !printed && levels.some(level => level > NAV_LEVEL_UNTOLD)
}
