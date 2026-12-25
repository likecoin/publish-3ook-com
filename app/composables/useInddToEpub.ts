import type { BookMeta } from '@likecoin/docx-to-epub'
import type { IdmlBook, IdmlBuildResult } from '@likecoin/docx-to-epub/idml'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { InddErrorReason, InddWarningGroup } from '~/utils/indd-convert'
import { groupInddWarnings } from '~/utils/indd-convert'
import { runInddConversion } from '~/utils/indd-worker-run'
import type { BuildChoices } from '~/utils/docxToEpub'
import { canDownload, canDownloadPreview, coverMediaType, createGeneration, isSameChoices, pdfFailure, sleep } from '~/utils/docxToEpub'
import { labelsForHalves, titleParagraphs } from '~/utils/inddToEpub'
import { getPdfDocument, pdfSource } from '~/utils/pdf'

/** Why a file could not be read, for the page to say beside it. */
export class InddFileError extends Error {
  constructor(readonly file: 'indd' | 'pdf', readonly reason: InddErrorReason | ReturnType<typeof pdfFailure> | 'scan', message = '') {
    super(message)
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
  const headings = useHeadingReview(progress)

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
  }, { flush: 'sync' })
  // Anything the build reads makes the last EPUB stale; entering step ③ builds it again.
  const dropResult = () => {
    buildGeneration.bump()
    result.value = null
  }
  watch([book, cover, headings.structure, headings.splitLevel], dropResult, { flush: 'sync' })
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
    if (!response.ok) { throw new InddFileError('indd', response.reason ?? 'other', response.error) }
    return response
  }

  async function openPdf(file: File) {
    try {
      const data = await file.arrayBuffer()
      const { pdfTrims } = await import('@likecoin/docx-to-epub/idml')
      // First, as pdf.js takes the data away.
      const trims = await pdfTrims(new Uint8Array(data))
      return { document: await getPdfDocument(data, { hasPrintColours: true }), trims }
    }
    catch (error) { throw new InddFileError('pdf', pdfFailure(error)) }
  }

  async function runRead() {
    const [inddFile, pdfFile] = [indd.value, pdf.value]
    if (!inddFile || !pdfFile) { return }
    const isCurrent = readGeneration.start()
    let opened: PDFDocumentProxy | null = null
    try {
      await withProgress($t('indd_to_epub.progress_convert'), async () => {
        const converted = await convertIndd(inddFile)
        if (!isCurrent()) { return }
        const { document, trims } = await openPdf(pdfFile)
        opened = document
        const { readIdml, joinedTitle } = await import('@likecoin/docx-to-epub/idml')
        if (!isCurrent()) { return }
        const total = opened.numPages
        const read = await readIdml({
          idml: new Uint8Array(await converted.idml.arrayBuffer()),
          pdf: pdfSource([opened], trims),
          onPage: (current) => {
            if (isCurrent()) { progress.value = $t('indd_to_epub.progress_read', { current, total }) }
          },
        })
        if (!isCurrent()) { return }
        if (read.print.every(({ letters }) => !letters)) { throw new InddFileError('pdf', 'scan') }
        closePdf()
        pdfDocument = opened
        opened = null
        warnings.value = groupInddWarnings(converted.warnings)
        // The printed list of contents names the titles, so AI has little to add there.
        headings.reset(titleParagraphs(read, joinedTitle), read.contents.size > 0)
        book.value = read
      })
    }
    finally { (opened as PDFDocumentProxy | null)?.destroy() }
    if (isCurrent() && book.value && !headings.isTrusted.value) { await headings.runAi() }
  }

  async function runBuild() {
    const read = book.value
    const source = pdfDocument
    if (!read || !source) { return }
    const isCurrent = buildGeneration.start()
    const coverFile = cover.value
    const mediaType = coverFile && coverMediaType(coverFile)
    const chosen = { ...choices.value }
    const built = await withProgress($t('docx_to_epub.progress_build'), async () => {
      const { buildIdml } = await import('@likecoin/docx-to-epub/idml')
      return buildIdml({
        book: read,
        pdf: pdfSource([source]),
        cover: coverFile && mediaType ? { data: new Uint8Array(await coverFile.arrayBuffer()), mediaType } : undefined,
        meta: cleanMeta(meta.value),
        structure: labelsForHalves(headings.structure.value, read.joined),
        options: { splitLevel: headings.splitLevel.value, sceneBreaks: chosen.sceneBreaks && [...chosen.sceneBreaks], pangu: chosen.hasSpacing },
        onPicture: (current) => {
          if (isCurrent()) { progress.value = $t('indd_to_epub.progress_pictures', { current, total: read.pictures.size }) }
        },
      })
    })
    if (!isCurrent()) { return }
    // Only other choices build over a result, and an item they leave as it was needs no second look.
    if (!result.value) { confirmed.value = new Set() }
    result.value = built
    builtChoices.value = chosen
  }

  const hasUnappliedChoices = computed(() => !!result.value && !isSameChoices(choices.value, builtChoices.value))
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
    step, indd, pdf, cover, meta, book, warnings, choices, hasUnappliedChoices, result, confirmed, progress, headings,
    runRead, runBuild, fileName, isDownloadable, isPreviewDownloadable, download, downloadPreview, downloadReport,
  }
}

function cleanMeta(meta: BookMeta): BookMeta {
  return Object.fromEntries(Object.entries(meta).flatMap(([key, value]) => {
    const cleaned = typeof value === 'string' ? value.trim() : value
    return cleaned === '' || cleaned === undefined ? [] : [[key, cleaned]]
  })) as unknown as BookMeta
}
