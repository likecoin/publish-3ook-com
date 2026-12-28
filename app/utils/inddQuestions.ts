import type { ParaInfo } from '@likecoin/docx-to-epub'
import type { Level } from '@likecoin/docx-to-epub/idml'
import { LEVELS } from './docxToEpub.ts'
import type { HeadingRow } from './docxToEpub.ts'
import { lettersOf } from './inddRanges.ts'

// What the files tell of a book, held against what its maker typed, before the titles are looked over.

/** Letters that are written in two ways, each after the one it is taken for. */
const VARIANTS = new Map(['貓猫', '裡裏', '台臺', '為爲', '群羣', '麵麪', '線綫', '衛衞', '啟啓', '啟啔', '教敎', '強强', '戶户戸', '黃黄', '內内', '產産', '峰峯', '床牀', '絕絶', '雞鷄', '淨净凈', '污汙', '溫温', '錄録', '綠緑', '歷歴', '真眞', '青靑', '說説', '著着', '眾衆', '鄉鄕', '查査', '麼麽', '秘祕', '痴癡', '嘆歎', '畫畵', '吃喫'].flatMap(([one, ...others]) => others.map(other => [other, one!] as const)))
/** The words of a text without its spaces and signs, each letter in one of its ways to be written. */
export const wordsOf = (text: string) => lettersOf(text).toLowerCase().replace(/\p{Script=Han}/gu, letter => VARIANTS.get(letter) ?? letter)

