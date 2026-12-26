import type { ReportItem } from '@likecoin/docx-to-epub'
import type { IdmlBook } from '@likecoin/docx-to-epub/idml'
import type { AlignedPages } from './inddRanges'
import { pageList, pagesInEnglish } from './inddLeftOut.ts'

/** An INDD whose own PDF has another number of pages, and how they go together, null where that is not known. */
export interface PairPages {
  name: string
  /** The numbers of its pages, as InDesign has them. */
  pages: string[]
  pdfPages: number
  /** `isInRow`: one after another by their numbers, which the converter tells by itself. */
  aligned: (AlignedPages & { isInRow: boolean }) | null
  /** Which of the files of the book it is, from 1, where there are several. */
  file?: number
}
/** A file of a book: in a PDF of the whole book, its pages there by their text and by its range; else how it and its own PDF go together, null for as many pages. */
export interface FilePages {
  name: string
  pages: string[]
  taken: (number | null)[] | null
  inRow: number[] | null
  pair: PairPages | null
}
type Taken = (number | null)[] | null

/** Such a share of the stories beginning on other pages than the rest tells of files that do not go together. */
const OFF_SHARE = 0.1
/** Whether the text of a book read keeps in step with its PDF, as that of one with pages taken out does not, whatever their numbers say. */
export function isInStep({ layout, match: { votes, cast } }: Pick<IdmlBook, 'layout' | 'match'>): boolean {
  return !layout.pages.some(({ isAdded }) => isAdded) && cast - votes <= cast * OFF_SHARE
}
/** Whether it begins on the very pages told. */
export const isInPlace = (book: Pick<IdmlBook, 'layout' | 'match'>) => book.match.offset === 0 && isInStep(book)

/** The pages of its PDF that each file is to be read with, null for all as they are. */
export function pagesToRead(files: FilePages[]): Taken[] {
  return files.map(({ taken, pair }) => {
    const aligned = pair?.aligned
    if (taken || !aligned || (aligned.isInRow && files.length === 1)) { return taken }
    // Each file is to begin where the last one ends, so one in a row is told too, without a jacket the PDF lacks.
    return aligned.isInRow ? aligned.own.filter(page => page !== null) : aligned.own
  })
}

/** The files whose PDFs have another number of pages and that are to be told of, by the pages `read` was read with. */
export function unevenPairs(files: FilePages[], taken: Taken[], read: Pick<IdmlBook, 'layout' | 'match'>): PairPages[] {
  return files.flatMap(({ name, pages, inRow, pair }, i): PairPages[] => {
    const file = files.length > 1 ? i + 1 : undefined
    if (pair) {
      if (taken[i]) { return [{ ...pair, file }] }
      // What a lone PDF has at its ends is told of by the converter.
      return pair.aligned?.isInRow && isInStep(read) ? [] : [{ ...pair, file, aligned: null }]
    }
    // Read by its range after all.
    return inRow && taken[i] === inRow && inRow.length !== pages.length ? [{ name, pages, pdfPages: inRow.length, file, aligned: null }] : []
  })
}

const countsOf = ({ name, pages, pdfPages }: PairPages) => `${name}：INDD 有 ${pages.length} 頁，PDF 有 ${pdfPages} 頁`

/** Tells of files that were put together page by page. The pages are not told as “PDF 第 1 頁”, which stands for one of those read. */
export function pairedItems(pairs: PairPages[]): ReportItem[] {
  const known = pairs.flatMap(pair => pair.aligned ? [{ ...pair, ...pair.aligned }] : [])
    .filter(({ own, added, unsure }) => added.length || unsure.length || own.includes(null))
  if (!known.length) { return [] }
  return [{
    level: 'yellow',
    code: 'pdf-pages-paired',
    message: `有 ${known.length} 份 INDD 和 PDF 的頁數不同，已逐頁對好。請核對沒有對上的頁`,
    detail: known.flatMap((pair) => {
      const lacks = pair.pages.filter((_, at) => pair.own[at] === null)
      return [
        countsOf(pair),
        ...(pair.added.length ? [`只在 PDF 的頁，內容沒有放入電子書：PDF 的第 ${pageList(pair.added)} 頁`] : []),
        ...(pair.unsure.length ? [`未能確定屬於哪一頁，沒有用來核對文字和擷取圖片：PDF 的第 ${pageList(pair.unsure)} 頁`] : []),
        ...(lacks.length ? [`在 PDF 找不到，文字已保留，但不能核對，也不能擷取圖片：INDD 的第 ${lacks.join('、')} 頁`] : []),
      ]
    }).join('\n'),
  }]
}

/** Tells of files that could not be put together page by page, and of the pictures that may be wrong for it. */
export function unpairedItems(pairs: PairPages[], { layout }: Pick<IdmlBook, 'layout'>, report: ReportItem[]): ReportItem[] {
  if (!pairs.length) { return [] }
  const files = new Set(pairs.map(({ file }) => file))
  const pictures = layout.graphics.flatMap(({ page, file }) => {
    const own = layout.pages[page]
    return own && !own.isAdded && files.has(own.file) ? [`INDD 第 ${own.label} 頁：${file}`] : []
  })
  const judged = report.find(({ code }) => code === 'pictures-judged')?.detail?.split('\n') ?? []
  return [{
    level: 'yellow',
    code: 'pdf-pages-unpaired',
    message: `有 ${pairs.length} 份 INDD 和 PDF 的頁數不同，圖片位置可能不準。請逐一核對以下圖片`,
    detail: [...pairs.map(countsOf), ...new Set(pictures), ...judged].join('\n'),
  }]
}

const LINES: [RegExp, (...found: string[]) => string][] = [
  [/^(.*)：INDD 有 (\d+) 頁，PDF 有 (\d+) 頁$/, (name, indd, pdf) => `${name}: the INDD has ${indd} pages and the PDF ${pdf}`],
  [/^只在 PDF 的頁，.*：PDF 的第 (.*) 頁$/, pages => `Only in the PDF, so not in the ebook: ${pagesInEnglish(pages!)} of the PDF`],
  [/^未能確定屬於哪一頁，.*：PDF 的第 (.*) 頁$/, pages => `Not certain which page each is, so no text was checked and no picture was taken there: ${pagesInEnglish(pages!)} of the PDF`],
  [/^在 PDF 找不到，.*：INDD 的第 (.*) 頁$/, pages => `Not found in the PDF, so the text is kept but not checked, and no picture was taken: ${pagesInEnglish(pages!)} of the INDD`],
]
/** A line of these items in English, null for any other. */
export function pairLineInEnglish(line: string): string | null {
  for (const [pattern, said] of LINES) {
    const found = pattern.exec(line)
    if (found) { return said(...found.slice(1)) }
  }
  return null
}
