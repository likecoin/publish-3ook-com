import type { ReportItem } from '@likecoin/docx-to-epub'
import { parseChineseNumber } from '@likecoin/docx-to-epub/rules'

/** What is known of an INDD file and the PDF it is taken with, for the order and the pairs to be told and corrected. */
export interface FileRow {
  name: string
  /** The numbers of its pages, as InDesign has them. */
  pages: string[]
  pdf: string | null
  pdfPages: number
  /** The bytes of the INDD and of the PDF, by which a copy of both is told. */
  sizes?: string
  /** The share of its text that the PDF has, null where that is not known. */
  likeness: number | null
  /** Its pages in a PDF of the whole book, null where they are not known; left out where it has a PDF of its own. */
  range?: string | null
  /** Where its text was found, for one with no range. */
  places?: string[]
  isOverlapping?: boolean
  /** Whether the pages of its own PDF are two of the book each, left out where that is not known. */
  isInSpreads?: boolean
}

export type FileProblem = 'no-pdf' | 'wrong-pdf' | 'unlike-pdf' | 'unproved-pdf' | 'fewer-pdf-pages' | 'more-pdf-pages' | 'pages-overlap' | 'pages-missing' | 'same-pages' | 'no-range' | 'repeated-range' | 'unsure-range' | 'overlapping-range' | 'wrong-range'
/** What a file is told of, `others` being the names or the numbers to fill in. */
export interface FileNote { problem: FileProblem, name: string, other?: string }

/** Nothing is read with one of these. */
export const BLOCKING_PROBLEMS: ReadonlySet<FileProblem> = new Set(['no-pdf', 'wrong-pdf', 'no-range', 'repeated-range', 'unsure-range', 'overlapping-range', 'wrong-range'])
/** Below this a PDF is of something else, and below the next one maybe of another version. */
export const WRONG = 0.5
export const UNLIKE = 0.8

// Also within a word, as BookCover or CoverFinal, but for those of another meaning, as Discovery and Coverage.
const COVER_NAME = /(?<!dis|(?<![a-z])(?:re|un|under))cover(?!(?:age|ed|ing|t|dale)(?![a-z]))|jacket|封面|封底|書衣|书衣/i
/** Another word begins with a capital, as in CoverEd2 and CoverT1. */
const CAPITAL_AFTER_COVER = /[Cc]over(?=[A-Z])/g
const COVER_PAGES_MAX = 4
/** A jacket laid flat is so many times as wide as a page of the book. */
export const COVER_WIDER = 1.5

export const stemOf = (name: string) => name.replace(/\.[^.]*$/, '').trim()
const CHINESE = '[〇零一二兩两三四五六七八九十百千廿卅]+'
const COUNTED = new RegExp(`(?<=第\\s*|附[錄录]\\s*)${CHINESE}|^${CHINESE}(?=$|[\\s\\p{P}章部卷篇回冊册輯辑節节集])|(?<=[卷篇冊册輯辑])${CHINESE}(?=$|[\\s\\p{P}])`, 'gu')
/** The volumes of a book in two or three, as 上冊 and （下）. */
const VOLUME = /[上中下](?=[冊册卷篇集輯辑])|(?<=[\s\p{P}])[上中下](?=$|[\s\p{P}])/gu
/** A name with the numbers it is counted by in digits, as 第十一章 comes after 第二章. */
const inDigits = (name: string) => name.replace(COUNTED, one => String(parseChineseNumber(one) ?? one)).replace(VOLUME, one => String('上中下'.indexOf(one) + 1))
const partNamed = (words: string) => new RegExp(`(?<=^|[\\s\\p{P}])(?:${words})(?=$|[\\s\\p{P}\\d]|${CHINESE})`, 'u')
const FRONT = partNamed('(?:[自代總总原]|推薦|推荐|再版|新版|作者|譯者|译者|編者|编者)?序[言文]?|前言|引言|導言|导言|導論|导论|緒論|绪论|目[錄录次]|扉頁|扉页|書名頁|书名页|凡例|獻詞|献词|題詞|题词')
const BACK = partNamed('(?:譯|译|編|编)?[後后][記记]|跋|附[錄录]|結語|结语|尾聲|尾声|索引|參考書目|参考书目|參考文獻|参考文献|鳴謝|鸣谢|作者簡介|作者简介|版權頁?|版权页?')
/** Whether a file is before the chapters, among them or after, by its name; one that begins with a number goes by that. */
function placeByName(name: string): number {
  const said = inDigits(name)
  const isAt = (at: number) => at >= 0 && !/\d/.test(said.slice(0, at))
  return isAt(said.search(FRONT)) ? 0 : isAt(said.search(BACK)) ? 2 : 1
}
export const byName = (a: string, b: string) => placeByName(stemOf(a)) - placeByName(stemOf(b)) || inDigits(stemOf(a)).localeCompare(inDigits(stemOf(b)), 'zh-Hant', { numeric: true })

