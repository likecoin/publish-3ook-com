import type { PdfSource } from '@likecoin/docx-to-epub'
import type { PageRange, PageText } from '~/utils/inddRanges'
import { findRanges, idmlText, isBlankImage, isInSpreads, isWithoutText, pageGaps, pageLines, pagesIn, pagesToLookAt, pagesWithText, sparePages, withBlanks } from '~/utils/inddRanges'

interface Whole {
  count: number
  lines: PageText[]
  withText: ReadonlySet<number>
  /** Its text is all outlines or pictures, so no file can be looked up in it. */
  isUnreadable: boolean
  /** There is no letter in it at all, with which no book is read. */
  isScan: boolean
  isInSpreads: boolean
}
/** What whoever makes the book is to say yes to before it is read; `key` changes with the pages it is of. */
export interface PageQuestion {
  key: string
  kind: 'text' | 'between' | 'outside' | 'missing'
  /** Pages of the PDF, for those that go with no file. */
  pages: number[]
  /** For a file that the PDF lacks pages of. */
  missing?: { name: string, pages: string[], count: number, pictured: string[] }
}

/** A PDF of the whole book that files are looked up in: which pages each has, and those that none has. */
export function useWholePdf() {
  const whole = shallowRef<Whole | null>(null)
  const answered = shallowRef(new Set<string>())
  /** The pages found to have nothing on them, and those looked at. */
  const blank = shallowRef(new Set<number>())
  const looked = new Set<number>()
  let texts = new Map<File, Awaited<ReturnType<typeof idmlText>>>()

  function reset() {
    whole.value = null
    answered.value = new Set()
    blank.value = new Set()
    looked.clear()
    texts = new Map()
  }

  /** Reads the text of the PDF; a PDF of spreads is not read further, as a page of it may be of two files. */
  async function read(source: PdfSource, idmls: Map<File, Uint8Array>, { isCurrent, onPage }: { isCurrent: () => boolean, onPage: (page: number, total: number) => void }) {
    reset()
    const own: typeof texts = new Map()
    for (const [file, idml] of idmls) { own.set(file, await idmlText(idml)) }
    const lines: PageText[] = []
    const widths: number[] = []
    for (let number = 1; number <= source.numPages; number += 1) {
      onPage(number, source.numPages)
      const page = await source.page(number)
      if (!isCurrent()) { return }
      const [left, , right] = page.trim ?? page.view
      lines.push(pageLines(page))
      widths.push(right! - left!)
    }
    texts = own
    const pageWidth = [...own.values()].find(({ pageWidth }) => pageWidth)?.pageWidth
    whole.value = { count: source.numPages, lines, withText: new Set(pagesWithText(lines)), isUnreadable: isWithoutText(lines), isScan: lines.every(page => !page.length), isInSpreads: !!pageWidth && isInSpreads(widths, pageWidth) }
  }

  /** Looks at the pages of no file that have next to no text, to tell those that are empty. */
  async function look(source: PdfSource, ranges: (PageRange | null)[]) {
    const { count, lines } = whole.value!
    const found = new Set(blank.value)
    for (const number of pagesToLookAt(sparePages(ranges, count).flatMap(pagesIn), lines)) {
      if (looked.has(number)) { continue }
      const { view: [x0, y0, x1, y1], trim, rotate } = await source.page(number)
      const [left, bottom, right, top] = trim && !rotate ? trim : [x0, y0, x1, y1]
      const [width, height] = [x1! - x0!, y1! - y0!]
      const box = [(left! - x0!) / width, (y1! - top!) / height, (right! - x0!) / width, (y1! - bottom!) / height]
      if (isBlankImage(await source.render(number, Math.min(1, 300 / height)), box)) { found.add(number) }
      looked.add(number)
    }
    blank.value = found
  }

  /** The pages of each file, null where they are not known. */
  async function find(source: PdfSource, files: { file: File, pages: string[] }[]) {
    const { count, lines, isUnreadable } = whole.value!
    const { ranges, places } = isUnreadable
      ? { ranges: files.map(() => null), places: files.map(() => []) }
      : findRanges(files.map(({ file, pages }) => ({ pages, texts: texts.get(file)!.texts })), lines)
    if (!isUnreadable) { await look(source, ranges) }
    return { ranges: withBlanks(ranges, count, blank.value), places }
  }

  const spareOf = (ranges: (PageRange | null)[]) => whole.value ? sparePages(ranges, whole.value.count) : []

  function questionsOf(files: { file: File, pages: string[], range: PageRange | null }[], all: (PageRange | null)[]): PageQuestion[] {
    if (!whole.value) { return [] }
    const { lines, withText, isUnreadable } = whole.value
    // Until every file has its pages, those of none are not known in a PDF without text.
    const spare = (isUnreadable && files.some(({ range }) => !range) ? [] : spareOf(all)).flatMap((range) => {
      const pages = pagesIn(range)
      // The pages of a file that is not among those chosen are told of as one, its pictures with its text.
      const kind = pages.some(page => withText.has(page)) ? 'text' as const : range.kind
      return pages.filter(page => !blank.value.has(page)).map(page => ({ page, kind }))
    })
    const groups = (['text', 'between', 'outside'] as const).flatMap((kind): PageQuestion[] => {
      const pages = spare.filter(one => one.kind === kind).map(({ page }) => page)
      return pages.length ? [{ key: `${kind}:${pages}`, kind, pages }] : []
    })
    const missing = files.flatMap(({ file, pages, range }): PageQuestion[] => {
      const gaps = range ? pageGaps(range, { pages }, lines).filter(({ by }) => by < 0) : []
      if (!gaps.length) { return [] }
      const own = gaps.flatMap(gap => gap.missing)
      const pictured = [...texts.get(file)!.pictured].map(at => pages[at]!).filter(page => own.includes(page))
      return [{ key: `missing:${file.name}:${own}`, kind: 'missing', pages: [], missing: { name: file.name, pages: own, count: gaps.reduce((sum, { by }) => sum - by, 0), pictured } }]
    })
    return [...groups, ...missing]
  }

  function answer(key: string, isYes: boolean) {
    const all = new Set(answered.value)
    if (isYes) { all.add(key) }
    else { all.delete(key) }
    answered.value = all
  }

  return { whole, answered, reset, read, look, find, spareOf, questionsOf, answer }
}
