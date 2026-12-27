import type { Level } from '@likecoin/docx-to-epub/idml'
import type { HeadingRow } from './docxToEpub.ts'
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

export type NavLevel = Level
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

type TitleRow = Pick<HeadingRow, 'index' | 'text' | 'level' | 'checked' | 'isHeading'>

/** The level most of the ticked titles have, 0 where none is ticked. */
export function levelOfMost(rows: Pick<TitleRow, 'level' | 'checked'>[]): Level | 0 {
  const counts = new Map<Level, number>()
  for (const { level, checked } of rows) {
    if (checked) { counts.set(level, (counts.get(level) ?? 0) + 1) }
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 0
}

/** The titles that go with their group: what was unticked alone stays so, unless all of them were. */
export function titlesToMove<T extends Pick<TitleRow, 'checked' | 'isHeading'>>(rows: T[]): T[] {
  const ticked = rows.filter(({ checked }) => checked)
  return ticked.length ? ticked : rows.filter(({ isHeading }) => isHeading)
}

/** A shorter title may be part of a longer one in the printed contents. */
const TOLD_LETTERS = 4
/** Tells whether the printed contents, given by its lines, has a title. */
export function contentsTeller(lines: string[]): (title: string) => boolean {
  const all = lines.map(wordsOf).join('')
  const entries = new Set(lines.map(line => wordsOf(line).replace(/\d+$/, '')))
  return (title) => {
    const words = wordsOf(title)
    return words.length < TOLD_LETTERS ? entries.has(words) : all.includes(words)
  }
}

interface LevelledGroup { given: Level, level: Level | 0, count: number, listed: number }
/** How deep the printed contents goes once groups of titles have other levels: to the deepest of those it lists. */
export function printedLevelNow(printed: NavLevel | null, groups: LevelledGroup[]): NavLevel | null {
  if (!printed || groups.every(({ given, level }) => given === level)) { return printed }
  const listed = groups.filter(({ given, count, listed }) => given <= printed && listed * 2 >= count).map(({ level }) => level)
  return (Math.max(0, ...listed) || printed) as NavLevel
}

export interface Part<T> { title: T, chapters: T[] }
/** The titles at the top with the chapters under each, as they stand now. */
export function outlineOfParts<T extends Pick<TitleRow, 'level' | 'checked'>>(rows: T[]): Part<T>[] {
  const parts: Part<T>[] = []
  for (const row of rows) {
    if (!row.checked) { continue }
    if (row.level === 1) { parts.push({ title: row, chapters: [] }) }
    else if (row.level === 2) { parts.at(-1)?.chapters.push(row) }
  }
  return parts
}
