import type { ParaInfo } from '@likecoin/docx-to-epub'
import type { Level } from '@likecoin/docx-to-epub/idml'
import { LEVELS } from './docxToEpub.ts'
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

/** What parts a subtitle for certain, as a space or a hyphen may be within a title. */
const SUBTITLE_SURE = /[：:｜|—–（(《〈]/u
/** Fewer letters than these, Chinese or others, may be in any text. */
const isTelling = (letters: string, least: [number, number]) => letters.length >= least[/\p{Script=Han}/u.test(letters) ? 0 : 1]

/** Whether any of the pages has a title, or it without its subtitle, null where there is no telling. Where not all is known that they have, `isSure` is false. */
export function isTitlePrinted(title: string, pages: string[], isSure = true): boolean | null {
  const printed = pages.map(wordsOf).filter(Boolean)
  const whole = wordsOf(title)
  const main = wordsOf(title.trim().split(SUBTITLE_SURE)[0]!)
  if (!printed.length || !isTelling(whole, [2, 4])) { return null }
  const names = [whole, ...(isTelling(main, [3, 8]) ? [main] : [])]
  return printed.some(page => names.some(name => page.includes(name))) || (isSure ? false : null)
}

/** A title page has fewer letters than this, and an imprint than that. */
const TITLE_PAGE_LETTERS = 300
const IMPRINT_LETTERS = 2500
const BOOK_NUMBER = /isbn|國際書號|国际书号/
/** Where there is no title to tell the front of the book by, so many pages may be it. */
const FRONT_PAGES = 6

/** What a page of the PDF says there and in the INDD. */
export interface PageText { letters: string, text: string, isContents: boolean, isImprint: boolean, hasLettering: boolean }

/** The texts that may have the title of the book: of its title pages, those up to its `first` title, and of its imprint. */
export function titlePagesOf(pages: PageText[], first: number | null): { texts: string[], isSure: boolean } {
  const isShort = ({ letters, text }: PageText, most: number) => Math.max(letters.length, wordsOf(text).length) <= most
  const front = pages.slice(0, first === null ? FRONT_PAGES : first + 1).filter(page => !page.isContents && isShort(page, TITLE_PAGE_LETTERS))
  const own = pages.filter(({ isImprint }) => isImprint)
  const imprint = own.length ? own : pages.filter(page => isShort(page, IMPRINT_LETTERS) && BOOK_NUMBER.test(wordsOf(page.text)))
  return {
    texts: [...new Set([...front, ...imprint])].flatMap(({ letters, text }) => [letters, text]),
    isSure: first !== null && front.length > 0 && own.length > 0 && !front.some(({ hasLettering }) => hasLettering),
  }
}

/** What is said of an author after the name: where they are from, or a name in another language. */
const ASIDE = /[（(《〈「【[][^）)》〉」】\]]*[）)》〉」】\]]|[@＠][^、，,；;／/&\n]*/gu
const authorsOf = (text: string) => text.replace(ASIDE, '').split(/[、，,；;／/&\n]/).map(wordsOf).filter(Boolean)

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

type TitleRow = Pick<HeadingRow<Level>, 'index' | 'text' | 'level' | 'checked' | 'isHeading'>

/** The level most of the ticked titles have, 0 where none is ticked. */
export function levelOfMost(rows: Pick<TitleRow, 'level' | 'checked'>[]): Level | 0 {
  const counts = new Map<Level, number>()
  for (const { level, checked } of rows) {
    if (checked) { counts.set(level, (counts.get(level) ?? 0) + 1) }
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 0
}

/** The titles that go with their group: what was unticked alone stays so. Where none is ticked, they are those that were `dropped` together, or that start ticked. */
export function titlesToMove<T extends Pick<TitleRow, 'index' | 'checked' | 'isHeading'>>(rows: T[], dropped?: ReadonlySet<number>): T[] {
  const ticked = rows.filter(({ checked }) => checked)
  return ticked.length ? ticked : rows.filter(({ index, isHeading }) => dropped?.has(index) ?? isHeading)
}

type Look = Pick<ParaInfo, 'styleName' | 'fontSizePt' | 'bold' | 'centered'>
const lookOf = ({ styleName, fontSizePt, bold, centered }: Look) => JSON.stringify([styleName, fontSizePt, bold, centered])
/** The groups with the titles that were found later, each in one that has a title set as it is, of its own level if there is any; one like none is left out. */
export function withFound<G extends { level: Level, own: number[] }>(groups: G[], found: { index: number, level: Level }[], infos: Look[]): G[] {
  const looks = new Map<string, G[]>()
  for (const group of groups) {
    for (const look of new Set(group.own.map(at => lookOf(infos[at]!)))) { looks.set(look, [...(looks.get(look) ?? []), group]) }
  }
  const grouped = new Set(groups.flatMap(({ own }) => own))
  const others = found.filter(({ index }) => infos[index] && !grouped.has(index)).map(({ index, level }) => {
    const alike = looks.get(lookOf(infos[index]!)) ?? []
    return { index, group: alike.find(group => group.level === level) ?? alike[0] }
  })
  return groups.map(group => ({ ...group, own: [...group.own, ...others.filter(one => one.group === group).map(({ index }) => index)].sort((a, b) => a - b) }))
}

/** A group of titles with the level the file gives it, the one it has now, and how many of its titles the printed contents lists. */
interface LevelledGroup { given: Level, level: Level | 0, titles: { text: string }[], listed: number }

/** How deep the printed contents goes once groups of titles have other levels: to the deepest of those it lists. */
export function printedLevelNow(printed: NavLevel | null, groups: LevelledGroup[]): NavLevel | null {
  if (!printed || groups.every(({ given, level }) => given === level)) { return printed }
  // One that has its level still speaks for it, however few of its titles were found in the contents.
  const told = groups.filter(({ given, level, titles, listed }) => given <= printed && (given === level || listed * 2 >= titles.length)).map(({ level }) => level)
  return (Math.max(0, ...told) || printed) as NavLevel
}

const missingIn = (levels: (Level | 0)[], top: number): Level[] =>
  LEVELS.filter(level => !levels.includes(level) && level >= top && level < Math.max(...levels))
/** What a new level of a group does to the others: the levels it leaves without titles, and the first title of a group it was apart from. */
export function levelNotes(group: LevelledGroup, groups: LevelledGroup[]): { missing: Level[], same: string | null } {
  if (group.level === group.given) { return { missing: [], same: null } }
  const given = groups.map(one => one.given)
  const top = Math.min(...given)
  const before = missingIn(given, top)
  const same = group.level ? groups.find(one => one.level === group.level && one.given !== group.given) : undefined
  return { missing: missingIn(groups.map(({ level }) => level), top).filter(level => !before.includes(level)), same: same?.titles[0]?.text ?? null }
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

export interface PartLine<T> { title: T, isChapter: boolean, move: 'h1' | 'h2' | null }
/**
 * The parts, given by their indexes, and their chapters one after another. Only the last chapter of the last part can leave it, and what follows go into it:
 * any other would take the chapters after it along.
 */
export function partLines<T extends { index: number }>(parts: Part<T>[], given: ReadonlySet<number>): PartLine<T>[] {
  const last = parts.findLastIndex(({ title }) => given.has(title.index))
  return parts.flatMap(({ title, chapters }, i): PartLine<T>[] => [
    { title, isChapter: false, move: last >= 0 && i === last + 1 && !chapters.length ? 'h2' : null },
    ...chapters.map((chapter): PartLine<T> => ({ title: chapter, isChapter: true, move: i === last && chapter === chapters.at(-1) ? 'h1' : null })),
  ])
}