export const isCounted = (name: string) => /\d/.test(inDigits(stemOf(name)))

const ROMAN: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 }
/** Where a page number stands: those in Roman numerals, as of prefaces, come before the rest. */
function placeOf(page: string): number | null {
  if (/^\d+$/.test(page)) { return Number(page) }
  if (!/^[ivxlcdm]+$/i.test(page)) { return null }
  const digits = Array.from(page.toLowerCase(), one => ROMAN[one]!)
  return digits.reduce((sum, own, i) => sum + (own < (digits[i + 1] ?? 0) ? -own : own), 0) - 10000
}
function spanOf({ pages }: Pick<FileRow, 'pages'>): [number, number] | null {
  // A half title may be page 1 and what follows it page ii.
  const isRoman = (page?: string) => !/^\d+$/.test(page ?? '')
  const places = (isRoman(pages.at(-1)) ? pages.filter(isRoman) : pages).map(placeOf)
  const [first, last] = [places[0] ?? null, places.at(-1) ?? null]
  return first === null || last === null || last < first ? null : [first, last]
}

/** The PDF for each INDD by its name, then by what number its name begins with, then by its count of pages, where only one has it. */
export function suggestPairs(indds: { name: string, count: number }[], pdfs: { name: string, count: number }[]): (string | null)[] {
  const left = new Set(pdfs)
  const found = indds.map((): string | null => null)
  const rules: ((indd: { name: string, count: number }, pdf: { name: string, count: number }) => boolean)[] = [
    (indd, pdf) => stemOf(indd.name).toLowerCase() === stemOf(pdf.name).toLowerCase(),
    (indd, pdf) => !!numberOf(indd.name) && numberOf(indd.name) === numberOf(pdf.name),
    (indd, pdf) => indd.count === pdf.count,
  ]
  for (const rule of rules) {
    const open = indds.flatMap((indd, at) => found[at] === null ? [{ indd, at }] : [])
    const matches = open.map(({ indd, at }) => ({ at, own: [...left].filter(pdf => rule(indd, pdf)) }))
    for (const { at, own } of matches) {
      if (own.length !== 1 || matches.some(other => other.at !== at && other.own.includes(own[0]!))) { continue }
      found[at] = own[0]!.name
      left.delete(own[0]!)
    }
  }
  return found
}
const numberOf = (name: string) => /^\D{0,3}(\d+)/.exec(stemOf(name))?.[1]?.replace(/^0+(?=\d)/, '')

/** Whether files share numbers, as where each chapter begins at 1 again, so that these tell no order. */
function isRestarted(rows: Pick<FileRow, 'pages'>[]): boolean {
  const starts = rows.map(spanOf).filter(span => span !== null).map(([first]) => first)
  return rows.some(row => !spanOf(row)) || new Set(starts).size < starts.length
}

/** The files in the order of the numbers of their pages, or of their names where these begin anew or are not known. */
export function inOrder<T extends Pick<FileRow, 'name' | 'pages'>>(rows: T[]): T[] {
  const sorted = [...rows].sort((a, b) => byName(a.name, b.name))
  return isRestarted(rows) ? sorted : sorted.sort((a, b) => spanOf(a)![0] - spanOf(b)![0])
}

/** Whether a file is of the cover, which the EPUB has as an image. */
export function isCoverFile({ name, count, width }: { name: string, count: number, width: number }, usual: number): boolean {
  return count <= COVER_PAGES_MAX && (COVER_NAME.test(stemOf(name).replace(CAPITAL_AFTER_COVER, '$& ')) || width >= usual * COVER_WIDER)
}

/** Whether a PDF has about half as many pages as its INDD, as one of spreads does. */
export const isAboutHalf = (pages: number, pdfPages: number) => pdfPages < pages && pdfPages >= pages / 2 && pdfPages <= pages / 2 + 1

