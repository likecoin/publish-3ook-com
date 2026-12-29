import type { PdfPage, PdfSource } from '@likecoin/docx-to-epub'
import type { PairPages } from '~/utils/inddPairPages'
import type { AlignedPages, PageRange, PageText } from '~/utils/inddRanges'
import { alignPages, findRanges, idmlText, isBlankImage, isInRow, isInSpreads, isScan, pageGaps, pageLines, pagesIn, pagesWithText, rangeSpan, sparePages, spreadCount, usualWidth, widthOf, withBlanks } from '~/utils/inddRanges'

interface Whole {
  count: number
  lines: PageText[]
  withText: ReadonlySet<number>
  /** Why no file is looked up in it: a page of it may be of two files, or its text is outlines or pictures. */
  refusal: 'spreads' | 'scan' | null
  boxes: Pick<PdfPage, 'view' | 'trim' | 'rotate'>[]
  widths: number[]
}
export interface OwnRange { file: File, pages: string[], range: PageRange | null, isLeftOut?: boolean, /** Whether it is read by its range and not by its text. */ isInRow?: boolean }
/** What whoever makes the book is to say yes to before it is read; `key` changes with the pages it is of. */
export interface PageQuestion {
  key: string
  kind: 'text' | 'between' | 'outside' | 'inside' | 'unsure' | 'missing'
  /** Pages of the PDF, for those that go with no file. */
  pages: number[]
  /** The file whose pages they are among, where they are within its range. */
  name?: string
  /** How many empty pages are among them, which `pages` leaves out. */
  blanks: number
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
  let aligned = new Map<File, Map<string, AlignedPages>>()

  function reset() {
    whole.value = null
    answered.value = new Set()
    blank.value = new Set()
    looked.clear()
    texts = new Map()
    aligned = new Map()
  }

  /** Reads the text of the PDF; a PDF of spreads is not read further, as a page of it may be of two files. */
  async function read(source: PdfSource, idmls: Map<File, Uint8Array>, { isCurrent, onPage }: { isCurrent: () => boolean, onPage: (page: number, total: number) => void }) {
    reset()
    const own: typeof texts = new Map()
    for (const [file, idml] of idmls) { own.set(file, await idmlText(idml)) }
    const lines: PageText[] = []
    const widths: number[] = []
    const boxes: Whole['boxes'] = []
    for (let number = 1; number <= source.numPages; number += 1) {
      onPage(number, source.numPages)
      const page = await source.page(number)
      if (!isCurrent()) { return }
      lines.push(pageLines(page))
      widths.push(widthOf(page))
      boxes.push({ view: page.view, trim: page.trim, rotate: page.rotate })
    }
    texts = own
    const files = [...own.values()]
    const pageWidth = usualWidth(files)
    const withText = new Set(pagesWithText(lines))
    const isSpreads = !!pageWidth && isInSpreads(widths, pageWidth)
    const refusal = isSpreads ? 'spreads' : isScan(lines, files.flatMap(file => file.texts)) ? 'scan' : null
    whole.value = { count: source.numPages, lines, boxes, widths, withText, refusal }
  }

  /** How many pages of a range are two of the file side by side. */
  function spreadsIn(file: File, range: PageRange): number {
    const { pageWidth, widths } = texts.get(file)!
    return pageWidth ? spreadCount(pagesIn(range).map(page => whole.value!.widths[page - 1]!), pageWidth, widths) : 0
  }
  /** Which pages of the PDF a file is read with, and those within its range that are not its own or may not be. */
  function takenBy({ file, pages, range, isInRow }: OwnRange): AlignedPages {
    if (!range) { return { own: [], added: [], unsure: [] } }
    // Two pages in one are for the converter to take apart, and cannot be told as one of the file's.
    if (isInRow || spreadsIn(file, range)) { return { own: pagesIn(range), added: [], unsure: [] } }
    // Pages found to be empty tell more of the others.
    const key = `${rangeSpan(range)}:${blank.value.size}`
    const { texts: own, onPages, pictured, filled } = texts.get(file)!
    const ofFile = aligned.get(file) ?? new Map<string, AlignedPages>()
    const known = ofFile.get(key) ?? alignPages(range, { pages, texts: own, onPages }, whole.value!.lines, { pictured, filled, blank: blank.value }) ?? { own: pagesIn(range), added: [], unsure: [] }
    aligned.set(file, ofFile.set(key, known))
    return known
  }
  /** The pages that are read with no file, those within the range of one last. Those of a file left out are of no other. */
  function sparesOf(files: OwnRange[]): { kind: PageQuestion['kind'], pages: number[], name?: string }[] {
    if (!whole.value) { return [] }
    const own = files.filter(({ isLeftOut }) => !isLeftOut).map(one => ({ ...takenBy(one), name: one.file.name }))
    const read = new Set(own.flatMap(({ own }) => own))
    return [
      ...sparePages(files.map(({ range }) => range), whole.value.count).map(range => ({ kind: range.kind, pages: pagesIn(range) })),
      ...own.flatMap(({ added, unsure, name }) => [{ kind: 'inside' as const, name, pages: added }, { kind: 'unsure' as const, name, pages: unsure.filter(page => !blank.value.has(page)) }]),
    ].map(spare => ({ ...spare, pages: spare.pages.filter(page => !read.has(page)) }))
  }

