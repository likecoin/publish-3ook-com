import type { BookMeta } from '@likecoin/docx-to-epub'
import type { BookFile, IdmlBook, IdmlBuildResult } from '@likecoin/docx-to-epub/idml'
import type { OpenedPdf, ReadIndd } from '~/composables/useInddFiles'
import type { CaptionedPicture } from '~/utils/inddDescriptions'
import type { InddWarningGroup } from '~/utils/indd-convert'
import { groupInddWarnings } from '~/utils/indd-convert'
import { isZip, readIdmlFile } from '~/utils/idmlFile'
import type { InddStep } from '~/utils/inddFailure'
import { InddConversionError, runInddConversion } from '~/utils/indd-worker-run'
import type { BuildChoices } from '~/utils/docxToEpub'
import { canDownload, canDownloadPreview, cleanMeta, coverMediaType, createGeneration, isPdfRefused, isSameChoices, pdfFailure, sleep } from '~/utils/docxToEpub'
import { leftOutItems } from '~/utils/inddLeftOut'
import type { FilePages, PairPages, Taken } from '~/utils/inddPairPages'
import { isBetter, isInPlace, pagesToRead, pairedItems, unevenPairs, unpairedItems } from '~/utils/inddPairPages'
import type { PageRange } from '~/utils/inddRanges'
import { pagesIn } from '~/utils/inddRanges'
import { ONE_FILE, nameItemPages, stemOf } from '~/utils/inddFiles'
import { getPdfDocument, pdfSource } from '~/utils/pdf'

/** Why the PDF could not be read, for the page to say beside it. */
export class InddPdfError extends Error {
  constructor(readonly reason: ReturnType<typeof pdfFailure> | 'scan') {
    super()
  }
}

