import type { ReportItem } from '@likecoin/docx-to-epub'
import type { PageRange } from './inddRanges'
import { rangeSpan } from './inddRanges.ts'

export interface LeftOutFile { name: string, pages: number, isCover: boolean, isNotFound: boolean }
export interface LeftOut {
  files: LeftOutFile[]
  /** Pages of a PDF of the whole book that go with no file, and those of them that have text. */
  pages: number[]
  textPages: number[]
  /** Pages of it some of which are a file's, with nothing to tell which. */
  unsurePages: number[]
  hasCover: boolean
}

/** Page numbers with those in a row as one: 1–3, 7. */
export function pageList(pages: number[], separator = '、'): string {
  const runs: PageRange[] = []
  for (const page of pages) {
    const last = runs.at(-1)
    if (last && page === last.to + 1) { last.to = page }
    else { runs.push({ from: page, to: page }) }
  }
  return runs.map(rangeSpan).join(separator)
}

const isOne = (count: string) => count === '1'

/** Tells what of the files uploaded is not in the book. Names stand in the text, so `leftOutInEnglish` says it all anew. */
export function leftOutItems({ files, pages, textPages, unsurePages, hasCover }: LeftOut): ReportItem[] {
  const covers = files.filter(({ isCover }) => isCover)
  const others = files.filter(({ isCover }) => !isCover)
  return [
    ...(others.length
      ? [{
          level: 'yellow' as const,
          code: 'files-left-out',
          message: `有 ${others.length} 份 InDesign 檔沒有放入電子書，這些檔案的內容都不在書中。請確認是否不需要`,
          detail: others.map(({ name, pages, isNotFound }) => `${name}（${isNotFound ? '在 PDF 找不到' : '你選擇不放入'}，共 ${pages} 頁）`).join('\n'),
        }]
      : []),
    ...(pages.length
      ? [{
          level: textPages.length ? 'yellow' as const : 'green' as const,
          code: 'pdf-pages-left-out',
          message: `全書 PDF 有 ${pages.length} 頁不屬於任何 InDesign 檔，內容沒有放入電子書${textPages.length ? `。其中第 ${pageList(textPages)} 頁有正文，可能欠了一份 InDesign 檔` : ''}`,
          // Not as “PDF 第 1 頁”, which is of the files' own PDFs and is given the name of one.
          detail: `全書 PDF 的第 ${pageList(pages)} 頁`,
        }]
      : []),
    ...(unsurePages.length
      ? [{
          level: 'yellow' as const,
          code: 'pdf-pages-unsure',
          message: `全書 PDF 有 ${unsurePages.length} 頁未能跟 INDD 的頁對上，沒有用來核對文字和擷取圖片。請核對這些頁的圖片是否需要補上`,
          detail: `全書 PDF 的第 ${pageList(unsurePages)} 頁`,
        }]
      : []),
    ...covers.map(({ name }) => ({
      level: 'green' as const,
      code: 'cover-file-left-out',
      message: `${name} 似是封面，沒有放入正文${hasCover ? '；封面使用你上載的圖片' : ''}`,
    })),
  ]
}

/** Page 5, or Pages 5–6, 9. */
export const pagesInEnglish = (pages: string) => `${/\D/.test(pages) ? 'Pages' : 'Page'} ${pages.replaceAll('、', ', ')}`
const wholePagesInEnglish = (detail?: string) => detail?.replace(/^全書 PDF 的第 ([\d–、]+) 頁$/, (_, pages: string) => `${pagesInEnglish(pages)} of the whole PDF`)

const ENGLISH: Record<string, (item: ReportItem) => Partial<ReportItem> | null> = {
  'files-left-out': ({ message, detail }) => {
    const count = /\d+/.exec(message)?.[0]
    return count
      ? {
          message: isOne(count)
            ? '1 InDesign file was left out, so none of its content is in the ebook. Please confirm that it is not needed'
            : `${count} InDesign files were left out, so none of their content is in the ebook. Please confirm that they are not needed`,
          detail: detail?.replace(/（(在 PDF 找不到|你選擇不放入)，共 (\d+) 頁）$/gm, (_, why: string, pages: string) => ` (${why === '你選擇不放入' ? 'you left it out' : 'not found in the PDF'}, ${pages} ${isOne(pages) ? 'page' : 'pages'})`),
        }
      : null
  },
  'pdf-pages-left-out': ({ message, detail }) => {
    const found = /有 (\d+) 頁不屬於.*?(?:其中第 ([\d–、]+) 頁有正文.*)?$/.exec(message)
    if (!found) { return null }
    const [, count, text] = found
    const own = isOne(count!) ? '1 page of the PDF belongs to no InDesign file, so its content is not in the ebook' : `${count} pages of the PDF belong to no InDesign file, so their content is not in the ebook`
    return {
      message: text ? `${own}. ${pagesInEnglish(text)} ${/\D/.test(text) ? 'have' : 'has'} text, so an InDesign file may be missing` : own,
      detail: wholePagesInEnglish(detail),
    }
  },
  'pdf-pages-unsure': ({ message, detail }) => {
    const count = /有 (\d+) 頁/.exec(message)?.[1]
    return count
      ? {
          message: `${count} ${isOne(count) ? 'page' : 'pages'} of the PDF could not be matched with a page of an InDesign file, so no text was checked and no picture was taken there. Please check whether a picture has to be added`,
          detail: wholePagesInEnglish(detail),
        }
      : null
  },
  'cover-file-left-out': ({ message }) => {
    const [, name, cover] = /^(.*) 似是封面，沒有放入正文(；.*)?$/.exec(message) ?? []
    return name ? { message: `${name} looks like the cover, so it is not in the text${cover ? '; the cover is the image you uploaded' : ''}` } : null
  },
}

/** The same in English, null for an item of anything else. */
export function leftOutInEnglish(item: ReportItem): ReportItem | null {
  const said = ENGLISH[item.code]?.(item)
  return said ? { ...item, ...said } : null
}
