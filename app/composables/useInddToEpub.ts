import type { BookMeta } from '@likecoin/docx-to-epub'
import type { BookFile, IdmlBook, IdmlBuildResult, IdmlProgress } from '@likecoin/docx-to-epub/idml'
import type { OpenedPdf, ReadIndd } from '~/composables/useInddFiles'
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
import { stageShown } from '~/utils/inddToEpub'
import { getPdfDocument, pdfSource } from '~/utils/pdf'
import { createPdfQueue, guardedPdf } from '~/utils/pdfQueue'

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
  const work = useWorkProgress()
  const progress = work.text
  /** Whether the text and the pages with pictures may go to AI without asking again. */
  const hasConsent = ref(false)
  /** Stops what the page is waiting for, null where nothing can be stopped. */
  const running = shallowRef<AbortController | null>(null)
  const isCancelling = ref(false)
  const queue = createPdfQueue()
  /** Cuts out pictures while the titles are looked over; ended only with the book, as the EPUB may be waiting for it. */
  let preparing: AbortController | null = null
  /** Whether the EPUB is being made, for which all is urgent. */
  let isBuilding = false
  /** What the last run was at, to tell where it failed. */
  let inddStep: InddStep = 'convert'
  /** The file it was at, for a book in several. */
  const fileInHand = shallowRef<File | null>(null)
  const { report, noteUntested } = useInddFailure('indd-to-epub')
  const headings = useHeadingReview(progress)
  const pictures = usePictureJudging(() => wholePdf())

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
    running.value?.abort()
    preparing?.abort()
  })

  function dropBook() {
    readGeneration.bump()
    preparing?.abort()
    readWith = []
    places.value = ONE_FILE
    book.value = null
    warnings.value = []
    headings.reset()
    pictures.reset()
  }
  watch([indds, pdfs], () => {
    files.keep([...indds.value, ...pdfs.value])
    // What was chosen for one book is not for the next.
    choices.value = { hasSpacing: true }
    builtChoices.value = choices.value
    dropBook()
  }, { flush: 'sync' })
  watch(files.plan, dropBook, { flush: 'sync' })
  // Anything the build reads makes the last EPUB stale; entering step ④ builds it again.
  const dropResult = () => {
    buildGeneration.bump()
    result.value = null
  }
  watch([book, cover, headings.structure, headings.splitLevels, questions.navLevel, questions.isSignedInNav, questions.jacket, pictures.judged], dropResult, { flush: 'sync' })
  watch(meta, dropResult, { deep: true, flush: 'sync' })
  // Other titles and chapters leave other blank lines, so the author is asked again.
  watch([headings.structure, headings.splitLevels], () => { choices.value = { ...choices.value, sceneBreaks: undefined } }, { flush: 'sync' })

  async function withProgress<T>(message: string, task: () => Promise<T>) {
    // Set before the first await so the buttons never look idle, then about a frame's wait so the text is painted.
    progress.value = message
    try {
      await sleep(16)
      return await task()
    }
    finally { progress.value = '' }
  }

  function showStage(one: IdmlProgress) {
    const { stage, count } = stageShown(one)
    work.show($t(`indd_to_epub.stage_${stage.replaceAll('-', '_')}`), count)
  }

  /** Does something the page waits for, which `cancel` can stop. */
  async function cancellable(task: (signal: AbortSignal) => Promise<void>) {
    const own = new AbortController()
    running.value = own
    isCancelling.value = false
    try { await task(own.signal) }
    finally {
      if (running.value === own) {
        running.value = null
        isCancelling.value = false
      }
    }
  }
  /** Goes back to before what is under way was begun, with all that was filled in and what AI has answered. */
  function cancel() {
    if (!running.value || isCancelling.value) { return }
    isCancelling.value = true
    // Without the book there is nothing to go on with, and with it only the titles were still asked about.
    if (!book.value) { readGeneration.bump() }
    buildGeneration.bump()
    headings.stopAi()
    running.value.abort()
  }

  watch(hasConsent, (isGiven) => { if (!isGiven) { pictures.stop() } }, { flush: 'sync' })

  async function readIndd(file: File): Promise<ReadIndd> {
    inddStep = 'convert'
    fileInHand.value = file
    if (await isZip(file)) { return { idml: await readIdmlFile(file), warnings: [] } }
    const createWorker = () => new Worker(new URL('../workers/indd-convert.worker.ts', import.meta.url), { type: 'module' })
    const response = await runInddConversion(createWorker, file, (running.value ?? controller).signal)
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
  async function wholePdf(signal?: AbortSignal, isUrgent?: () => boolean) {
    const own = readWith
    const documents = []
    for (const { file } of own) {
      documents.push((await files.pdf(file)).document)
      // Closed or replaced meanwhile.
      if (readWith !== own) { return null }
    }
    return documents.length ? guardedPdf(pdfSource(documents, undefined, own.map(({ taken }) => taken)), { queue, signal, isUrgent }) : null
  }

  /** Cuts out what no title or answer changes. It all stays here, so it needs no leave. */
  async function prepare(read: IdmlBook) {
    const own = new AbortController()
    preparing = own
    try {
      const { prepareIdml } = await import('@likecoin/docx-to-epub/idml')
      // The pages for AI go first, until the EPUB waits for these.
      const pdf = await wholePdf(own.signal, () => isBuilding)
      if (pdf && !own.signal.aborted) { await prepareIdml({ book: read, pdf, signal: own.signal }) }
    }
    catch { /* What is lacking is cut out when the EPUB is made, which tells of what fails then. */ }
  }

  /** Looks over the files of a book in several, for whoever makes it to see their order and pairs. */
  const runCheck = () => cancellable(async () => {
    const isCurrent = readGeneration.start()
    try {
      await withProgress($t('indd_to_epub.progress_convert'), () => files.check(indds.value, pdfs.value, {
        isCurrent,
        onStep: (kind, { name }, current, total) => { progress.value = $t(`indd_to_epub.files_progress_${kind}`, { name, current, total }) },
      }))
      if (files.whole.value?.refusal === 'scan') { throw new InddPdfError('scan') }
    }
    catch (error) { if (isCurrent()) { throw error } }
  })

  async function runRange(at: number, range: PageRange) {
    const name = files.plan.value?.[at]?.indd.name ?? ''
    await withProgress($t('indd_to_epub.files_progress_compare', { name, current: 1, total: 1 }), () => files.setRange(at, range))
  }

  const runRead = () => cancellable(async (signal) => {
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
            pdf: guardedPdf(pdf, { signal }),
            signal,
            onProgress: one => isCurrent() && showStage(one),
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
        const titleLines = await titleLinesOf(read)
        if (!isCurrent()) { return }
        // Where the printed list of contents or the numbers of the chapters told the titles, AI has little to add.
        headings.reset(titles, (read.contents.size > 0 && titles.some(({ headingLevel }) => headingLevel)) || hasChapterSequence(read.infos), imprintOf(read), read.possible, titleLines, read)
        await pictures.reset(read)
        if (!isCurrent()) { return }
        book.value = read
      })
    }
    catch (error) {
      if (!isCurrent()) { return }
      throw error
    }
    if (!isCurrent() || !book.value) { return }
    void prepare(book.value)
    if (!hasConsent.value) { return }
    // While the titles are looked over. What it fails with is told of when the EPUB is to be made.
    void pictures.runBehind()
    if (!book.value.contents.size) { await headings.runAi() }
  })

  /** Waits for the pictures AI is still looking at; whoever stops waiting leaves it to go on. */
  async function awaitPictures(signal: AbortSignal) {
    const stopped = new Promise<void>((resolve) => { signal.addEventListener('abort', () => resolve(), { once: true }) })
    const unwatch = watch(pictures.count, count => count && work.show($t('indd_to_epub.progress_judge'), count), { flush: 'sync', immediate: true })
    await Promise.race([pictures.runBehind(), stopped])
    unwatch()
    // Else the EPUB is made next, and the page is busy all along.
    if (signal.aborted || pictures.unsettled.value) { progress.value = '' }
  }

  const runBuild = () => cancellable(async (signal) => {
    if (pictures.count.value) { await awaitPictures(signal) }
    if (signal.aborted || pictures.unsettled.value) { return }
    const read = book.value
    if (!read || !readWith.length) { return }
    const isCurrent = buildGeneration.start()
    inddStep = 'build'
    fileInHand.value = null
    const coverFile = cover.value
    const mediaType = coverFile && coverMediaType(coverFile)
    const chosen = { ...choices.value }
    const built = await withProgress($t('docx_to_epub.progress_build'), async () => {
      const { buildIdml } = await import('@likecoin/docx-to-epub/idml')
      const coverData = coverFile && new Uint8Array(await coverFile.arrayBuffer())
      const pdf = await wholePdf(signal)
      // One of them may have been opened anew.
      inddStep = 'build'
      fileInHand.value = null
      // The PDFs may have been closed meanwhile.
      if (!pdf || !isCurrent()) { return null }
      isBuilding = true
      return buildIdml({
        book: read,
        pdf,
        cover: coverData && mediaType ? { data: coverData, mediaType } : undefined,
        meta: cleanMeta(meta.value),
        structure: headings.structure.value,
        judged: pictures.judged.value,
        options: { splitLevels: headings.splitLevels.value, isSplitChosen: headings.isSplitChosen.value, navLevel: questions.navLevel.value, isSignedInNav: questions.isSignedInNav.value, jacket: questions.jacket.value, sceneBreaks: chosen.sceneBreaks && [...chosen.sceneBreaks], pangu: chosen.hasSpacing, hasTextOpeners: chosen.hasTextOpeners },
        signal,
        onProgress: one => isCurrent() && showStage(one),
      })
    }).catch((error) => {
      // One outdated fails as its PDF is closed, which is nobody's concern.
      if (isCurrent()) { throw error }
      return null
    }).finally(() => { isBuilding = false })
    if (!built || !isCurrent()) { return }
    // Only other choices build over a result, and an item they leave as it was needs no second look.
    if (!result.value) { confirmed.value = new Set() }
    const leftOut = isInFiles.value ? leftOutItems({ ...files.leftOutOf(pairPages.retold), hasCover: !!coverFile }) : []
    const { uneven } = pairPages
    const ofPages = [...unpairedItems(uneven, read, built.report), ...pairedItems(uneven, read)]
    result.value = { ...built, report: [...leftOut, ...ofPages, ...built.report] }
    builtChoices.value = chosen
  })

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
    step, indds, pdfs, files, isInFiles, fileInHand, places, cover, meta, book, warnings, choices, hasUnappliedChoices, hasOpeners, result, confirmed, progress, work, hasConsent, isCancellable: computed(() => !!running.value), isCancelling, cancel, headings, pictures, questions,
    runCheck, runRange, runPair, runRead, runBuild, reportFailure, fileName, isDownloadable, isPreviewDownloadable, download, downloadPreview, downloadReport,
  }
}
