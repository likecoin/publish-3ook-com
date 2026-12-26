import type { ReportItem } from '@likecoin/docx-to-epub'

/** What is known of an INDD file and the PDF it is taken with, for the order and the pairs to be told and corrected. */
export interface FileRow {
  name: string
  /** The numbers of its pages, as InDesign has them. */
  pages: string[]
  pdf: string | null
  pdfPages: number
  /** The share of its text that the PDF has, null where that is not known. */
  likeness: number | null
}

export type FileProblem = 'no-pdf' | 'wrong-pdf' | 'unlike-pdf' | 'unproved-pdf' | 'fewer-pdf-pages' | 'more-pdf-pages' | 'pages-overlap' | 'pages-missing' | 'same-pages'
/** What a file is told of, `others` being the names or the numbers to fill in. */
export interface FileNote { problem: FileProblem, name: string, other?: string }

/** Nothing is read with one of these. */
export const BLOCKING_PROBLEMS: ReadonlySet<FileProblem> = new Set(['no-pdf', 'wrong-pdf'])
/** Below this a PDF is of something else, and below the next one maybe of another version. */
const WRONG = 0.5
export const UNLIKE = 0.8

const COVER_NAME = /cover|jacket|封面|封底|書衣|书衣/i
const COVER_PAGES_MAX = 4
/** A jacket laid flat is so many times as wide as a page of the book. */
const COVER_WIDER = 1.5

export const stemOf = (name: string) => name.replace(/\.[^.]*$/, '').trim()
export const byName = (a: string, b: string) => stemOf(a).localeCompare(stemOf(b), 'zh-Hant', { numeric: true })

const ROMAN: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 }
/** Where a page number stands: those in Roman numerals, as of prefaces, come before the rest. */
function placeOf(page: string): number | null {
  if (/^\d+$/.test(page)) { return Number(page) }
  if (!/^[ivxlcdm]+$/i.test(page)) { return null }
  const digits = Array.from(page.toLowerCase(), one => ROMAN[one]!)
  return digits.reduce((sum, own, i) => sum + (own < (digits[i + 1] ?? 0) ? -own : own), 0) - 10000
}
function spanOf({ pages }: Pick<FileRow, 'pages'>): [number, number] | null {
  const places = pages.map(placeOf)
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
  return count <= COVER_PAGES_MAX && (COVER_NAME.test(stemOf(name)) || width >= usual * COVER_WIDER)
}

/** What to look at before the files are read as one, those in the way first. */
export function fileNotes(rows: FileRow[]): FileNote[] {
  const pairs = rows.flatMap(({ name, pages, pdf, pdfPages, likeness }): FileNote[] => {
    if (!pdf) { return [{ problem: 'no-pdf', name }] }
    if (likeness !== null && likeness < WRONG) { return [{ problem: 'wrong-pdf', name, other: pdf }] }
    const counts = `${pages.length}／${pdfPages}`
    // A PDF of spreads has about half as many.
    const isSpreads = pdfPages < pages.length && pdfPages >= pages.length / 2 && pdfPages <= pages.length / 2 + 1
    return [
      ...(likeness === null ? [{ problem: 'unproved-pdf' as const, name, other: pdf }] : []),
      ...(likeness !== null && likeness < UNLIKE ? [{ problem: 'unlike-pdf' as const, name, other: pdf }] : []),
      ...(pdfPages < pages.length && !isSpreads ? [{ problem: 'fewer-pdf-pages' as const, name, other: counts }] : []),
      ...(pdfPages > pages.length ? [{ problem: 'more-pdf-pages' as const, name, other: counts }] : []),
    ]
  })
  const between = rows.flatMap((row, i): FileNote[] => {
    const next = rows[i + 1]
    const [own, after] = [spanOf(row), next && spanOf(next)]
    if (!next || !own || !after || (own[0] < 0) !== (after[0] < 0)) { return [] }
    // Each chapter may begin at 1.
    if (after[0] === 1 && own[0] === 1) { return row.pages.length === next.pages.length && row.pdfPages === next.pdfPages && row.pdf === next.pdf ? [{ problem: 'same-pages', name: row.name, other: next.name }] : [] }
    if (after[0] <= own[1]) { return after[0] === own[0] && after[1] === own[1] ? [{ problem: 'same-pages', name: row.name, other: next.name }] : after[0] === 1 ? [] : [{ problem: 'pages-overlap', name: row.name, other: next.name }] }
    return after[0] > own[1] + 1 ? [{ problem: 'pages-missing', name: row.name, other: next.name }] : []
  })
  return [...pairs, ...between].sort((a, b) => Number(BLOCKING_PROBLEMS.has(b.problem)) - Number(BLOCKING_PROBLEMS.has(a.problem)))
}

/** The first and last number of the pages of a file, to show. */
export function pageSpan(pages: string[]): string {
  const [first, last] = [pages[0], pages.at(-1)]
  return first === last ? first ?? '' : `${first}–${last}`
}

export type PagesOfFiles = ReadonlyMap<number, { file: string, page: string | null }>

const NAMED = {
  zh: (file: string, pages: string[]) => `${file}，第 ${pages.join('、')} 頁`,
  en: (file: string, pages: string[]) => `${file}, page ${pages.join(', ')}`,
}
const PAGES = /(?<![\p{L}])(PDF|INDD)(?: 第 ([\d、]+) 頁| pages? (\d+(?:, \d+)*))/gu
const INDD_PAGES = /(?<![\p{L}])INDD(?: 第 ([\p{L}\d]+) 頁| page ([\p{L}\d]+)\b)/gu

/** The pages of a text by the name of their file and the number printed on them, for a book in several files. */
export function nameFilePages(text: string, places: PagesOfFiles): string {
  if (!places.size) { return text }
  const name = (isChinese: boolean, own: { file: string, page: string }[]) => {
    const files = [...new Set(own.map(({ file }) => file))]
    return files.map(file => NAMED[isChinese ? 'zh' : 'en'](file, own.filter(one => one.file === file).map(({ page }) => page))).join(isChinese ? '；' : '; ')
  }
  return text
    .replace(PAGES, (all: string, source: string, zh?: string, en?: string) => {
      if (source !== 'PDF') { return all }
      const own = (zh?.split('、') ?? en!.split(', ')).map(number => places.get(Number(number)))
      // One that InDesign has no page for keeps its number in the PDFs.
      return own.every(one => one?.page) ? name(!!zh, own as { file: string, page: string }[]) : all
    })
    .replace(INDD_PAGES, (all: string, zh?: string, en?: string) => {
      const files = new Set([...places.values()].flatMap(({ file, page }) => page === (zh ?? en) ? [file] : []))
      // Where several files have a page of that number, which it is of is not known.
      return files.size === 1 ? name(!!zh, [{ file: [...files][0]!, page: (zh ?? en)! }]) : all
    })
}

export function nameItemPages(item: ReportItem, places: PagesOfFiles): ReportItem {
  if (!places.size) { return item }
  return { ...item, message: nameFilePages(item.message, places), ...(item.detail !== undefined && { detail: nameFilePages(item.detail, places) }) }
}
