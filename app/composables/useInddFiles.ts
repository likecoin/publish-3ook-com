import type { PdfSource } from '@likecoin/docx-to-epub'
import type { FilePair } from '@likecoin/docx-to-epub/idml'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { FileRow } from '~/utils/inddFiles'
import { BLOCKING_PROBLEMS, WRONG, fileNotes, inOrder, isCoverFile, suggestPairs } from '~/utils/inddFiles'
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
}

const NO_PAGES: PdfSource = { numPages: 0, page: () => Promise.reject(new Error('No page')), render: () => Promise.reject(new Error('No page')) }
// Of two, the lower, as the jacket is the wider.
const middleOf = (all: number[]) => [...all].sort((a, b) => a - b)[Math.floor((all.length - 1) / 2)] ?? 0

/** The files of a book in several: what each is, their order and their pairs, to be looked over before they are read as one. */
export function useInddFiles({ readIndd, openPdf, onCompare }: { readIndd: (file: File) => Promise<ReadIndd>, openPdf: (file: File) => Promise<OpenedPdf>, onCompare: (indd: File) => void }) {
  // Kept by file, so that adding one more does not read the rest again.
  const indds = new Map<File, ReadIndd>()
  const pdfs = new Map<File, OpenedPdf>()
  const pairs = new WeakMap<File, Map<File | null, FilePair>>()
  let chosen = new Set<File>()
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
    const own = await openPdf(file)
    if (isGone(file)) {
      own.document.destroy()
      throw new Error('The file was removed')
    }
    known?.document.destroy()
    pdfs.set(file, own)
    return own
  }
  const sourceOf = ({ document, trims }: OpenedPdf) => pdfSource([document], [trims])

  async function compare(inddFile: File, pdfFile: File | null): Promise<FilePair> {
    const own = pairs.get(inddFile) ?? new Map<File | null, FilePair>()
    pairs.set(inddFile, own)
    const known = own.get(pdfFile)
    if (known) { return known }
    const { comparePair } = await import('@likecoin/docx-to-epub/idml')
    const { idml } = await indd(inddFile)
    const source = pdfFile ? sourceOf(await pdf(pdfFile)) : NO_PAGES
    // Both are open, so what fails from here on is the reading of the INDD.
    onCompare(inddFile)
    const found = await comparePair({ idml, pdf: source })
    own.set(pdfFile, found)
    // The fonts and pages of every PDF would be kept until the book is made.
    if (pdfFile) { await pdfs.get(pdfFile)?.document.cleanup() }
    return found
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
  }
  onScopeDispose(() => keep([]))

  /** Reads all the files and proposes an order and pairs; `onStep` is told of each file as it is begun. */
  async function check(inddFiles: File[], pdfFiles: File[], { isCurrent, onStep }: { isCurrent: () => boolean, onStep: (kind: 'convert' | 'pdf' | 'compare', file: File, at: number, total: number) => void }) {
    for (const [i, file] of inddFiles.entries()) {
      onStep('convert', file, i + 1, inddFiles.length)
      await indd(file)
      if (!isCurrent()) { return }
    }
    const widths = new Map<File, number>()
    for (const [i, file] of pdfFiles.entries()) {
      onStep('pdf', file, i + 1, pdfFiles.length)
      const source = sourceOf(await pdf(file))
      if (!isCurrent()) { return }
      const { view } = await source.page(1)
      widths.set(file, view[2]! - view[0]!)
    }
    const usual = middleOf([...widths.values()])
    const isCoverPdf = (file: File) => isCoverFile({ name: file.name, count: pdfs.get(file)!.document.numPages, width: widths.get(file)! }, usual)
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
      const isCover = own ? isCoverPdf(own) : isCoverFile({ name: file.name, count: counts[at]!.count, width: 0 }, usual)
      return { indd: file, pdf: own, isCover, isLeftOut: isCover }
    })
    const own = (entry: FileEntry) => ({ entry, name: entry.indd.name, pages: pairs.get(entry.indd)!.get(null)!.pages })
    coverPdfs.value = new Set(pdfFiles.filter(file => !proposed.includes(file) && isCoverPdf(file)))
    plan.value = [...entries.filter(({ isCover }) => isCover), ...inOrder(entries.filter(({ isCover }) => !isCover).map(own)).map(({ entry }) => entry)]
  }

  function rowOf({ indd: file, pdf: other }: FileEntry): FileRow {
    const own = pairs.get(file)
    return { name: file.name, pages: own?.get(null)?.pages ?? [], pdf: other?.name ?? null, sizes: other ? `${file.size}/${other.size}` : undefined, pdfPages: other ? pdfs.get(other)?.document.numPages ?? 0 : 0, likeness: own?.get(other)?.likeness ?? null }
  }
  const rows = computed(() => {
    return plan.value?.map(entry => ({ ...entry, ...rowOf(entry), file: entry.indd, pdfFile: entry.pdf })) ?? []
  })
  const taken = computed(() => rows.value.filter(({ isLeftOut }) => !isLeftOut))
  const notes = computed(() => fileNotes(taken.value))
  /** The PDFs that go with no file, but for those of the cover. */
  const unusedOf = (pdfFiles: File[]) => plan.value ? pdfFiles.filter(file => !coverPdfs.value.has(file) && !plan.value!.some(entry => entry.pdf === file)) : []
  const isReady = computed(() => taken.value.length > 0 && !notes.value.some(({ problem }) => BLOCKING_PROBLEMS.has(problem)))

  function change(at: number, entry: Partial<FileEntry>) {
    plan.value = plan.value!.map((one, i) => i === at ? { ...one, ...entry } : one)
  }
  function move(at: number, to: number) {
    if (!plan.value || to < 0 || to >= plan.value.length) { return }
    plan.value = moveItem(plan.value, at, to)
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

  return { plan, rows, notes, isReady, indd, pdf, keep, check, change, move, pair, unusedOf }
}
