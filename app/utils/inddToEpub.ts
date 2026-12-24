import type { ParaInfo } from '@likecoin/docx-to-epub'
import type { IdmlBook } from '@likecoin/docx-to-epub/idml'

export const PDF_ACCEPT = '.pdf,application/pdf'

const MB = 1024 * 1024
/** Files above these may take more memory than a browser gives one page. */
export const INDD_SIZE_ADVISED = 200 * MB
export const PDF_SIZE_ADVISED = 300 * MB

/** The paragraphs that may be titles: a title set in two is one, and the printed contents go. */
export function titleParagraphs(
  { infos, contents, joined }: Pick<IdmlBook, 'infos' | 'contents' | 'joined'>,
  joinedTitle: (parts: string[]) => string,
): ParaInfo[] {
  const seconds = new Set(joined.values())
  return infos.flatMap((info) => {
    if (contents.has(info.index) || seconds.has(info.index)) { return [] }
    const second = joined.get(info.index)
    return second === undefined ? [info] : [{ ...info, text: joinedTitle([info.text.trim(), infos[second]!.text.trim()]) }]
  })
}

export function isPdfFileName(name: string): boolean {
  return /\.pdf$/i.test(name)
}
