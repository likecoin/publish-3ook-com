import type { PdfSource } from '@likecoin/docx-to-epub'
import type { FilePair } from '@likecoin/docx-to-epub/idml'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { FileRow } from '~/utils/inddFiles'
import { BLOCKING_PROBLEMS, WRONG, byName, fileNotes, inOrder, isAboutHalf, isCounted, isCoverFile, suggestPairs } from '~/utils/inddFiles'
import type { PairPages } from '~/utils/inddPairPages'
import type { PageRange } from '~/utils/inddRanges'
import { idmlPageWidth, isInSpreads, overlapping, pagesIn, rangeSpan, sizeOf, widthOf } from '~/utils/inddRanges'
import type { LeftOut } from '~/utils/inddLeftOut'
import { moveItem } from '~/utils/docxToEpub'
import { isPdfIncomplete, pdfSource } from '~/utils/pdf'

export interface OpenedPdf { document: PDFDocumentProxy, trims: Map<number, number[]> }
export interface ReadIndd { idml: Uint8Array, warnings: string[] }

/** One INDD of the book, with the PDF it goes with. */
export interface FileEntry {
  indd: File
  pdf: File | null
  /** The files of a cover are left out unless asked for. */
  isLeftOut: boolean
  isCover: boolean
  /** Its pages in a PDF of the whole book, null where they are not known; left out where it has a PDF of its own. */
  range?: PageRange | null
  /** Where its text was found, for one with no range. */
  foundAt?: PageRange[]
}
/** With whether a PDF of about half the pages has two on each. */
type KnownPair = FilePair & { isInSpreads?: boolean }
type CheckKind = 'convert' | 'pdf' | 'compare' | 'find'

const NO_PAGES: PdfSource = { numPages: 0, page: () => Promise.reject(new Error('No page')), render: () => Promise.reject(new Error('No page')) }
// Of two, the lower, as the jacket is the wider.
const middleOf = (all: number[]) => [...all].sort((a, b) => a - b)[Math.floor((all.length - 1) / 2)] ?? 0

