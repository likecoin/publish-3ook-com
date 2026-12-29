import type JSZip from 'jszip'
import type { PdfPage } from '@likecoin/docx-to-epub/idml'
import { COVER_WIDER } from './inddFiles.ts'

/** What a file of a book has, for its pages to be found in a PDF of the whole book. */
export interface FileText {
  /** The numbers of its pages, as InDesign has them. */
  pages: string[]
  /** Its text, one string for each story. */
  texts: string[]
  /** What each page has of the text that stands on it alone, left out where that is not known. */
  onPages?: string[]
}
const widthIn = async (zip: JSZip) => {
  const width = /\bPageWidth="([\d.]+)"/.exec(await zip.file('Resources/Preferences.xml')?.async('string') ?? '')?.[1]
  return width ? Number(width) : null
}
/** How wide the pages of an IDML are, without reading the rest of it. */
export async function idmlPageWidth(idml: Uint8Array): Promise<number | null> {
  const { default: JSZip } = await import('jszip')
  return widthIn(await JSZip.loadAsync(idml))
}

/** The text of an IDML, how many pages it has and how wide each is, in points, and which of them, counted from 0, have pictures placed on them, or anything at all. The numbers of its pages come from `comparePair`. */
export async function idmlText(idml: Uint8Array): Promise<{ texts: string[], onPages: string[], pageWidth: number | null, widths: number[], count: number, pictured: Set<number>, filled: Set<number> }> {
  const { default: JSZip } = await import('jszip')
  const zip = await JSZip.loadAsync(idml)
  const files = zip.file(/^Stories\/Story_.+\.xml$/)
  const stories = await Promise.all(files.map(file => file.async('string')))
  // What stands for a sign in XML, or for a mark of InDesign as <?ACE 8?>, breaks the piece it is in, and no more.
  const texts = stories.map(xml => Array.from(xml.matchAll(/<Content>(.*?)<\/Content>/gs), ([, text]) => text!.replace(/<\?.*?\?>|&[^;]*;/gs, '')).join(''))
  const designmap = await zip.file('designmap.xml')?.async('string') ?? ''
  const spreads = await Promise.all(Array.from(designmap.matchAll(/<idPkg:Spread src="([^"]+)"/g), ([, src]) => zip.file(src!)?.async('string') ?? ''))
  const layers = Array.from(designmap.matchAll(/<Layer\b[^>]*>/g), ([tag]) => tag)
  const hidden = new Set(layers.flatMap(tag => /\b(?:Visible|Printable)="false"/.test(tag) ? [/\bSelf="([^"]*)"/.exec(tag)?.[1] ?? ''] : []))
  const widths: number[] = []
  const pictured = new Set<number>()
  const filled = new Set<number>()
  const placed = new Map<string, Set<number>>()
  for (const spread of spreads) {
    const own = picturedOf(spread, hidden)
    const before = widths.length
    widths.push(...own.widths)
    for (const page of own.pictured) { pictured.add(before + page) }
    for (const page of own.filled) { filled.add(before + page) }
    for (const { story, pages } of own.stories) { placed.set(story, new Set([...placed.get(story) ?? [], ...pages.map(page => before + page)])) }
  }
  const onPages = widths.map(() => '')
  // Text that goes on from page to page does not tell which of them has what.
  for (const [i, { name }] of files.entries()) {
    const pages = [...placed.get(/Story_(.+)\.xml$/.exec(name)![1]!) ?? []]
    if (pages.length === 1) { onPages[pages[0]!] += `${texts[i]}\n` }
  }
  return { texts, onPages, pageWidth: await widthIn(zip), widths, count: widths.length, pictured, filled }
}

type Matrix = [number, number, number, number, number, number]
const within = ([a, b, c, d, x, y]: Matrix, [e, f, g, h, u, v]: Matrix): Matrix => [a * e + c * f, b * e + d * f, a * g + c * h, b * g + d * h, a * u + c * v + x, b * u + d * v + y]
const numbersIn = (text = '') => text.split(' ').map(Number)
/** Text goes just over the fold by no more than this, in points, as in the converter. */
const FOLD_BLEED = 14
/** The pages of a spread that a picture is on, by the frames of pictures, those with any frame or line, and those of each frame of text that is printed; a picture set within text has no place here. */
function picturedOf(xml: string, hidden: ReadonlySet<string>): { widths: number[], pictured: Set<number>, filled: Set<number>, stories: { story: string, pages: number[] }[] } {
  const spans: { left: number, right: number, top: number, bottom: number }[] = []
  const pictured = new Set<number>()
  const filled = new Set<number>()
  const pagesAt = (xs: number[]) => {
    const [from, to] = [Math.min(...xs), Math.max(...xs)]
    return spans.flatMap(({ left, right }, i) => from < right - 1 && to > left + 1 ? [i] : [])
  }
  /** Those that text is printed on, which that beside them, above or below is not. */
  const pagesOfText = (xs: number[], ys: number[]) => {
    const shared = spans.map(({ left, right, top, bottom }) => {
      const isBeside = Math.min(...ys) >= bottom - 1 || Math.max(...ys) <= top + 1
      return isBeside ? 0 : Math.min(right, Math.max(...xs)) - Math.max(left, Math.min(...xs))
    })
    const most = Math.max(...shared)
    return shared.flatMap((width, i) => width > 1 && (width === most || width > FOLD_BLEED) ? [i] : [])
  }
  const stories: { story: string, pages: number[] }[] = []
  const open: { name: string, matrix: Matrix, xs: number[], ys: number[], story?: string, isHidden: boolean }[] = []
  for (const [, isEnd, name, attributes, isEmpty] of xml.matchAll(/<(\/?)([\w:]+)([^>]*?)(\/?)>/g)) {
    if (isEnd) {
      const { xs = [], ys = [], story } = open.pop() ?? {}
      for (const page of pagesAt(xs)) { filled.add(page) }
      if (story) { stories.push({ story, pages: pagesOfText(xs, ys) }) }
      continue
    }
    const valueOf = (key: string) => new RegExp(`\\b${key}="([^"]*)"`).exec(attributes!)?.[1]
    const outer = open.at(-1)
    const own = numbersIn(valueOf('ItemTransform') ?? '1 0 0 1 0 0') as Matrix
    // A spread's own place is that among the others.
    const matrix = outer && name !== 'Spread' ? within(outer.matrix, own) : [1, 0, 0, 1, 0, 0] as Matrix
    if (name === 'Page') {
      const [top, left, bottom, right] = numbersIn(valueOf('GeometricBounds'))
      spans.push({ left: left! + matrix[4], right: right! + matrix[4], top: top! + matrix[5], bottom: bottom! + matrix[5] })
    }
    if (name === 'PathPointType') {
      const [x, y] = numbersIn(valueOf('Anchor'))
      const item = open.findLast(({ name }) => /^(?:Rectangle|Oval|Polygon|TextFrame|GraphicLine)$/.test(name))
      item?.xs.push(matrix[0] * x! + matrix[2] * y! + matrix[4])
      item?.ys.push(matrix[1] * x! + matrix[3] * y! + matrix[5])
    }
    if (/^(?:Image|EPS|PDF|WMF|PICT|ImportedPage)$/.test(name!) && outer?.xs.length) {
      for (const page of pagesAt(outer.xs)) { pictured.add(page) }
    }
    if (!isEmpty) {
      const isHidden = !!outer?.isHidden || valueOf('Visible') === 'false' || valueOf('Nonprinting') === 'true' || hidden.has(valueOf('ItemLayer') ?? '')
      open.push({ name: name!, matrix, xs: [], ys: [], isHidden, story: name === 'TextFrame' && !isHidden ? valueOf('ParentStory') : undefined })
    }
  }
  return { widths: spans.map(({ left, right }) => right - left), pictured, filled, stories }
}
export interface PageLine { text: string, isEdge: boolean }
/** The lines of a page of the PDF, those near its edges being where numbers and running heads stand. */
export type PageText = PageLine[]
/** Pages of the PDF, counted from 1, both ends included. */
export interface PageRange { from: number, to: number }

/** Pages that no file was given: `between` two files, so maybe of either, or `outside`, before the first file or after the last. */
export interface SparePages extends PageRange { kind: 'between' | 'outside' }
export interface FoundRanges {
  /** For each file, null where it was not found, or found in several places. */
  ranges: (PageRange | null)[]
  /** For each file, where its text is found, more than one place where it is there twice. */
  places: PageRange[][]
}

const GRAM = 8
/** A page with fewer letters tells nothing of whose it is. */
const FEW = 40
/** The least share of a page's letters for it to be of a file, which must have twice as many as any other. */
const OWN = 0.15
const CLEARLY = 2
export const lettersOf = (text: string) => text.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '')

/** The share of a page's height or width at its edges where numbers and running heads stand. */
const EDGE = 0.16
/** A line on so many pages, and so great a share of them, is a running head or a printer's note. */
const REPEATED = 5
const REPEATED_SHARE = 0.05

export function pageLines({ items, view }: PdfPage): PageText {
  const [left, bottom, right, top] = view as [number, number, number, number]
  const isNear = (at: number, from: number, to: number) => at < from + (to - from) * EDGE || at > to - (to - from) * EDGE
  const lines: (PageLine & { y: number, end: number })[] = []
  for (const { str, transform, width = 0 } of items) {
    const [x, y] = [transform[4]!, transform[5]!]
    const size = Math.hypot(transform[2]!, transform[3]!)
    const last = lines.at(-1)
    if (last && Math.abs(last.y - y) < 1) {
      // A number set apart from the running head beside it is a word of its own.
      const isApart = x < last.end - size || x > last.end + size
      last.text += isApart ? ` ${str}` : str
      last.end = x + width
    }
    else { lines.push({ text: str, y, end: x + width, isEdge: isNear(y, bottom, top) || isNear(x, left, right) }) }
  }
  return lines.map(({ text, isEdge }) => ({ text, isEdge }))
}

/** What may be the number of a page: a number at either end of a line near its edge. */
function numbersOf(page: PageText): string[] {
  return page.filter(({ isEdge }) => isEdge).flatMap(({ text }) => {
    const words = text.normalize('NFKC').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
    return [words[0], words.at(-1)].filter(word => word !== undefined && /^(?:\d{1,4}|[ivxlc]{1,7})$/.test(word)) as string[]
  })
}

/** The letters of each page, without the lines that many pages have alike but for their numbers. */
function bodyLetters(printed: PageText[]): string[] {
  const nameOf = ({ text }: PageLine) => lettersOf(text).replace(/\p{N}/gu, '')
  const counts = new Map<string, number>()
  for (const page of printed) {
    for (const name of new Set(page.filter(({ isEdge }) => isEdge).map(nameOf))) { counts.set(name, (counts.get(name) ?? 0) + 1) }
  }
  const most = Math.max(REPEATED, printed.length * REPEATED_SHARE)
  return printed.map(page => page.filter(line => !line.isEdge || (counts.get(nameOf(line)) ?? 0) < most).map(({ text }) => lettersOf(text)).join(''))
}

/** For each piece of the texts, the files that have it. */
function indexOf(files: FileText[]): Map<string, Set<number>> {
  const index = new Map<string, Set<number>>()
  for (const [at, { texts }] of files.entries()) {
    for (const letters of texts.map(lettersOf)) {
      for (let i = 0; i + GRAM <= letters.length; i += GRAM) {
        const gram = letters.slice(i, i + GRAM)
        index.set(gram, (index.get(gram) ?? new Set()).add(at))
      }
    }
  }
  return index
}

/** The one file that a page's text is of, null where it has little text, or more than one file has it. */
function ownerOf(letters: string, index: Map<string, Set<number>>, count: number): number | null {
  if (letters.length < FEW) { return null }
  const found = Array.from({ length: count }, () => 0)
  for (let i = 0; i + GRAM <= letters.length; i += 1) {
    for (const file of index.get(letters.slice(i, i + GRAM)) ?? []) { found[file]! += GRAM / letters.length }
  }
  const [best, next = 0] = [...found].sort((a, b) => b - a)
  return best! >= OWN && best! >= next * CLEARLY ? found.indexOf(best!) : null
}

interface Step { page: number, at: number }
/** The pages of a range by their numbers, `at` being their places in the file: the longest line that goes up along with the pages, as numbers of the text seldom do.
 * Of two pages with the same number, `isOfFile` tells the one with text of the file. */
function numberLine({ from, to }: PageRange, pages: string[], numbers: string[][], isOfFile?: (page: number) => boolean): Step[] {
  const steps = Array.from({ length: to - from + 1 }, (_, i) => from + i).flatMap((page) => {
    return pages.flatMap((own, at) => numbers[page - 1]!.includes(own.toLowerCase()) ? [{ page, at }] : [])
  })
  const best: { length: number, last: number }[] = []
  for (const [i, { page, at }] of steps.entries()) {
    // Less than a page in step counts for, so that it only settles what is otherwise even.
    const own = isOfFile && steps.some((other, j) => j !== i && other.at === at) && isOfFile(page) ? 0.5 : 0
    best.push({ length: 1 + own, last: -1 })
    for (let j = 0; j < i; j += 1) {
      const before = steps[j]!
      if (before.page >= page || before.at >= at) { continue }
      // Pages in step count for more than some that only go up.
      const length = best[j]!.length + (page - before.page === at - before.at ? 2 : 1) + own
      if (length > best[i]!.length) { best[i] = { length, last: j } }
    }
  }
  const line: Step[] = []
  for (let i = best.reduce((top, { length }, j) => length > (best[top]?.length ?? 0) ? j : top, -1); i >= 0; i = best[i]!.last) { line.unshift(steps[i]!) }
  // One number that stands for several pages, with no other to tell which, tells nothing.
  return line.length === 1 && steps.length > 1 ? [] : line
}

/** How many pages of a file come before those of a run, and after, null where no number tells. */
function pagesBeyond(run: PageRange, pages: string[], numbers: string[][]): { before: number | null, after: number | null } {
  const line = numberLine(run, pages, numbers)
  const [first, last] = [line[0], line.at(-1)]
  if (!first || !last) { return { before: null, after: null } }
  const orNull = (count: number) => count >= 0 ? count : null
  return { before: orNull(first.at - (first.page - run.from)), after: orNull(pages.length - 1 - last.at - (run.to - last.page)) }
}

/**
 * Finds the pages of each file in a PDF of the whole book: by their text, and those between two files, which often have none,
 * by the numbers on the pages beside them. Where these do not settle it, the pages are left for a person to give.
 */
export function findRanges(files: FileText[], printed: PageText[]): FoundRanges {
  const index = indexOf(files)
  const owners = bodyLetters(printed).map(letters => letters.length < FEW ? 'few' as const : ownerOf(letters, index, files.length))
  const numbers = printed.map(numbersOf)
  const runs: (PageRange & { file: number })[] = []
  for (const [i, file] of owners.entries()) {
    if (file === null || file === 'few') { continue }
    const last = runs.at(-1)
    if (last?.file === file) { last.to = i + 1 }
    else { runs.push({ file, from: i + 1, to: i + 1 }) }
  }
  // Pages that several files may have were passed over within a run, which then cannot be longer than its file.
  const isTooLong = ({ file, from, to }: PageRange & { file: number }) => to - from + 1 > files[file]!.pages.length
    && owners.slice(from - 1, to).includes(null)

  const edges = runs.map(run => pagesBeyond(run, files[run.file]!.pages, numbers))
  const wide = runs.map(({ from, to }) => ({ from, to }))
  for (let i = 0; i <= runs.length; i += 1) {
    const [left, right] = [runs[i - 1], runs[i]]
    const gap = (right?.from ?? printed.length + 1) - (left?.to ?? 0) - 1
    const [after, before] = [left ? edges[i - 1]!.after : 0, right ? edges[i]!.before : 0]
    if (after === null || before === null) { continue }
    // Before the first file and after the last, pages of none may stand too, or some may be missing.
    if (left && right && after + before !== gap) { continue }
    if (left) { wide[i - 1]!.to += Math.min(after, gap) }
    if (right) { wide[i]!.from -= Math.min(before, gap) }
  }
  const places = files.map((_, file) => runs.flatMap((run, i) => run.file === file ? [wide[i]!] : []))
  return {
    ranges: places.map((own, file) => own.length === 1 && !runs.some(run => run.file === file && isTooLong(run)) ? own[0]! : null),
    places,
  }
}

/** The pages that are in no range, which are to be given to a file or said not to be needed. */
export function sparePages(ranges: (PageRange | null)[], count: number): SparePages[] {
  const given = ranges.filter(range => range !== null).sort((a, b) => a.from - b.from)
  const spare: SparePages[] = []
  let next = 1
  for (const { from, to } of [...given, { from: count + 1, to: count + 1 }]) {
    if (from > next) { spare.push({ from: next, to: from - 1, kind: next === 1 || from > count ? 'outside' : 'between' }) }
    next = Math.max(next, to + 1)
  }
  return spare
}

/** Gives the empty pages right after a file to it; one with anything on it may open the next, so it and those after it stay. */
export function withBlanks(ranges: (PageRange | null)[], count: number, blank: ReadonlySet<number>): (PageRange | null)[] {
  const spare = sparePages(ranges, count).filter(({ kind }) => kind === 'between')
  return ranges.map((range) => {
    const after = range && spare.find(({ from }) => from === range.to + 1)
    if (!after) { return range }
    let to = range.to
    while (to < after.to && blank.has(to + 1)) { to += 1 }
    return { from: range.from, to }
  })
}

/** The pages of a range by their numbers, from before the first to past the last. A number of the text may stand alone, so none are taken where no two are in step. */
function stepsOf(range: PageRange, pages: string[], printed: PageText[], isOfFile?: (page: number) => boolean): Step[] {
  const numbers = printed.map((page, i) => i + 1 >= range.from && i + 1 <= range.to ? numbersOf(page) : [])
  const line = numberLine(range, pages, numbers, isOfFile)
  const isInStep = new Set(line.map(({ page, at }) => page - at)).size < line.length
  return [{ page: range.from - 1, at: -1 }, ...(isInStep ? line : []), { page: range.to + 1, at: pages.length }]
}

/** Where the PDF lacks pages of a file: `count` of those in `pages`, which leaves out those that `own` has found all the same. */
export interface PageGap { pages: string[], count: number }
export function pageGaps(range: PageRange, { pages }: Pick<FileText, 'pages'>, printed: PageText[], own: AlignedPages['own'] = []): PageGap[] {
  const line = stepsOf(range, pages, printed)
  return line.slice(1).flatMap(({ page, at }, i): PageGap[] => {
    const before = line[i]!
    const count = (at - before.at) - (page - before.page)
    const all = pages.slice(before.at + 1, at)
    const left = all.filter((_, nth) => own[before.at + 1 + nth] === null)
    return count > 0 ? [{ pages: left.length >= count ? left : all, count }] : []
  })
}

/** With more of its pages than this that cannot be told apart, or half of them, a file is left for the converter to line up. */
const UNSURE = 4
const UNSURE_SHARE = 0.1
/** Two pages are the same where each has so great a share of the letters of the other, taken two by two, and so many at least. */
const SAME = 0.8
const SAME_LEAST = 8
interface Pairs { all: string[], kinds: Set<string> }
/** Across the ends of lines too, as a title may have a line for each letter. */
function pairsOf(letters: string): Pairs {
  const all = Array.from({ length: Math.max(0, letters.length - 1) }, (_, i) => letters.slice(i, i + 2))
  return { all, kinds: new Set(all) }
}
/** How much of two pages is the same, by the one that has less of the other. */
function likeness(one: Pairs, other: Pairs): number {
  const shareIn = ({ all }: Pairs, { kinds }: Pairs) => all.length >= SAME_LEAST ? all.filter(pair => kinds.has(pair)).length / all.length : 0
  return Math.min(shareIn(one, other), shareIn(other, one))
}
export interface AlignedPages {
  /** For each page of the file, its page of the PDF, null for one that the PDF lacks or that cannot be told. */
  own: (number | null)[]
  /** Pages of the PDF put in between, which the file has none for. */
  added: number[]
  /** Pages of the PDF some of which are the file's, with nothing to tell which. */
  unsure: number[]
  /** Whether some that go with no page have its text all the same, as where pages were taken out of the file and the rest numbered anew. */
  isDoubtful?: true
}
/** What was seen of the pages: those of the file with pictures or with anything at all, counted from 0, and the empty ones of the PDF. */
export interface SeenPages { pictured: ReadonlySet<number>, filled: ReadonlySet<number>, blank: ReadonlySet<number> }
/** Lines the pages of a file up with those of its range, by their numbers and then their text. Null where too little is known. */
export function alignPages(range: PageRange, { pages, texts, onPages }: FileText, printed: PageText[], { pictured, filled, blank }: SeenPages = { pictured: new Set(), filled: new Set(), blank: new Set() }): AlignedPages | null {
  // Most files have each page in its place, so the text is only read once it is needed.
  let grams: ReturnType<typeof indexOf> | null = null
  let letters: string[] | null = null
  const lettersOn = (page: number) => (letters ??= bodyLetters(printed))[page - 1]!
  const known = new Map<number, boolean>()
  function isOfFile(page: number): boolean {
    grams ??= indexOf([{ pages, texts }])
    const isOwn = known.get(page) ?? ownerOf(lettersOn(page), grams, 1) === 0
    known.set(page, isOwn)
    return isOwn
  }
  const own: (number | null)[] = pages.map(() => null)
  const added: number[] = []
  const unsure: number[] = []
  let undecided = 0
  const put = (found: number[], from: number) => found.forEach((page, i) => { own[from + i] = page })

  /** Gives the pages found between two known ones to the `count` pages of the file from `from` on. */
  function settle(found: number[], from: number, count: number) {
    if (!count) {
      added.push(...found)
      return
    }
    if (found.length === count) { return put(found, from) }
    if (!found.length) { return }
    if (found.length < count) {
      const lacking = count - found.length
      // Those right beside a page that is known, and with the text of the file's page there, are that page.
      const kept = Array.from({ length: count }, (_, nth) => pairsOf(lettersOf(onPages?.[from + nth] ?? '')))
      const isSame = (i: number, nth: number) => {
        const seen = pairsOf(lettersOn(found[i]!))
        const best = likeness(seen, kept[nth]!)
        // Text that two of them have alike does not tell which it is, while a spine may have most of the title page.
        return best >= SAME && kept.every((other, j) => j === nth || likeness(seen, other) < best)
      }
      let [first, end] = [0, found.length]
      while (from + count < pages.length && end > 0 && isSame(end - 1, lacking + end - 1)) { end -= 1 }
      while (from > 0 && first < end && isSame(first, first)) { first += 1 }
      put(found.slice(0, first), from)
      put(found.slice(end), from + lacking + end)
      const left = found.slice(first, end)
      if (left.length) { undecided += left.length + lacking }
      unsure.push(...left)
      return
    }
    const mine = found.flatMap((page, i) => isOfFile(page) ? [i] : [])
    const countOf = (pages: ReadonlySet<number>) => [...pages].filter(at => at >= from && at < from + count).length
    const empty = found.filter(page => blank.has(page))
    const drawn = found.filter(page => !blank.has(page))
    // One with only a table or a few words is not empty, though it has no picture.
    const seen = countOf(pictured) === count ? drawn : countOf(filled) ? [] : empty
    const chosen = [mine.map(i => found[i]!), seen].find(({ length }) => length === count)
    if (chosen) {
      put(chosen, from)
      added.push(...found.filter(page => !chosen.includes(page)))
      return
    }
    // One of the file's that can only be at one place parts those before it from those after.
    for (const [nth, i] of mine.entries()) {
      const least = Math.max(nth, count - (found.length - i))
      const most = Math.min(i, count - mine.length + nth)
      if (least !== most) { continue }
      settle(found.slice(0, i), from, least)
      own[from + least] = found[i]!
      settle(found.slice(i + 1), from + least + 1, count - least - 1)
      return
    }
    undecided += count
    unsure.push(...found)
  }

  const steps = stepsOf(range, pages, printed, isOfFile)
  for (const [i, { page, at }] of steps.slice(1).entries()) {
    const before = steps[i]!
    settle(pagesIn({ from: before.page + 1, to: page - 1 }), before.at + 1, at - before.at - 1)
    if (at < pages.length) { own[at] = page }
  }
  const isTooFew = undecided > Math.max(UNSURE, pages.length * UNSURE_SHARE) || undecided * 2 >= pages.length
  return undecided && isTooFew ? null : { own, added, unsure, ...(added.some(isOfFile) && { isDoubtful: true as const }) }
}

/**
 * Whether the pages of a file are in its PDF one after another, which the converter tells by itself.
 * It also leaves out the text of those that the PDF lacks at either end, which is right of a jacket and nothing else.
 */
export function isInRow(own: (number | null)[], widths: number[]): boolean {
  const first = own.findIndex(page => page !== null)
  const last = own.findLastIndex(page => page !== null)
  const usual = [...widths].sort((a, b) => a - b)[Math.floor(widths.length / 2)] ?? 0
  return first >= 0 && own.every((page, at) => at < first || at > last ? (widths[at] ?? 0) >= usual * COVER_WIDER : page === own[first]! + at - first)
}

/** The files whose pages are also given to another. */
export function overlapping(ranges: (PageRange | null)[]): number[] {
  return ranges.flatMap((own, i) => own && ranges.some((other, j) => j !== i && other && other.from <= own.to && own.from <= other.to) ? [i] : [])
}

type PageBox = Pick<PdfPage, 'view' | 'trim' | 'rotate'>
/** The width and height of a page of a PDF as it is seen, which one stored on its side has the other way round. */
export function sizeOf({ view, trim, rotate = 0 }: PageBox): [width: number, height: number] {
  const [left, bottom, right, top] = trim ?? view
  const [across, up] = [right! - left!, top! - bottom!]
  return rotate % 180 ? [up, across] : [across, up]
}
export const widthOf = (page: PageBox) => sizeOf(page)[0]

/** Whether most pages are as wide as two of the book. */
export function isInSpreads(widths: number[], pageWidth: number): boolean {
  return widths.filter(width => width >= pageWidth * 1.6).length > widths.length / 2
}
/** How many pages of a PDF are two of the book side by side, which the converter takes apart from this width on; the file may have pages as wide. */
export function spreadCount(widths: number[], pageWidth: number, ofFile: number[]): number {
  const countOf = (all: number[]) => all.filter(width => width >= pageWidth * 1.9).length
  return Math.max(0, countOf(widths) - countOf(ofFile))
}

/** The pages with text of their own, counted from 1. */
export function pagesWithText(printed: PageText[]): number[] {
  return bodyLetters(printed).flatMap((letters, i) => letters.length >= FEW ? [i + 1] : [])
}

/** A range as it is shown: 3–7, or 3. */
export const rangeSpan = ({ from, to }: PageRange) => from === to ? `${from}` : `${from}–${to}`
export const pagesIn = ({ from, to }: PageRange) => Array.from({ length: to - from + 1 }, (_, i) => from + i)

/** Whether a page drawn is of one colour, but for the marks of the printer at its edges. */
export function isBlankImage({ data, width, height }: { data: ArrayLike<number>, width: number, height: number }, [left, top, right, bottom]: number[]): boolean {
  const at = (x: number, y: number) => (Math.floor(y * height) * width + Math.floor(x * width)) * 4
  const first = at((left! + right!) / 2, (top! + bottom!) / 2)
  const [inX, inY] = [(right! - left!) * 0.02, (bottom! - top!) * 0.02]
  for (let y = Math.ceil((top! + inY) * height); y < (bottom! - inY) * height - 1; y += 1) {
    for (let x = Math.ceil((left! + inX) * width); x < (right! - inX) * width - 1; x += 1) {
      const i = (y * width + x) * 4
      if ([0, 1, 2].some(c => Math.abs(data[i + c]! - data[first + c]!) > 24)) { return false }
    }
  }
  return true
}

/** Whether the text of a PDF is outlines or pictures, so that no file can be proved by it: few pages have any, and not half of what the files have. */
export function isScan(printed: PageText[], texts: string[]): boolean {
  const count = (all: string[]) => all.reduce((sum, text) => sum + lettersOf(text).length, 0)
  const letters = count(printed.flatMap(page => page.map(({ text }) => text)))
  return !letters || (pagesWithText(printed).length < printed.length * 0.1 && letters * 2 < count(texts))
}

/** The width that most pages of the files have, as a cover among them is wider and a spine narrower. */
export function usualWidth(files: { pageWidth: number | null, count: number }[]): number | null {
  const known = files.flatMap(({ pageWidth, count }) => pageWidth ? [{ pageWidth, count }] : [])
  const countOf = (width: number) => known.reduce((sum, { pageWidth, count }) => sum + (Math.abs(pageWidth - width) < 1 ? count : 0), 0)
  return known.toSorted((a, b) => countOf(b.pageWidth) - countOf(a.pageWidth))[0]?.pageWidth ?? null
}