const SUBTITLE_MARK = /[\s：:｜|—–―\-（(《〈]/gu
/** In other languages a space or a hyphen is within any title, so only one between spaces parts it. */
const SUBTITLE_MARK_LATIN = /\s[-–]\s|[：:｜|—–―（(《〈]/gu
/** A title, and what it is without its subtitle, wherever that may begin. */
const titlesOf = (title: string) => {
  const trimmed = title.trim()
  const mark = /\p{Script=Han}/u.test(trimmed) ? SUBTITLE_MARK : SUBTITLE_MARK_LATIN
  return [trimmed, ...[...trimmed.matchAll(mark)].map(({ index }) => trimmed.slice(0, index))].map(wordsOf).filter(Boolean)
}

/** One that only lacks the subtitle of the other is the same. */
export function isSameTitle(one: string, other: string): boolean {
  return titlesOf(one).includes(wordsOf(other)) || titlesOf(other).includes(wordsOf(one))
}

/** Whether what was typed is the title in print, with its subtitle or without, and not the subtitle alone or with another. */
export const isTitleOf = (typed: string, title: string, full: string): boolean => wordsOf(typed) === wordsOf(title) || isSameTitle(typed, full)

/** So many Chinese letters that begin the name of a publisher are its name in short, as fewer may begin that of another. */
const PUBLISHER_SHORT = 4
/** What the name in short may lack: the kind of company, and where that is. */
const COMPANY_REST = /^社?(?:香港|台灣|國際|文化|傳播|傳媒|媒體|出版社?|事業|企業|集團|股份|有限|責任|公司)*$/u
/** The kind of company at the end of a name in other languages. */
const COMPANY_LATIN = /(?:[\s,]+(?:Co|Company|Ltd|Limited|Inc|Incorporated|LLC|PLC|Corp|Corporation)\.?)+$/i
/** Another body, whose press has a name that begins with its own. */
const INSTITUTION = /(?:大學|中心|[院所局會館])$/u
/** Whether what was typed is a name of the publisher in print, or that without the kind of company at its end. */
export function isPublisherOf(typed: string, name: string): boolean {
  const [own, whole] = [wordsOf(typed), wordsOf(name)]
  if (isSameTitle(typed, name)) { return true }
  if (own && (own === wordsOf(name.trim().replace(COMPANY_LATIN, '')) || whole === wordsOf(typed.trim().replace(COMPANY_LATIN, '')))) { return true }
  if ((own.match(/\p{Script=Han}/gu)?.length ?? 0) < PUBLISHER_SHORT || !whole.startsWith(own)) { return false }
  const rest = whole.slice(own.length)
  if (rest.startsWith('社') && !own.endsWith('出版')) { return false }
  return COMPANY_REST.test(rest) && !(rest.startsWith('出版') && INSTITUTION.test(own))
}

/** What parts a subtitle for certain, as a space or a hyphen may be within a title. */
const SUBTITLE_SURE = /[：:｜|—–―（(《〈》〉]/u
/** Fewer letters than these, Chinese or others, may be in any text. */
const isTelling = (letters: string, least: [number, number]) => letters.length >= least[/\p{Script=Han}/u.test(letters) ? 0 : 1]
const firstPart = (title: string, mark: RegExp) => title.split(mark).map(wordsOf).find(Boolean) ?? ''

/** A title of so many letters is seldom part of another, and is known within a line. */
const isLong = (letters: string) => isTelling(letters, [6, 12])
/** Whether a title takes up lines of a text by itself. */
function isOnLines(text: string, title: string): boolean {
  const lines = text.split('\n').map(wordsOf).filter(Boolean)
  return lines.some((_, from) => {
    let said = ''
    for (let at = from; at < lines.length && said.length < title.length; at += 1) { said += lines[at] }
    return said === title
  })
}
/** Whether all of a word, or each Chinese letter in whatever order, is in a text. */
const hasPieces = (text: string, word: string) => (/\p{Script=Han}/u.test(word) ? [...word].every(letter => text.includes(letter)) : text.includes(word))

/** What a page of the PDF says there and in the INDD, which has a line for each paragraph. */
export interface PageText { letters: string, text: string, isContents: boolean, isImprint: boolean, hasArt: boolean }
/** The texts of the title pages and the imprint, those of all pages at the front, and whether the first are all there is to look at. */
export interface TitleTexts { own: string[], near: string[], isSure: boolean }

/** A title page has fewer letters than this. */
const TITLE_PAGE_LETTERS = 300
/** The title page is among so many pages, even where one before it seems to have a title of the text. */
const FRONT_PAGES = 6

/** Where the title of the book is to be looked for: on the pages before the `first` title of its text, and in its imprint. */
export function titleTextsOf(pages: PageText[], first: number | null): TitleTexts {
  const textsOf = (some: PageText[]) => some.flatMap(({ letters, text }) => [letters, text]).filter(wordsOf)
  const before = pages.slice(0, first ?? 0).filter(({ isContents }) => !isContents)
  // The imprint is long and known by itself.
  const front = before.filter(({ isImprint }) => !isImprint).filter(({ letters, text }) => Math.max(letters.length, wordsOf(text).length) <= TITLE_PAGE_LETTERS)
  const imprint = pages.filter(({ isImprint }) => isImprint)
  return {
    own: textsOf([...new Set([...front, ...imprint])]),
    near: textsOf(pages.slice(0, Math.max(FRONT_PAGES, first ?? 0))),
    isSure: textsOf(front).length > 0 && front.length === before.filter(({ isImprint }) => !isImprint).length && imprint.length > 0 && !before.some(({ hasArt }) => hasArt),
  }
}

/**
 * Whether a title, or it without its subtitle, is on the title pages or in the imprint. Null where there is no telling:
 * not all that they have is known, or its letters are at the front in some other order, without the rest or within other words.
 */
export function isTitlePrinted(title: string, { own, near, isSure }: TitleTexts): boolean | null {
  const [whole, main, least] = [wordsOf(title), firstPart(title, SUBTITLE_SURE), firstPart(title, SUBTITLE_MARK)]
  if (!isTelling(whole, [2, 4])) { return null }
  const names = [whole, ...(isTelling(main, [3, 8]) ? [main] : [])]
  if (own.some(text => names.some(name => isOnLines(text, name)) || (isLong(whole) && wordsOf(text).includes(whole)))) { return true }
  const isNear = [...own, ...near].map(wordsOf).some(text => hasPieces(text, least))
  return isSure && !isNear ? false : null
}

/** What is said of an author after the name: where they are from, or a name in another language. */
const ASIDE = /[（(《〈「【[][^）)》〉」】\]]*[）)》〉」】\]]|[@＠][^、，,；;／/&\n]*/gu
const authorsOf = (text: string) => text.replace(ASIDE, '').split(/[、，,；;／/&\n]|\s+and\s+/i).map(wordsOf).filter(Boolean)

/** Names joined by 與 or 和 are parted only where the other text has each, as these may be within a name. */
function partedBy(names: string[], others: string[]): string[] {
  return names.flatMap((name) => {
    const parts = name.split(/[與和及]/)
    return !others.includes(name) && parts.every(part => others.includes(part)) ? parts : [name]
  })
}

/** Whether every author in print was typed too. */
export function hasAuthors(typed: string, printed: string): boolean {
  const [own, inPrint] = [authorsOf(typed), authorsOf(printed)]
  const names = partedBy(own, inPrint)
  return partedBy(inPrint, own).every(name => names.includes(name))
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
/** How a line is set. */
export const lookOf = ({ styleName, fontSizePt, bold, centered }: Look) => JSON.stringify([styleName, fontSizePt, bold, centered])
/** The groups with the titles that were found later, each in one that has a title set as it is, of its own level if there is any; one like none is left out. */
export function withFound<G extends { level: Level, own: number[], isSection?: true }>(groups: G[], found: { index: number, level: Level }[], infos: Look[]): G[] {
  const looks = new Map<string, G[]>()
  // A line set as the numbers of sections are is no such number.
  for (const group of groups.filter(({ isSection }) => !isSection)) {
    for (const look of new Set(group.own.map(at => lookOf(infos[at]!)))) { looks.set(look, [...(looks.get(look) ?? []), group]) }
  }
  const grouped = new Set(groups.flatMap(({ own }) => own))
  const others = found.filter(({ index }) => infos[index] && !grouped.has(index)).map(({ index, level }) => {
    const alike = looks.get(lookOf(infos[index]!)) ?? []
    return { index, group: alike.find(group => group.level === level) ?? alike[0] }
  })
  return groups.map(group => ({ ...group, own: [...group.own, ...others.filter(one => one.group === group).map(({ index }) => index)].sort((a, b) => a - b) }))
}

/** A group of titles with the level the file gives it and the one it has now. */
interface LevelledGroup { given: Level, level: Level | 0, titles: { text: string }[] }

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