/** The files of a book in several: what each is, their order and their pairs, to be looked over before they are read as one. */
export function useInddFiles({ readIndd, openPdf, onCompare }: { readIndd: (file: File) => Promise<ReadIndd>, openPdf: (file: File) => Promise<OpenedPdf>, onCompare: (indd: File) => void }) {
  // Kept by file, so that adding one more does not read the rest again.
  const indds = new Map<File, ReadIndd>()
  const pdfs = new Map<File, OpenedPdf>()
  const pairs = new WeakMap<File, Map<File | null, Map<string, KnownPair>>>()
  /** The PDFs being opened, so that two that ask for one at once get the same. */
  const opening = new Map<File, Promise<OpenedPdf>>()
  const inWhole = useWholePdf()
  let chosen = new Set<File>()
  /** Whether the files stand as in the PDF, and not in an order given by hand. */
  let isAsInPdf = true
  /** Those whose pages were changed to some that cannot be. */
  const mistyped = shallowRef(new Set<File>())
  /** How often other pages of a file could not be taken, at which its fields show again what it has. */
  const refusals = shallowRef(new Map<File, number>())
  /** Whether it was removed while it was being read. */
  const isGone = (file: File) => !chosen.has(file)
  const plan = shallowRef<FileEntry[] | null>(null)
  /** The PDFs that are of the cover, which need no INDD. */
  const coverPdfs = shallowRef(new Set<File>())

  async function indd(file: File) {
    const known = indds.get(file) ?? await readIndd(file)
    if (!isGone(file)) { indds.set(file, known) }
    return known
  }
  /** Opened anew where a file for it was missing, as pdf.js does not ask for one twice. */
  async function pdf(file: File) {
    const known = pdfs.get(file)
    if (known && !isPdfIncomplete(known.document)) { return known }
    const own = opening.get(file) ?? open(file).finally(() => opening.delete(file))
    opening.set(file, own)
    return own
  }
  async function open(file: File) {
    const own = await openPdf(file)
    if (isGone(file)) {
      own.document.destroy()
      throw new Error('The file was removed')
    }
    pdfs.get(file)?.document.destroy()
    pdfs.set(file, own)
    return own
  }
  const sourceOf = ({ document, trims }: OpenedPdf) => pdfSource([document], [trims])
  const knownPair = (inddFile: File, pdfFile: File | null, range?: PageRange | null) => pairs.get(inddFile)?.get(pdfFile)?.get(range ? rangeSpan(range) : '')

  async function compare(inddFile: File, pdfFile: File | null, range?: PageRange | null): Promise<FilePair> {
    const known = knownPair(inddFile, pdfFile, range)
    if (known) { return known }
    const { comparePair } = await import('@likecoin/docx-to-epub/idml')
    const { idml } = await indd(inddFile)
    const source = range ? inWhole.textOf(range) : pdfFile ? sourceOf(await pdf(pdfFile)) : NO_PAGES
    // Both are open, so what fails from here on is the reading of the INDD.
    onCompare(inddFile)
    const found: KnownPair = await comparePair({ idml, pdf: source })
    if (pdfFile && !range && isAboutHalf(found.pages.length, source.numPages)) {
      const pageWidth = await idmlPageWidth(idml)
      // The first and the last may be alone where the others are in twos.
      const widths = await Promise.all([1, 2].filter(number => number <= source.numPages).map(async number => widthOf(await source.page(number))))
      found.isInSpreads = !pageWidth || widths.some(width => isInSpreads([width], pageWidth))
    }
    const own = pairs.get(inddFile) ?? new Map<File | null, Map<string, KnownPair>>()
    pairs.set(inddFile, own.set(pdfFile, (own.get(pdfFile) ?? new Map<string, KnownPair>()).set(range ? rangeSpan(range) : '', found)))
    // The fonts and pages of every PDF would be kept until the book is made.
    if (pdfFile && !range) { await pdfs.get(pdfFile)?.document.cleanup() }
    return found
  }

  /** How the pages of a file and those of its own PDF go together, where their counts differ. */
  async function align(inddFile: File, pdfFile: File, isCurrent: () => boolean): Promise<PairPages | null> {
    const { pages } = await compare(inddFile, null)
    const opened = await pdf(pdfFile)
    const source = sourceOf(opened)
    if (!isCurrent() || source.numPages === pages.length) { return null }
    const inPdf = useWholePdf()
    await inPdf.read(source, new Map([[inddFile, (await indd(inddFile)).idml]]), { isCurrent, onPage: () => {} })
    if (!isCurrent() || !inPdf.whole.value) { return null }
    const counts = { name: inddFile.name, pages, pdfPages: source.numPages }
    const range = { from: 1, to: source.numPages }
    // The converter takes these apart, and then has as many.
    if (source.numPages + inPdf.spreadsIn(inddFile, range) === pages.length) { return null }
    if (inPdf.whole.value.refusal) { return { ...counts, aligned: null } }
    await inPdf.look(source, [{ file: inddFile, pages, range }])
    await opened.document.cleanup()
    return isCurrent() ? { ...counts, aligned: inPdf.inPlaceOf(inddFile, pages) } : null
  }

  /** Lets go of the files that are no longer among those chosen, and of the plan made of them. */
  function keep(files: File[]) {
    chosen = new Set(files)
    for (const [file, { document }] of pdfs) {
      if (chosen.has(file)) { continue }
      document.destroy()
      pdfs.delete(file)
    }
    for (const file of indds.keys()) { if (isGone(file)) { indds.delete(file) } }
    plan.value = null
    coverPdfs.value = new Set()
    isAsInPdf = true
    mistyped.value = new Set()
    inWhole.reset()
  }
  onScopeDispose(() => keep([]))

  /** Reads all the files and proposes an order and pairs; `onStep` is told of each file as it is begun. */
  async function check(inddFiles: File[], pdfFiles: File[], { isCurrent, onStep }: { isCurrent: () => boolean, onStep: (kind: CheckKind, file: File, at: number, total: number) => void }) {
    for (const [i, file] of inddFiles.entries()) {
      onStep('convert', file, i + 1, inddFiles.length)
      await indd(file)
      if (!isCurrent()) { return }
    }
    if (inddFiles.length > 1 && pdfFiles.length === 1) { return checkWhole(inddFiles, pdfFiles[0]!, { isCurrent, onStep }) }
    const widths = new Map<File, number>()
    for (const [i, file] of pdfFiles.entries()) {
      onStep('pdf', file, i + 1, pdfFiles.length)
      const source = sourceOf(await pdf(file))
      if (!isCurrent()) { return }
      widths.set(file, widthOf(await source.page(1)))
    }
    const usual = middleOf([...widths.values()])
    const isCoverPdf = (file: File, width = widths.get(file)!) => isCoverFile({ name: file.name, count: pdfs.get(file)!.document.numPages, width }, usual)
    const counts: { name: string, count: number }[] = []
    for (const file of inddFiles) { counts.push({ name: file.name, count: (await compare(file, null)).pages.length }) }
    const byFileName = new Map(pdfFiles.map(file => [file.name, file]))
    const proposed = suggestPairs(counts, pdfFiles.map(file => ({ name: file.name, count: pdfs.get(file)!.document.numPages }))).map(name => name === null ? null : byFileName.get(name)!)
    // What the names tell goes by the text, which may be that of another.
    const likeness = async (at: number, file: File) => (await compare(inddFiles[at]!, file)).likeness
    for (const [at, file] of proposed.entries()) {
      onStep('compare', inddFiles[at]!, at + 1, inddFiles.length)
      if (file && (await likeness(at, file) ?? 1) < WRONG) { proposed[at] = null }
      if (!isCurrent()) { return }
    }
    for (const [at, file] of proposed.entries()) {
      if (file) { continue }
      const found: { file: File, likeness: number }[] = []
      for (const other of pdfFiles.filter(one => !proposed.includes(one))) { found.push({ file: other, likeness: await likeness(at, other) ?? 0 }) }
      if (!isCurrent()) { return }
      const best = found.sort((a, b) => b.likeness - a.likeness)[0]
      if (best && best.likeness >= WRONG) { proposed[at] = best.file }
    }
    const entries = inddFiles.map((file, at): FileEntry => {
      const own = proposed[at]!
      const { count } = counts[at]!
      const pdfPages = own ? pdfs.get(own)!.document.numPages : 0
      // A short chapter in spreads is as wide as a jacket.
      const isChapter = !!own && pdfPages > 1 && !!knownPair(file, own)?.isInSpreads
      const isCover = isCoverFile({ name: file.name, count, width: 0 }, usual) || (!!own && isCoverPdf(own, isChapter ? 0 : undefined))
      return { indd: file, pdf: own, isCover, isLeftOut: isCover }
    })
    const own = (entry: FileEntry) => ({ entry, name: entry.indd.name, pages: knownPair(entry.indd, null)!.pages })
    coverPdfs.value = new Set(pdfFiles.filter(file => !proposed.includes(file) && isCoverPdf(file)))
    plan.value = [...entries.filter(({ isCover }) => isCover), ...inOrder(entries.filter(({ isCover }) => !isCover).map(own)).map(({ entry }) => entry)]
  }

  /** Finds each file in one PDF of the whole book, in whose order they are put. */
  async function checkWhole(inddFiles: File[], pdfFile: File, { isCurrent, onStep }: { isCurrent: () => boolean, onStep: (kind: CheckKind, file: File, at: number, total: number) => void }) {
    onStep('pdf', pdfFile, 1, 1)
    const opened = await pdf(pdfFile)
    const source = sourceOf(opened)
    const idmls = new Map<File, Uint8Array>()
    for (const file of inddFiles) { idmls.set(file, (await indd(file)).idml) }
    if (!isCurrent()) { return }
    await inWhole.read(source, idmls, { isCurrent, onPage: (page, total) => onStep('find', pdfFile, page, total) })
    if (!isCurrent() || inWhole.whole.value?.refusal) { return }
    const own: { file: File, pages: string[] }[] = []
    for (const file of inddFiles) { own.push({ file, pages: (await compare(file, null)).pages }) }
    const { ranges, places } = await inWhole.find(source, own)
    if (!isCurrent()) { return }
    for (const [at, range] of ranges.entries()) {
      onStep('compare', inddFiles[at]!, at + 1, inddFiles.length)
      if (range) { await compare(inddFiles[at]!, pdfFile, range) }
      if (!isCurrent()) { return }
    }
    await opened.document.cleanup()
    if (!isCurrent()) { return }
    plan.value = inOrderOf('pdf', own.map(({ file, pages }, at): FileEntry => {
      const isCover = isCoverFile({ name: file.name, count: pages.length, width: 0 }, 1)
      return { indd: file, pdf: pdfFile, range: ranges[at], foundAt: places[at], isCover, isLeftOut: isCover }
    }))
  }
  /** The files by where they are in the PDF, or by their names; those not in the PDF come last. */
  function inOrderOf(kind: 'pdf' | 'name', entries: FileEntry[]): FileEntry[] {
    const sorted = [...entries].sort((a, b) => byName(a.indd.name, b.indd.name))
    return kind === 'name' ? sorted : sorted.sort((a, b) => (a.range?.from ?? Infinity) - (b.range?.from ?? Infinity) || 0)
  }

  function rowOf({ indd: file, pdf: other, range, foundAt }: FileEntry, isOverlapping: boolean): FileRow {
    const own = { name: file.name, pages: knownPair(file, null)?.pages ?? [], pdf: other?.name ?? null, likeness: other && range !== null ? knownPair(file, other, range)?.likeness ?? null : null }
    if (range !== undefined) {
      return { ...own, pdfPages: range ? inWhole.takenBy({ file, pages: own.pages, range }).own.length : 0, range: range && rangeSpan(range), places: foundAt?.map(rangeSpan), isOverlapping }
    }
    return { ...own, sizes: other ? `${file.size}/${other.size}` : undefined, pdfPages: other ? pdfs.get(other)?.document.numPages ?? 0 : 0, isInSpreads: knownPair(file, other)?.isInSpreads }
  }
  const rangeOf = ({ file, pages, pageRange, isLeftOut }: { file: File, pages: string[], pageRange?: PageRange | null, isLeftOut?: boolean }) => ({ file, pages, range: pageRange ?? null, isLeftOut })
  const rows = computed(() => {
    const clashes = overlapping(plan.value?.map(({ range, isLeftOut }) => isLeftOut ? null : range ?? null) ?? [])
    return plan.value?.map((entry, at) => {
      const { indd, pdf, range, isCover, isLeftOut } = entry
      return { ...rowOf(entry, clashes.includes(at)), indd, isCover, isLeftOut, file: indd, pdfFile: pdf, pageRange: range }
    }) ?? []
  })
  const taken = computed(() => rows.value.filter(({ isLeftOut }) => !isLeftOut))
  const notes = computed(() => fileNotes(taken.value))
  /** The PDFs that go with no file, but for those of the cover. */
  const unusedOf = (pdfFiles: File[]) => plan.value && !isWhole.value ? pdfFiles.filter(file => !coverPdfs.value.has(file) && !plan.value!.some(entry => entry.pdf === file)) : []
  const isWhole = computed(() => !!inWhole.whole.value && !!plan.value)
  const questions = computed(() => isWhole.value ? inWhole.questionsOf(rows.value.map(rangeOf)) : [])
  /** The two orders to choose from, where the names are counted in another than the PDF has. */
  const orders = computed(() => {
    const known = isWhole.value ? plan.value!.filter(({ isLeftOut, range }) => !isLeftOut && range) : []
    const now = known.map(({ indd }) => indd.name)
    if (!known.length || !known.every(({ indd }) => isCounted(indd.name))) { return null }
    const [byPdf, byNames] = [inOrderOf('pdf', known), inOrderOf('name', known)].map(all => all.map(({ indd }) => indd.name)) as [string[], string[]]
    const isSame = (a: string[], b: string[]) => a.every((name, i) => name === b[i])
    // `chosen` is null once they were moved one by one.
    return isSame(byPdf, byNames) ? null : { pdf: byPdf, name: byNames, chosen: isSame(now, byPdf) ? 'pdf' as const : isSame(now, byNames) ? 'name' as const : null }
  })
  function putInOrder(kind: 'pdf' | 'name') {
    if (!plan.value) { return }
    plan.value = inOrderOf(kind, plan.value)
    isAsInPdf = kind === 'pdf'
  }
  /** The pages of its PDF that a file is read with, null for all. */
  const pagesTaken = (row: Parameters<typeof rangeOf>[0]) => row.pageRange ? inWhole.takenBy(rangeOf(row)).own : null
  const isDoubtful = (row: Parameters<typeof rangeOf>[0]) => !!row.pageRange && !!inWhole.takenBy(rangeOf(row)).isDoubtful
  /** How many pages of the book are in the range of a file, two of them where they are side by side. */
  const printedPages = ({ file, pageRange }: { file: File, pageRange?: PageRange | null }) => pageRange ? pagesIn(pageRange).length + inWhole.spreadsIn(file, pageRange) : null
  /** What of the files is not in the book, for its report; `inRow` are those read with all the pages of their ranges after all. */
  function leftOutOf(inRow: ReadonlySet<File>): Omit<LeftOut, 'hasCover'> {
    const spares = isWhole.value ? inWhole.sparesOf(rows.value.map(row => ({ ...rangeOf(row), isInRow: inRow.has(row.file) }))) : []
    const pagesOf = (isUnsure: boolean) => spares.filter(({ kind }) => (kind === 'unsure') === isUnsure).flatMap(({ pages }) => pages).sort((a, b) => a - b)
    const pages = pagesOf(false)
    return {
      files: rows.value.filter(({ isLeftOut }) => isLeftOut).map(({ name, pages, isCover, range }) => ({ name, pages: pages.length, isCover, isNotFound: range === null })),
      pages,
      unsurePages: pagesOf(true),
      textPages: pages.filter(page => inWhole.whole.value!.withText.has(page)),
    }
  }
  const isReady = computed(() => questions.value.every(({ key }) => inWhole.answered.value.has(key)) && taken.value.length > 0 && !taken.value.some(({ file }) => mistyped.value.has(file)) && !notes.value.some(({ problem }) => BLOCKING_PROBLEMS.has(problem)))

  function change(at: number, entry: Partial<FileEntry>) {
    plan.value = plan.value!.map((one, i) => i === at ? { ...one, ...entry } : one)
  }
  function move(at: number, to: number) {
    if (!plan.value || to < 0 || to >= plan.value.length) { return }
    plan.value = moveItem(plan.value, at, to)
    isAsInPdf = false
  }
  /** Gives a file another PDF; the file that had it gets the one given up. */
  async function pair(at: number, file: File) {
    const entries = plan.value
    const before = entries?.[at]
    if (!before || before.pdf === file) { return }
    const other = entries.findIndex(entry => entry.pdf === file)
    await compare(before.indd, file)
    if (other >= 0 && before.pdf) { await compare(entries[other]!.indd, before.pdf) }
    if (plan.value !== entries) { return }
    plan.value = entries.map((entry, i) => i === at ? { ...entry, pdf: file } : i === other ? { ...entry, pdf: before.pdf } : entry)
  }

  /** Gives a file other pages of the PDF of the whole book. */
  async function setRange(at: number, range: PageRange) {
    const entries = plan.value
    const before = entries?.[at]
    const { count = 0 } = inWhole.whole.value ?? {}
    if (!entries || !before?.pdf || range.from < 1 || range.to > count || range.from > range.to) { return }
    const changed = entries.map((entry, i) => i === at ? { ...entry, range } : entry)
    try {
      await compare(before.indd, before.pdf, range)
      const own = changed.map(({ indd: file, range, isLeftOut }) => ({ file, pages: knownPair(file, null)!.pages, range: range ?? null, isLeftOut }))
      await inWhole.look(sourceOf(await pdf(before.pdf)), own)
    }
    catch (error) {
      if (before.range) { refusals.value = new Map(refusals.value).set(before.indd, (refusals.value.get(before.indd) ?? 0) + 1) }
      throw error
    }
    if (plan.value === entries) { plan.value = isAsInPdf ? inOrderOf('pdf', changed) : changed }
  }
  function setMistyped(file: File, isWrong: boolean) {
    const all = new Set(mistyped.value)
    if (isWrong) { all.add(file) }
    else { all.delete(file) }
    mistyped.value = all
  }
  /** A small picture of a page of the PDF of the whole book. */
  async function drawPage(number: number, height: number): Promise<ImageData | null> {
    const file = plan.value?.[0]?.pdf
    if (!file) { return null }
    // The whole page is drawn, not what is kept once cut.
    const { view, rotate } = inWhole.whole.value!.boxes[number - 1]!
    return await sourceOf(await pdf(file)).render(number, height / sizeOf({ view, rotate })[1]) as ImageData
  }

  return {
    plan, rows, refusals, notes, isReady, isWhole, whole: inWhole.whole, questions, answered: inWhole.answered, orders, leftOutOf, pagesTaken, isDoubtful, printedPages, align,
    indd, pdf, keep, check, change, move, pair, unusedOf, answer: inWhole.answer, putInOrder, setRange, setMistyped, drawPage,
  }
}
