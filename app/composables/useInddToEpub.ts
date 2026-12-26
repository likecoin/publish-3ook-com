import type { BookMeta } from '@likecoin/docx-to-epub'
import type { IdmlBook, IdmlBuildResult } from '@likecoin/docx-to-epub/idml'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { InddWarningGroup } from '~/utils/indd-convert'
import { groupInddWarnings } from '~/utils/indd-convert'
import type { InddStep } from '~/utils/inddFailure'
import { InddConversionError, runInddConversion } from '~/utils/indd-worker-run'
import type { BuildChoices } from '~/utils/docxToEpub'
import { canDownload, canDownloadPreview, cleanMeta, coverMediaType, createGeneration, isPdfRefused, isSameChoices, pdfFailure, sleep } from '~/utils/docxToEpub'
import { getPdfDocument, isPdfIncomplete, pdfSource } from '~/utils/pdf'

/** Why the PDF could not be read, for the page to say beside it. */
export class InddPdfError extends Error {
  constructor(readonly reason: ReturnType<typeof pdfFailure> | 'scan') {
    super()
  }
}

export function useInddToEpub() {
  const { t: $t } = useI18n()

  const step = ref<1 | 2 | 3 | 4>(1)
  const indd = shallowRef<File | null>(null)
  const pdf = shallowRef<File | null>(null)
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
  const { report, noteUntested } = useInddFailure('indd-to-epub')
  const headings = useHeadingReview(progress)
  const pictures = usePictureJudging(progress, wholePdf)

  let pdfDocument: PDFDocumentProxy | null = null
  const controller = new AbortController()
  const readGeneration = createGeneration()
  const buildGeneration = createGeneration()

  function closePdf() {
    pdfDocument?.destroy()
    pdfDocument = null
  }
  onScopeDispose(() => {
    readGeneration.bump()
    buildGeneration.bump()
    controller.abort()
    closePdf()
  })

  watch([indd, pdf], () => {
    readGeneration.bump()
    closePdf()
    book.value = null
    warnings.value = []
    headings.reset()
    pictures.reset()
  }, { flush: 'sync' })
  // Anything the build reads makes the last EPUB stale; entering step ③ builds it again.
  const dropResult = () => {
    buildGeneration.bump()
    result.value = null
  }
  watch([book, cover, headings.structure, headings.splitLevels, pictures.judged], dropResult, { flush: 'sync' })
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

  async function convertIndd(file: File) {
    const createWorker = () => new Worker(new URL('../workers/indd-convert.worker.ts', import.meta.url), { type: 'module' })
    const response = await runInddConversion(createWorker, file, controller.signal)
    if (!response.ok) { throw new InddConversionError(response) }
    return response
  }

  async function openPdf(file: File) {
    try {
      const data = await file.arrayBuffer()
      const { pdfTrims } = await import('@likecoin/docx-to-epub/idml')
      // First, as pdf.js takes the data away.
      const trims = await pdfTrims(new Uint8Array(data))
      return { document: await getPdfDocument(data, { hasPrintColours: true, isLayered: true, isWatched: true }), trims }
    }
    catch (error) { throw isPdfRefused(error) ? new InddPdfError(pdfFailure(error)) : error }
  }

  /** The PDF, opened anew where a file for it was missing, as pdf.js does not ask for one twice. */
  async function wholePdf() {
    const [source, file] = [pdfDocument, pdf.value]
    if (!source || !file || !isPdfIncomplete(source)) { return source }
    const { document } = await openPdf(file)
    // Closed or replaced meanwhile.
    if (pdfDocument !== source) {
      document.destroy()
      return null
    }
    closePdf()
    pdfDocument = document
    return document
  }

  async function runRead() {
    const [inddFile, pdfFile] = [indd.value, pdf.value]
    if (!inddFile || !pdfFile) { return }
    const isCurrent = readGeneration.start()
    inddStep = 'convert'
    try {
      await withProgress($t('indd_to_epub.progress_convert'), async () => {
        const converted = await convertIndd(inddFile)
        noteUntested(inddFile)
        if (!isCurrent()) { return }
        inddStep = 'pdf'
        const { document, trims } = await openPdf(pdfFile)
        if (!isCurrent()) {
          document.destroy()
          return
        }
        // Held from here on, so that whatever outdates this run closes it, which ends the reading.
        closePdf()
        pdfDocument = document
        inddStep = 'read'
        const { hasChapterSequence, imprintOf, readIdml, titleInfos } = await import('@likecoin/docx-to-epub/idml')
        if (!isCurrent()) { return }
        const total = document.numPages
        const read = await readIdml({
          idml: new Uint8Array(await converted.idml.arrayBuffer()),
          pdf: pdfSource([document], trims),
          onPage: (current) => {
            if (isCurrent()) { progress.value = $t('indd_to_epub.progress_read', { current, total }) }
          },
        })
        if (!isCurrent()) { return }
        if (read.print.every(({ letters }) => !letters)) { throw new InddPdfError('scan') }
        warnings.value = groupInddWarnings(converted.warnings)
        const titles = titleInfos(read)
        // Where the printed list of contents or the numbers of the chapters told the titles, AI has little to add.
        headings.reset(titles, (read.contents.size > 0 && titles.some(({ headingLevel }) => headingLevel)) || hasChapterSequence(read.infos), imprintOf(read))
        await pictures.reset(read)
        if (!isCurrent()) { return }
        book.value = read
      })
    }
    catch (error) {
      if (!isCurrent()) { return }
      closePdf()
      throw error
    }
    // Where the list of contents told no title, the text goes to AI only when asked for, as the page promises.
    if (isCurrent() && book.value && !book.value.contents.size) { await headings.runAi() }
  }

  async function runBuild() {
    const read = book.value
    if (!read || !pdfDocument) { return }
    const isCurrent = buildGeneration.start()
    inddStep = 'build'
    const coverFile = cover.value
    const mediaType = coverFile && coverMediaType(coverFile)
    const chosen = { ...choices.value }
    const built = await withProgress($t('docx_to_epub.progress_build'), async () => {
      const { buildIdml } = await import('@likecoin/docx-to-epub/idml')
      const coverData = coverFile && new Uint8Array(await coverFile.arrayBuffer())
      const source = await wholePdf()
      // The PDF may have been closed meanwhile.
      if (!source || !isCurrent()) { return null }
      return buildIdml({
        book: read,
        pdf: pdfSource([source]),
        cover: coverData && mediaType ? { data: coverData, mediaType } : undefined,
        meta: cleanMeta(meta.value),
        structure: headings.structure.value,
        judged: pictures.judged.value,
        options: { splitLevels: headings.splitLevels.value, sceneBreaks: chosen.sceneBreaks && [...chosen.sceneBreaks], pangu: chosen.hasSpacing, hasTextOpeners: chosen.hasTextOpeners },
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
    result.value = built
    builtChoices.value = chosen
  }

  function reportFailure(error: unknown) {
    return report(error, { step: inddStep, indd: indd.value, pdf: pdf.value })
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
    const blob = new Blob([JSON.stringify({ counts, report }, null, 2)], { type: 'application/json' })
    const { saveAs } = await import('file-saver')
    saveAs(blob, `${baseName.value}-report.json`)
  }

  return {
    step, indd, pdf, cover, meta, book, warnings, choices, hasUnappliedChoices, hasOpeners, result, confirmed, progress, headings, pictures,
    runRead, runBuild, reportFailure, fileName, isDownloadable, isPreviewDownloadable, download, downloadPreview, downloadReport,
  }
}