/** What to look at before the files are read as one, those in the way first. */
export function fileNotes(rows: FileRow[]): FileNote[] {
  const pairs = rows.flatMap(({ name, pages, pdf, pdfPages, likeness, range, places = [], isOverlapping, isInSpreads = true }): FileNote[] => {
    if (range === null) { return [places.length ? { problem: places.length > 1 ? 'repeated-range' : 'unsure-range', name, other: places.join('、') } : { problem: 'no-range', name }] }
    if (isOverlapping) { return [{ problem: 'overlapping-range', name }] }
    if (range && likeness !== null && likeness < WRONG) { return [{ problem: 'wrong-range', name, other: range }] }
    if (!pdf) { return [{ problem: 'no-pdf', name }] }
    if (likeness !== null && likeness < WRONG) { return [{ problem: 'wrong-pdf', name, other: pdf }] }
    const counts = `${pages.length}／${pdfPages}`
    const isSpreads = isInSpreads && isAboutHalf(pages.length, pdfPages)
    return [
      ...(likeness === null ? [{ problem: 'unproved-pdf' as const, name, other: pdf }] : []),
      ...(likeness !== null && likeness < UNLIKE ? [{ problem: 'unlike-pdf' as const, name, other: pdf }] : []),
      // Of a PDF of the whole book the pages it lacks are told one by one.
      ...(range === undefined && pdfPages < pages.length && !isSpreads ? [{ problem: 'fewer-pdf-pages' as const, name, other: counts }] : []),
      ...(pdfPages > pages.length ? [{ problem: 'more-pdf-pages' as const, name, other: counts }] : []),
    ]
  })
  const between = rows.flatMap((row, i): FileNote[] => {
    const next = rows[i + 1]
    const [own, after] = [spanOf(row), next && spanOf(next)]
    // A preface in Roman numerals and what follows it are not counted as one, though a file may have both.
    if (!next || !own || !after || (own[1] < 0) !== (after[0] < 0)) { return [] }
    const note = (problem: FileProblem): FileNote[] => [{ problem, name: row.name, other: next.name }]
    // Each chapter may begin at 1, so that only a copy of both files tells.
    if (own[0] === 1 && after[0] === 1) {
      const isCopy = row.pages.length === next.pages.length && row.pdfPages === next.pdfPages && row.sizes !== undefined && row.sizes === next.sizes
      return isCopy ? note('same-pages') : []
    }
    if (after[0] === own[0] && after[1] === own[1]) { return note('same-pages') }
    if (after[0] <= own[1]) { return after[0] === 1 ? [] : note('pages-overlap') }
    return after[0] > own[1] + 1 ? note('pages-missing') : []
  })
  return [...pairs, ...between].sort((a, b) => Number(BLOCKING_PROBLEMS.has(b.problem)) - Number(BLOCKING_PROBLEMS.has(a.problem)))
}

/** The first and last number of the pages of a file, to show. */
export function pageSpan(pages: string[]): string {
  const [first, last] = [pages[0], pages.at(-1)]
  return first === last ? first ?? '' : `${first}–${last}`
}

export interface PagesOfFiles {
  /** The names of the files in their order, none for a book in one. */
  files: string[]
  /** The file and the printed number of each page of the PDFs. */
  pages: ReadonlyMap<number, { file: string, page: string | null }>
  /** For a PDF of the whole book, what each page that was read is in it, null for one it lacks. */
  whole?: (number | null)[]
}
export const ONE_FILE: PagesOfFiles = { files: [], pages: new Map() }

const NAMED = {
  zh: (file: string, pages: string[]) => `${file}，第 ${pages.join('、')} 頁`,
  en: (file: string, pages: string[]) => `${file}, page ${pages.join(', ')}`,
}
// The converter tells the file of a page the PDFs lack by its place among them: 2#17.
const PAGES = /(?<!\p{L})(?:PDF|INDD)(?: 第 ([\p{L}\d#]+(?:、[\p{L}\d#]+)*) 頁| pages? ([\p{L}\d#]+(?:, [\p{L}\d#]+)*))/gu

/** The pages of a text by the name of their file and the number printed on them, for a book in several files. */
export function nameFilePages(text: string, { files, pages, whole }: PagesOfFiles): string {
  if (!files.length && !whole) { return text }
  const placeOf = (label: string) => {
    const [, at, page] = /^(\d+)#(.*)$/u.exec(label) ?? []
    return at ? { file: files[Number(at) - 1], page } : pages.get(Number(label))
  }
  return text.replace(PAGES, (all: string, zh?: string, en?: string) => {
    const own = (zh?.split('、') ?? en!.split(', ')).map(placeOf)
    // One that InDesign has no page for keeps its number in the PDFs.
    if (!own.every(one => one?.file && one.page)) { return whole && all.startsWith('PDF') ? all.replace(/(?<![\p{L}\d#])\d+(?![\d#])/gu, number => String(whole[Number(number) - 1] ?? '?')) : all }
    const names = [...new Set(own.map(one => one!.file!))]
    return names.map(file => NAMED[zh ? 'zh' : 'en'](file, own.filter(one => one!.file === file).map(one => one!.page!))).join(zh ? '；' : '; ')
  })
}

export function nameItemPages(item: ReportItem, places: PagesOfFiles): ReportItem {
  if (!places.files.length && !places.whole) { return item }
  return { ...item, message: nameFilePages(item.message, places), ...(item.detail !== undefined && { detail: nameFilePages(item.detail, places) }) }
}