export function useInddToEpub() {
  const { t: $t } = useI18n()

  const step = ref<1 | 2 | 3 | 4 | 5>(1)
  const indds = shallowRef<File[]>([])
  const pdfs = shallowRef<File[]>([])
  const cover = shallowRef<File | null>(null)
  const meta = ref<BookMeta>({ title: '', author: '', lang: 'zh-TW' })
  const book = shallowRef<IdmlBook | null>(null)
  const warnings = shallowRef<InddWarningGroup[]>([])
  const choices = ref<BuildChoices>({ hasSpacing: true })
  // What the last EPUB was made with; it stays on show until the author applies other choices.
  const builtChoices = shallowRef<BuildChoices>(choices.value)
  const result = shallowRef<IdmlBuildResult | null>(null)
  const confirmed = shallowRef(new Set<string>())
  const progress = ref('')
  /** What the last run was at, to tell where it failed. */
  let inddStep: InddStep = 'convert'
  /** The file it was at, for a book in several. */
  const fileInHand = shallowRef<File | null>(null)
  const { report, noteUntested } = useInddFailure('indd-to-epub')
  const headings = useHeadingReview(progress)
  const pictures = usePictureJudging(progress, wholePdf, () => describing.sent.value)
  const describing = usePictureDescribing(progress, {
    wholePdf,
    pictures: computed(() => result.value?.nameless ?? []),
    captioned: computed(() => (result.value as { captioned?: CaptionedPicture[] } | null)?.captioned ?? []),
    judged: () => pictures.sent.value,
    language: () => meta.value.lang,
  })

  const files = useInddFiles({
    readIndd,
    openPdf,
    onCompare: (file) => {
      inddStep = 'read'
      fileInHand.value = file
    },
  })
  /** One of each is read as it is; more are looked over first. */
  const isInFiles = computed(() => indds.value.length > 1 || pdfs.value.length > 1)
  /** The PDFs that the book was read with, and which pages of them, null for all. */
  let readWith: { file: File, taken: (number | null)[] | null }[] = []
  /** The files whose PDFs have another number of pages; `retold` are those read with all their pages after all, as their numbers did not go by their text. */
  let pairPages: { uneven: PairPages[], retold: ReadonlySet<File> } = { uneven: [], retold: new Set() }
  /** Where each page of the PDFs is printed, empty for a book in one file. */
  const places = shallowRef(ONE_FILE)
  const questions = useInddQuestions(book, meta, headings, places)
  const controller = new AbortController()
  const readGeneration = createGeneration()
  const buildGeneration = createGeneration()

  onScopeDispose(() => {
    readGeneration.bump()
    buildGeneration.bump()
    controller.abort()
  })

  function dropBook() {
    readGeneration.bump()
    readWith = []
    places.value = ONE_FILE
    book.value = null
    warnings.value = []
    headings.reset()
    pictures.reset()
    describing.reset()
  }
  watch([indds, pdfs], () => {
    files.keep([...indds.value, ...pdfs.value])
    dropBook()
  }, { flush: 'sync' })
  watch(files.plan, dropBook, { flush: 'sync' })
  // Anything the build reads makes the last EPUB stale; entering step ④ builds it again.
  const dropResult = () => {
    buildGeneration.bump()
    result.value = null
  }
  watch([book, cover, headings.structure, headings.splitLevels, questions.navLevel, questions.jacket, pictures.judged], dropResult, { flush: 'sync' })
  watch(meta, dropResult, { deep: true, flush: 'sync' })
  // Other titles leave other blank lines, so the author is asked again.
  watch(headings.structure, () => { choices.value = { ...choices.value, sceneBreaks: undefined } }, { flush: 'sync' })

  async function withProgress<T>(message: string, task: () => Promise<T>) {
    // Set before the first await so the buttons never look idle, then about a frame's wait so the text is painted.
    progress.value = message
    try {
      await sleep(16)
      return await task()
    }
    finally { progress.value = '' }
  }

  async function readIndd(file: File): Promise<ReadIndd> {
    inddStep = 'convert'
    fileInHand.value = file
    if (await isZip(file)) { return { idml: await readIdmlFile(file), warnings: [] } }
    const createWorker = () => new Worker(new URL('../workers/indd-convert.worker.ts', import.meta.url), { type: 'module' })
    const response = await runInddConversion(createWorker, file, controller.signal)
    if (!response.ok) { throw new InddConversionError(response) }
    noteUntested(file)
    return { idml: new Uint8Array(await response.idml.arrayBuffer()), warnings: response.warnings }
  }

  async function openPdf(file: File): Promise<OpenedPdf> {
    inddStep = 'pdf'
    fileInHand.value = file
    try {
      const data = await file.arrayBuffer()
      const { pdfTrims } = await import('@likecoin/docx-to-epub/idml')
      // First, as pdf.js takes the data away.
      const trims = await pdfTrims(new Uint8Array(data))
      return { document: await getPdfDocument(data, { hasPrintColours: true, isLayered: true, isWatched: true }), trims }
    }
    catch (error) { throw isPdfRefused(error) ? new InddPdfError(pdfFailure(error)) : error }
  }

  /** The PDFs of the book, each opened anew where a file for it was missing. */
  async function wholePdf() {
    const own = readWith
    const documents = []
    for (const { file } of own) {
      documents.push((await files.pdf(file)).document)
      // Closed or replaced meanwhile.
      if (readWith !== own) { return null }
    }
    return documents.length ? pdfSource(documents, undefined, own.map(({ taken }) => taken)) : null
  }

  /** Looks over the files of a book in several, for whoever makes it to see their order and pairs. */
  async function runCheck() {
    const isCurrent = readGeneration.start()
    try {
      await withProgress($t('indd_to_epub.progress_convert'), () => files.check(indds.value, pdfs.value, {
        isCurrent,
        onStep: (kind, { name }, current, total) => { progress.value = $t(`indd_to_epub.files_progress_${kind}`, { name, current, total }) },
      }))
      if (files.whole.value?.refusal === 'scan') { throw new InddPdfError('scan') }
    }
    catch (error) { if (isCurrent()) { throw error } }
  }

  async function runRange(at: number, range: PageRange) {
    const name = files.plan.value?.[at]?.indd.name ?? ''
    await withProgress($t('indd_to_epub.files_progress_compare', { name, current: 1, total: 1 }), () => files.setRange(at, range))
  }

  async function runRead() {
    const entries = isInFiles.value ? files.rows.value.filter(({ isLeftOut }) => !isLeftOut) : []
    const pairs = isInFiles.value ? entries.map(row => ({ indd: row.indd, pdf: row.pdfFile, taken: files.pagesTaken(row), inRow: row.pageRange ? pagesIn(row.pageRange) : null, printed: files.printedPages(row), isDoubtful: files.isDoubtful(row) })) : [{ indd: indds.value[0], pdf: pdfs.value[0], taken: null, inRow: null, printed: null, isDoubtful: false }]
    if (!pairs.length || pairs.some(({ indd, pdf }) => !indd || !pdf)) { return }
    const isCurrent = readGeneration.start()
    try {
      await withProgress($t('indd_to_epub.progress_convert'), async () => {
        const converted: ReadIndd[] = []
        const sources: OpenedPdf[] = []
        for (const { indd } of pairs) {
          converted.push(await files.indd(indd!))
          if (!isCurrent()) { return }
        }
        for (const { pdf } of pairs) {
          sources.push(await files.pdf(pdf!))
          if (!isCurrent()) { return }
        }
        const paired: (PairPages | null)[] = []
        for (const { indd, pdf, inRow } of pairs) {
          inddStep = 'pdf'
          fileInHand.value = pdf!
          paired.push(inRow ? null : await files.align(indd!, pdf!, isCurrent))
          if (!isCurrent()) { return }
        }
        inddStep = 'read'
        fileInHand.value = null
        const { hasChapterSequence, imprintOf, joinIdml, pagesOfFiles, readIdml, titleInfos } = await import('@likecoin/docx-to-epub/idml')
        const named = entries.length > 1 ? entries.map(({ name, pdfPages, likeness }): BookFile => ({ name: stemOf(name), pages: pdfPages, likeness })) : []
        const idml = await joinIdml(converted.map(one => one.idml))
        if (!isCurrent()) { return }
        const readAs = (taken: Taken[], at?: number) => {
          const isOwn = (_: unknown, i: number) => at === undefined || i === at
          const own = sources.filter(isOwn)
          const pdf = pdfSource(own.map(({ document }) => document), own.map(({ trims }) => trims), taken.filter(isOwn))
          return readIdml({
            idml: at === undefined ? idml : converted[at]!.idml,
            files: at === undefined ? named.map((file, i) => ({ ...file, pages: taken[i]?.length ?? file.pages })) : [],
            pdf,
            onPage: (current) => {
              if (isCurrent()) { progress.value = $t('indd_to_epub.progress_read', { current, total: pdf.numPages }) }
            },
          })
        }
        const byFile = pairs.map(({ indd, taken, inRow, printed, isDoubtful }, i): FilePages => ({ name: indd!.name, pages: entries[i]?.pages ?? [], taken, inRow, printed, isDoubtful, pair: paired[i]! }))
        const inRows = byFile.map(({ inRow }) => inRow)
        const taken = pagesToRead(byFile)
        let read = await readAs(taken)
        if (!isCurrent()) { return }
        // The numbers of an INDD that pages were taken out of may be those of others in print, which its text tells.
        const doubted = isInPlace(read) ? [] : byFile.flatMap(({ inRow }, i) => taken[i]?.join() === inRow?.join() ? [] : [i])
        const retold = new Set<File>()
        for (const at of doubted) {
          const alone = pairs.length > 1 ? await readAs(taken, at) : read
          if (!isCurrent()) { return }
          if (isInPlace(alone)) { continue }
          const other = await readAs(inRows, at)
          if (!isCurrent()) { return }
          if (!isBetter(other, alone)) {
            byFile[at]!.isDoubtful = true
            continue
          }
          taken[at] = inRows[at]!
          retold.add(pairs[at]!.indd!)
          if (pairs.length === 1) { read = other }
        }
        if (retold.size && pairs.length > 1) {
          read = await readAs(taken)
          if (!isCurrent()) { return }
        }
        readWith = pairs.map((one, i) => ({ file: one.pdf!, taken: taken[i]! }))
        pairPages = { uneven: unevenPairs(byFile, taken, read), retold }
        if (read.print.every(({ letters }) => !letters)) { throw new InddPdfError('scan') }
        warnings.value = groupInddWarnings(converted.flatMap(one => one.warnings))
        places.value = { files: named.map(({ name }) => name), pages: named.length ? pagesOfFiles(read) : new Map(), ...((files.isWhole.value || (pairs.length === 1 && taken[0])) && { whole: taken.flatMap(pages => pages!) }) }
        const titles = titleInfos(read)
        // Where the printed list of contents or the numbers of the chapters told the titles, AI has little to add.
        headings.reset(titles, (read.contents.size > 0 && titles.some(({ headingLevel }) => headingLevel)) || hasChapterSequence(read.infos), imprintOf(read), read.possible)
        await pictures.reset(read)
        describing.reset(read)
        if (!isCurrent()) { return }
        book.value = read
      })
    }
    catch (error) {
      if (!isCurrent()) { return }
      throw error
    }
    // Where the list of contents told no title, the text goes to AI only when asked for, as the page promises.
    if (isCurrent() && book.value && !book.value.contents.size) { await headings.runAi() }
  }

  async function runBuild() {
    const read = book.value
    if (!read || !readWith.length) { return }
    const isCurrent = buildGeneration.start()
    inddStep = 'build'
    fileInHand.value = null
    const coverFile = cover.value
    const mediaType = coverFile && coverMediaType(coverFile)
    const chosen = { ...choices.value }
    const described = describing.descriptions.value
    const built = await withProgress($t('docx_to_epub.progress_build'), async () => {
      const { buildIdml } = await import('@likecoin/docx-to-epub/idml')
      const coverData = coverFile && new Uint8Array(await coverFile.arrayBuffer())
      const pdf = await wholePdf()
      // One of them may have been opened anew.
      inddStep = 'build'
      fileInHand.value = null
      // The PDFs may have been closed meanwhile.
      if (!pdf || !isCurrent()) { return null }
      return buildIdml({
        book: read,
        pdf,
        cover: coverData && mediaType ? { data: coverData, mediaType } : undefined,
        meta: cleanMeta(meta.value),
        structure: headings.structure.value,
        judged: pictures.judged.value,
        descriptions: described,
        options: { splitLevels: headings.splitLevels.value, navLevel: questions.navLevel.value, jacket: questions.jacket.value, sceneBreaks: chosen.sceneBreaks && [...chosen.sceneBreaks], pangu: chosen.hasSpacing, hasTextOpeners: chosen.hasTextOpeners },
        onPicture: (current, total) => {
          if (isCurrent()) { progress.value = $t('indd_to_epub.progress_pictures', { current, total }) }
        },
      })
    }).catch((error) => {
      // One outdated fails as its PDF is closed, which is nobody's concern.
      if (isCurrent()) { throw error }
      return null
    })
    if (!built || !isCurrent()) { return }
    // Only other choices build over a result, and an item they leave as it was needs no second look.
    if (!result.value) { confirmed.value = new Set() }
    const leftOut = isInFiles.value ? leftOutItems({ ...files.leftOutOf(pairPages.retold), hasCover: !!coverFile }) : []
    const { uneven } = pairPages
    const ofPages = [...unpairedItems(uneven, read, built.report), ...pairedItems(uneven)]
    result.value = { ...built, report: [...leftOut, ...ofPages, ...built.report] }
    builtChoices.value = chosen
    describing.markBuilt(described)
  }

  /** Nothing else is to change the files meanwhile, as the text of a whole PDF is read for it. */
  async function runPair(at: number, file: File) {
    const name = files.plan.value?.[at]?.indd.name ?? ''
    await withProgress($t('indd_to_epub.files_progress_compare', { name, current: 1, total: 1 }), () => files.pair(at, file))
  }

  function reportFailure(error: unknown) {
    const known = [indds.value, pdfs.value].map(all => all.find(file => file === fileInHand.value) ?? (all.length === 1 ? all[0]! : null))
    return report(error, { step: inddStep, indd: known[0], pdf: known[1] })
  }

  const hasUnappliedChoices = computed(() => !!result.value && !isSameChoices(choices.value, builtChoices.value))
  // Asked once pages were kept as pictures, and as long as the answer is that they are not to be.
  const hasOpeners = computed(() => !!builtChoices.value.hasTextOpeners || !!result.value?.counts.openers)
  const baseName = computed(() => meta.value.title.trim() || 'book')
  const fileName = computed(() => `${baseName.value}.epub`)
  const isDownloadable = computed(() => !!result.value && canDownload(result.value.report, confirmed.value))
  const isPreviewDownloadable = computed(() => !!result.value && canDownloadPreview(result.value.report))

  // The bytes are taken before the import, which an edit can outlast by clearing `result`.
  async function saveEpub(name: string) {
    const epub = result.value?.epub
    if (!epub) { return }
    const blob = new Blob([epub as Uint8Array<ArrayBuffer>], { type: 'application/epub+zip' })
    const { saveAs } = await import('file-saver')
    saveAs(blob, name)
  }
  async function download() {
    if (isDownloadable.value) { await saveEpub(fileName.value) }
  }
  async function downloadPreview() {
    if (isPreviewDownloadable.value) { await saveEpub(`${baseName.value}-preview.epub`) }
  }
  async function downloadReport() {
    if (!result.value) { return }
    const { report, counts } = result.value
    const blob = new Blob([JSON.stringify({ counts, report: report.map(item => nameItemPages(item, places.value)) }, null, 2)], { type: 'application/json' })
    const { saveAs } = await import('file-saver')
    saveAs(blob, `${baseName.value}-report.json`)
  }

  return {
    step, indds, pdfs, files, isInFiles, fileInHand, places, cover, meta, book, warnings, choices, hasUnappliedChoices, hasOpeners, result, confirmed, progress, headings, pictures, describing, questions,
    runCheck, runRange, runPair, runRead, runBuild, reportFailure, fileName, isDownloadable, isPreviewDownloadable, download, downloadPreview, downloadReport,
  }
}