  /** Looks at the pages of no file that have next to no text, to tell those that are empty. */
  async function look(source: PdfSource, files: OwnRange[]) {
    const own = whole.value!
    const { withText, boxes } = own
    const empty = new Set<number>()
    try {
      for (const number of sparesOf(files).flatMap(({ pages }) => pages)) {
        if (withText.has(number) || looked.has(number)) { continue }
        const { view: [x0, y0, x1, y1], trim, rotate } = boxes[number - 1]!
        const [left, bottom, right, top] = trim && !rotate ? trim : [x0, y0, x1, y1]
        const [width, height] = [x1! - x0!, y1! - y0!]
        const box = [(left! - x0!) / width, (y1! - top!) / height, (right! - x0!) / width, (y1! - bottom!) / height]
        const image = await source.render(number, Math.min(1, 300 / height))
        // Other files may have been chosen since.
        if (whole.value !== own) { return }
        if (isBlankImage(image, box)) { empty.add(number) }
        looked.add(number)
      }
    }
    finally {
      // Those found are kept when a page fails, as they are not looked at again.
      if (whole.value === own) { blank.value = new Set([...blank.value, ...empty]) }
    }
  }

  /** The pages of each file, null where they are not known. */
  async function find(source: PdfSource, files: { file: File, pages: string[] }[]) {
    const { count, lines } = whole.value!
    const { ranges, places } = findRanges(files.map(({ file, pages }) => ({ pages, texts: texts.get(file)!.texts })), lines)
    await look(source, files.map((own, i) => ({ ...own, range: ranges[i]! })))
    return { ranges: withBlanks(ranges, count, blank.value), places }
  }

  /** The text of some pages as it was read, for files to be compared with it without reading the PDF again. */
  function textOf(range: PageRange): PdfSource {
    const pages = pagesIn(range)
    const { lines, boxes } = whole.value!
    return {
      numPages: pages.length,
      page: async (number) => {
        const at = pages[number - 1]! - 1
        return { ...boxes[at]!, items: lines[at]!.map(({ text }) => ({ str: text, transform: [1, 0, 0, 1, 0, 0], width: 0, height: 0 })) }
      },
      render: () => Promise.reject(new Error('Only its text')),
    }
  }

  function questionsOf(files: OwnRange[]): PageQuestion[] {
    if (!whole.value) { return [] }
    const { lines, withText } = whole.value
    const spare = sparesOf(files).flatMap(({ kind: own, pages, name }) => {
      // The pages of a file that is not among those chosen are told of as one, its pictures with its text.
      const kind = own !== 'inside' && own !== 'unsure' && pages.some(page => withText.has(page)) ? 'text' : own
      return pages.map(page => ({ page, kind, name }))
    })
    const groups = (['text', 'inside', 'unsure', 'between', 'outside'] as const).flatMap((kind): PageQuestion[] => {
      const own = spare.filter(one => one.kind === kind)
      return [...new Set(own.map(({ name }) => name))].flatMap((name) => {
        const all = own.filter(one => one.name === name).map(({ page }) => page)
        const pages = all.filter(page => !blank.value.has(page))
        return pages.length ? [{ key: `${kind}:${name ?? ''}:${pages}`, kind, pages, name, blanks: all.length - pages.length }] : []
      })
    })
    const missing = files.filter(({ isLeftOut }) => !isLeftOut).flatMap((one): PageQuestion[] => {
      const { file, pages, range } = one
      const gaps = range ? pageGaps(range, { pages }, lines, takenBy(one).own) : []
      if (!gaps.length) { return [] }
      const own = gaps.flatMap(gap => gap.pages)
      const pictured = [...texts.get(file)!.pictured].map(at => pages[at]!).filter(page => own.includes(page))
      return [{ key: `missing:${file.name}:${gaps.map(({ pages, count }) => `${pages}=${count}`)}`, kind: 'missing', pages: [], blanks: 0, missing: { name: file.name, pages: own, count: gaps.reduce((sum, { count }) => sum + count, 0), pictured } }]
    })
    return [...groups, ...missing]
  }

  function answer(key: string, isYes: boolean) {
    const all = new Set(answered.value)
    if (isYes) { all.add(key) }
    else { all.delete(key) }
    answered.value = all
  }

  /** For a PDF of one file, its pages as they are to be read, null where they are not known. */
  function inPlaceOf(file: File, pages: string[]): PairPages['aligned'] {
    const { count } = whole.value!
    const known = takenBy({ file, pages, range: { from: 1, to: count } })
    return known.own.length === pages.length ? { ...known, isInRow: isInRow(known.own, texts.get(file)!.widths) } : null
  }

  return { whole, answered, reset, read, look, find, textOf, takenBy, spreadsIn, inPlaceOf, sparesOf, questionsOf, answer }
}
