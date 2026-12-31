import type { AnalyzeResult, BookMeta, BuildResult, ParaInfo, StructureLabel, TableCapture } from '@likecoin/docx-to-epub'
import { chunkParagraphs } from '@likecoin/docx-to-epub/rules'
import { version } from '@likecoin/docx-to-epub/package.json'
import type { ReviewFile } from '~/utils/docxReview'
import { filesWithContent } from '~/utils/docxReview'
import type { AiFailure, BuildChoices, DocxPart, HeadingCandidate } from '~/utils/docxToEpub'
import {
  articleSections,
  applyEditsToRows,
  applyUserEdits,
  canDownload,
  canDownloadPreview,
  chapterGaps,
  cleanMeta,
  countAiHeadings,
  confirmedTitles,
  coverMediaType,
  createGeneration,
  detectStructure,
  editsForAll,
  headingCandidates,
  isPdfRefused,
  isSameChoices,
  isTableItem,
  itemKey,
  keptEdits,
  labelChapterNumbers,
  lineNamed,
  paragraphsForAi,
  pdfFailure,
  sleep,
  suggestSplitLevel,
  withoutHeading,
} from '~/utils/docxToEpub'
import { getPdfDocument, pdfSource } from '~/utils/pdf'

type Role = StructureLabel['role']

// The API takes 10 requests a minute, which most manuscripts stay within.
const AI_CONCURRENCY = 3

export function useDocxToEpub() {
  const { t: $t } = useI18n()
  const apiFetch = useLikeCoApiFetch()

  const step = ref<1 | 2 | 3 | 4>(1)
  const files = shallowRef<File[]>([])
  // Only for a book in several files: their order, titles and which to leave out.
  const parts = shallowRef<DocxPart[]>([])
  const mergeGaps = shallowRef<{ missing: string[], duplicates: string[] }>({ missing: [], duplicates: [] })
  // The files the book is made of, in order.
  const docx = computed(() => (files.value.length > 1
    ? parts.value.filter(part => part.isIncluded).map(part => files.value[part.index]!)
    : files.value))
  const cover = shallowRef<File | null>(null)
  const meta = ref<BookMeta>({ title: '', author: '', lang: 'zh-TW' })
  // Shallow: a long manuscript has thousands of paragraphs that are only ever replaced whole.
  const analysis = shallowRef<AnalyzeResult | null>(null)
  const labels = shallowRef<StructureLabel[]>([])
  const edits = shallowRef(new Map<number, Role>())
  // The rows settled one by one, which outlast another look by AI; ticking all does not.
  let settled = new Set<number>()
  // The titles ticked by hand that AI names no longer.
  const confirmedByHand = shallowRef<HeadingCandidate[]>([])
  // The line with the tab name over the text, null for none, and the line that the last build left out.
  let tabLine: number | null | undefined
  const droppedLine = ref<number | null>(null)
  const splitChoice = ref<1 | 2 | null>(null)
  // Unset until the author chooses, so the report still raises it.
  const altCaptions = ref<boolean>()
  const choices = ref<BuildChoices>({ hasSpacing: true })
  const result = shallowRef<BuildResult | null>(null)
  // What the last EPUB was made with; it stays on show until the author applies other choices.
  const builtChoices = shallowRef<BuildChoices>(choices.value)
  // Counted, as keeping the tables themselves would hold the pictures of a PDF no longer used.
  const tableChanges = ref(0)
  const builtTableChanges = ref(0)
  const confirmed = shallowRef(new Set<string>())
  // PDFs of the manuscript, read in the browser only, and the tables cut out of them.
  const tablePdfs = shallowRef<File[]>([])
  const tableCapture = shallowRef<TableCapture | null>(null)
  const tablePdfError = ref('')
  // Every PDF last chosen, with those that could not be read.
  let chosenPdfs: File[] = []
  // Where the conversion broke, and the files it had, which a failed merge plan takes off the page.
  const breakdown = shallowRef<{ stage: 'plan' | 'analyze' | 'build', error: string, files: File[] } | null>(null)
  const breakDown = (stage: 'plan' | 'analyze' | 'build', error: unknown) => {
    breakdown.value = { stage, error: String(error), files: files.value }
  }
  const progress = ref('')
  const aiFailure = ref<AiFailure | null>(null)
  // Where a failed run stopped, as the batches before it are kept for the next try.
  const aiResume = ref<{ current: number, total: number } | null>(null)
  let completedBatches: StructureLabel[][] = []
  let aiBatches: ParaInfo[][] = []

  let docxBytes: ArrayBuffer | Uint8Array | null = null
  // A new docx or a hand edit outdates a running analysis or AI call; any build input outdates a running build.
  const structureGeneration = createGeneration()
  const buildGeneration = createGeneration()
  // Going on in any other way outdates the wish to resume the AI after signing in.
  const resumeGeneration = createGeneration()
  watch([step, docx], () => resumeGeneration.bump(), { flush: 'sync' })
  onScopeDispose(() => resumeGeneration.bump())

  watch(docx, () => {
    tablePdfs.value = []
    chosenPdfs = []
    tableCapture.value = null
    tablePdfError.value = ''
    splitChoice.value = null
    altCaptions.value = undefined
    choices.value = { hasSpacing: true }
    builtChoices.value = choices.value
    tabLine = undefined
    droppedLine.value = null
    structureGeneration.bump()
    docxBytes = null
    analysis.value = null
    labels.value = []
    edits.value = new Map()
    settled = new Set()
    confirmedByHand.value = []
    aiFailure.value = null
    aiResume.value = null
    completedBatches = []
    aiBatches = []
  })
  const planGeneration = createGeneration()
  async function setFiles(next: File[]) {
    planGeneration.bump()
    breakdown.value = null
    files.value = next
    parts.value = []
    mergeGaps.value = { missing: [], duplicates: [] }
    if (next.length < 2) { return }
    const isCurrent = planGeneration.start()
    try {
      const plan = await withProgress($t('docx_to_epub.progress_plan'), async () => {
        const { planMerge } = await import('@likecoin/docx-to-epub')
        return planMerge(await readFiles(next))
      })
      if (!isCurrent()) { return }
      parts.value = plan.parts.map(part => ({ ...part, isIncluded: !part.isOutline }))
      mergeGaps.value = { missing: plan.missing, duplicates: plan.duplicates }
    }
    catch (error) {
      if (!isCurrent()) { return }
      breakDown('plan', error)
      files.value = []
      throw error
    }
  }

  // Anything build() reads makes the last EPUB stale; entering step ③ rebuilds it.
  const dropResult = () => {
    buildGeneration.bump()
    result.value = null
  }
  watch([docx, cover, labels, edits], dropResult, { flush: 'sync' })
  // Other headings leave other blank lines and lines after pictures, so the author is asked again.
  watch([labels, edits], () => {
    choices.value = { ...choices.value, sceneBreaks: undefined, captions: undefined, notCaptions: undefined, typedNotes: undefined }
  }, { flush: 'sync' })
  watch(meta, dropResult, { deep: true, flush: 'sync' })

  async function withProgress<T>(message: string, task: () => Promise<T>) {
    // Set before the first await so the buttons never look idle between stages, then about a frame's wait
    // so a 6,900-paragraph manuscript paints this text; requestAnimationFrame would stall in a background tab.
    progress.value = message
    try {
      await sleep(16)
      return await task()
    }
    finally {
      progress.value = ''
    }
  }

  // Leaving the page or starting over stops the batches, so no quota is spent on a result nobody sees.
  let aiController: AbortController | null = null
  // The bump also stops an analysis still running at unmount from starting AI afterwards.
  onScopeDispose(() => {
    structureGeneration.bump()
    aiController?.abort()
  })

  // `isFull` sends every paragraph even when the chapter numbers already account for the headings.
  async function runAi({ isResuming = false, isFull = false } = {}) {
    if (!isResuming) {
      completedBatches = []
      aiBatches = chunkParagraphs(paragraphsForAi(analysis.value?.paragraphs ?? [], { isFull }))
    }
    const batches = aiBatches
    if (!batches.length) { return }
    aiController?.abort()
    const controller = new AbortController()
    aiController = controller
    aiFailure.value = null
    const isCurrent = structureGeneration.start()
    const completed = completedBatches
    const doneCount = () => completed.filter(Boolean).length
    aiResume.value = null
    const outcome = await withProgress(
      $t('docx_to_epub.progress_ai', { current: doneCount() + 1, total: batches.length }),
      () => detectStructure(
        batches,
        (body, signal) => apiFetch<{ labels: StructureLabel[] }>('/likernft/book/docx/structure', {
          method: 'POST',
          body,
          signal,
        }),
        {
          signal: controller.signal,
          outline: analysis.value?.outline,
          completed,
          concurrency: AI_CONCURRENCY,
          onRetry: (current, total) => {
            progress.value = $t('docx_to_epub.progress_retry', { current, total })
          },
          onBatch: (current, total) => {
            progress.value = $t('docx_to_epub.progress_ai', { current, total })
          },
          onRateLimit: (seconds) => {
            progress.value = $t('docx_to_epub.progress_rate_limited', { s: seconds })
          },
        },
      ),
    )
    if (!outcome || !isCurrent()) { return }
    aiFailure.value = outcome.failure
    // What was settled before stands when AI fails.
    if (outcome.failure) {
      aiResume.value = { current: doneCount() + 1, total: batches.length }
      return
    }
    const before = rows.value
    labels.value = outcome.labels
    confirmedByHand.value = confirmedTitles(before, settled, candidates.value)
    edits.value = keptEdits(edits.value, settled, listed.value)
  }

  const isWordTrusted = computed(() => !!analysis.value?.headingsConsistent)
  const reviewed = computed(() => (
    labelChapterNumbers(analysis.value?.paragraphs ?? [], labels.value, isWordTrusted.value)
  ))
  const candidates = computed(() => (analysis.value
    ? headingCandidates(analysis.value.paragraphs, reviewed.value.labels, isWordTrusted.value)
        .map(row => ({
          ...row,
          ...(row.source === 'ai' && reviewed.value.numbered.has(row.index) && { source: 'number' as const }),
          // One of a trusted Word file stays as Word has it, in the book too.
          isHeading: row.isHeading && ((isWordTrusted.value && row.source === 'word') || !reviewed.value.doubtful.has(row.index)),
        }))
    : []))
  // Edits map over the candidates, so a tick does not re-walk every paragraph.
  const listed = computed(() => [...candidates.value, ...confirmedByHand.value].sort((a, b) => a.index - b.index))
  const rows = computed(() => applyEditsToRows(listed.value, edits.value))
  const gaps = computed(() => chapterGaps(analysis.value?.paragraphs ?? [], rows.value))
  const articleCount = computed(() => articleSections(analysis.value?.paragraphs ?? [], rows.value))
  const suggestedWithout = (line: number | null) => suggestSplitLevel(rows.value.filter(({ index }) => index !== line))
  const suggestedSplitLevel = computed(() => suggestedWithout(droppedLine.value))
  // Follows the ticked headings until the author picks a level.
  const splitLevel = computed({
    get: () => splitChoice.value ?? suggestedSplitLevel.value,
    set: (level: 1 | 2) => { splitChoice.value = level },
  })
  watch([splitLevel, altCaptions], dropResult, { flush: 'sync' })
  // Which blank lines stand out is told chapter by chapter, so the author is asked again.
  watch(splitLevel, () => { choices.value = { ...choices.value, sceneBreaks: undefined } }, { flush: 'sync' })
  const aiHeadings = computed(() => countAiHeadings(candidates.value))

  function setRole(index: number, role: Role) {
    structureGeneration.bump()
    settled.add(index)
    edits.value = new Map(edits.value).set(index, role)
  }

  function setAll(isChecked: boolean) {
    const next = editsForAll(rows.value, edits.value, isChecked)
    for (const index of next.changed) { settled.delete(index) }
    structureGeneration.bump()
    edits.value = next.edits
  }

  /** Goes on with the AI once signed in, unless the author has meanwhile left or gone on without it. */
  async function resumeAiAfter(signIn: () => Promise<boolean>) {
    const isWanted = resumeGeneration.start()
    if (await signIn() && isWanted() && !progress.value) { await runAi({ isResuming: true }) }
  }

  async function runAnalyze() {
    const chosen = docx.value
    if (!chosen.length) { return }
    const included = parts.value.filter(part => part.isIncluded)
    const isCurrent = structureGeneration.start()
    // One file kept of several has its tab name dropped or kept by the build, as merging would give it a title.
    // The build drops only the first, so a file with more is merged after all.
    const only = chosen.length === 1 ? included[0] : undefined
    const isMergedForTabNames = !!only && !only.keepTabNames && only.tabNames.length > 1
    breakdown.value = null
    const outcome = await withProgress($t('docx_to_epub.progress_analyze'), async () => {
      const { analyze, mergeDocx } = await import('@likecoin/docx-to-epub')
      const bytes = chosen.length > 1 || isMergedForTabNames
        ? await mergeDocx((await readFiles(chosen)).map((file, i) => ({ ...file, keepTabNames: included[i]?.keepTabNames })))
        : await chosen[0]!.arrayBuffer()
      return { bytes, analysis: await analyze(bytes) }
    }).catch((error: unknown) => {
      if (isCurrent()) { breakDown('analyze', error) }
      throw error
    })
    if (!isCurrent()) { return }
    docxBytes = outcome.bytes
    analysis.value = outcome.analysis
    if (only?.tabNames.length && !isMergedForTabNames) {
      choices.value = { ...choices.value, dropTabName: !only.keepTabNames }
      if (!only.keepTabNames) {
        analysis.value = withoutHeading(outcome.analysis, only.tabNames[0]!)
        tabLine = null
      }
    }
    if (!analysis.value.headingsConsistent) {
      await runAi()
    }
  }

  /** Opens the PDFs, leaving out each that fails and saying why. */
  async function openPdfs(pdfs: File[]) {
    const opened = await Promise.all(pdfs.map(async (file) => {
      try { return { file, document: await getPdfDocument(await file.arrayBuffer()) } }
      catch (error) { return isPdfRefused(error) ? { file, failure: pdfFailure(error) } : { file, error } }
    }))
    // pdf.js or its files failed to load, which tells nothing of the PDF.
    const unloaded = opened.find(one => 'error' in one)
    if (unloaded) {
      tablePdfs.value = []
      await Promise.all(opened.map(({ document }) => document?.destroy()))
      throw unloaded.error
    }
    tablePdfError.value = opened
      .flatMap(({ file, failure }) => failure ? [$t(`docx_to_epub.tables_pdf_${failure}`, { file: file.name })] : [])
      .join('\n')
    tablePdfs.value = opened.flatMap(({ file, document }) => document ? [file] : [])
    return opened.flatMap(({ document }) => document ?? [])
  }

  async function setTablePdfs(pdfs: File[]) {
    if (!docxBytes) { return }
    const bytes = docxBytes
    const isCurrent = structureGeneration.start()
    tablePdfs.value = pdfs
    chosenPdfs = pdfs
    tablePdfError.value = ''
    tableCapture.value = null
    tableChanges.value += 1
    // A table the PDF gives is better as a picture, so the author is asked again about the others.
    choices.value = { ...choices.value, tablesAsRows: undefined }
    // Built again even where this fails, or the report would go on showing the pictures of the PDF before.
    let failure: unknown
    if (pdfs.length) {
      const captured = await withProgress($t('docx_to_epub.progress_tables'), async () => {
        const documents = await openPdfs(pdfs)
        if (!documents.length) { return null }
        try {
          const { captureTables } = await import('@likecoin/docx-to-epub')
          return await captureTables(bytes, pdfSource(documents))
        }
        finally { await Promise.all(documents.map(document => document.destroy())) }
      }).catch((error: unknown) => {
        failure = error
        return null
      })
      if (!isCurrent()) { return }
      if (captured && !captured.hasText) { tablePdfError.value = $t('docx_to_epub.tables_pdf_scan') }
      tableCapture.value = captured
    }
    await runBuild()
    if (failure) { throw failure }
  }

  async function runBuild() {
    if (!docxBytes) { return }
    const bytes = docxBytes
    const coverFile = cover.value
    const mediaType = coverFile && coverMediaType(coverFile)
    const chosen = { ...choices.value }
    // Without the tab name chapters may be split at another level, where the blank lines are asked of again.
    const dropped = chosen.dropTabName ? tabLine ?? null : null
    const level = splitChoice.value ?? suggestedWithout(dropped)
    if (level !== splitLevel.value) { chosen.sceneBreaks = undefined }
    const tables = tableCapture.value ?? undefined
    const chosenTableChanges = tableChanges.value
    resumeGeneration.bump()
    const isCurrent = buildGeneration.start()
    breakdown.value = null
    const built = await withProgress($t('docx_to_epub.progress_build'), async () => {
      const { build } = await import('@likecoin/docx-to-epub')
      return build({
        docx: bytes,
        cover: coverFile && mediaType
          ? { data: new Uint8Array(await coverFile.arrayBuffer()), mediaType }
          : undefined,
        meta: cleanMeta(meta.value),
        tables,
        // Suggestions reach the book only through the author's own ticks.
        structure: applyUserEdits(
          isWordTrusted.value
            ? []
            : applyUserEdits(reviewed.value.labels, new Map([...reviewed.value.doubtful].map(index => [index, 'body']))),
          edits.value,
        ),
        options: {
          splitLevel: level,
          altCaptions: altCaptions.value,
          sceneBreaks: chosen.sceneBreaks && [...chosen.sceneBreaks],
          stripTitleMarks: chosen.stripTitleMarks,
          captions: chosen.captions && [...chosen.captions],
          notCaptions: chosen.notCaptions && [...chosen.notCaptions],
          dropContentsPages: chosen.dropContentsPages,
          dropTabName: chosen.dropTabName,
          pageBreaks: chosen.pageBreaks,
          typedNotes: chosen.typedNotes && [...chosen.typedNotes],
          tablesAsRows: chosen.tablesAsRows && [...chosen.tablesAsRows],
          pangu: chosen.hasSpacing,
        },
      })
    }).catch((error: unknown) => {
      if (isCurrent()) { breakDown('build', error) }
      throw error
    })
    if (!isCurrent()) { return }
    // Only now, as another level takes the last EPUB off the page.
    droppedLine.value = dropped
    // Only other choices rebuild over a result, and an item they leave as it was needs no second look.
    if (!result.value) { confirmed.value = new Set() }
    // Those of tables were of the pictures of another PDF.
    else if (chosenTableChanges !== builtTableChanges.value) {
      const stale = new Set(result.value.report.filter(isTableItem).map(itemKey))
      confirmed.value = new Set([...confirmed.value].filter(key => !stale.has(key)))
    }
    if (tabLine === undefined) { tabLine = (built.tabName ? lineNamed(analysis.value?.paragraphs ?? [], built.tabName)?.index : null) ?? null }
    result.value = built
    builtChoices.value = chosen
    builtTableChanges.value = chosenTableChanges
  }

  const baseName = computed(() => meta.value.title.trim() || 'book')
  const fileName = computed(() => `${baseName.value}.epub`)
  const previewFileName = computed(() => `${baseName.value}-preview.epub`)
  const areTablesUnapplied = computed(() => !!result.value && tableChanges.value !== builtTableChanges.value)
  const hasUnappliedChoices = computed(() => areTablesUnapplied.value || (!!result.value && !isSameChoices(choices.value, builtChoices.value)))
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
    if (isPreviewDownloadable.value) { await saveEpub(previewFileName.value) }
  }

  // What the team needs to make the same book again; kept while nothing has changed, so a broken upload can go on.
  let review: { sources: (Blob | Uint8Array)[], details: string, files: ReviewFile[] } | null = null
  function reviewFiles(): ReviewFile[] {
    const built = result.value
    const manuscripts = files.value.length ? files.value : breakdown.value?.files ?? []
    const details = JSON.stringify({
      version,
      meta: cleanMeta(meta.value),
      ...(breakdown.value && { breakdown: { stage: breakdown.value.stage, error: breakdown.value.error } }),
      files: manuscripts.map(({ name }) => name),
      parts: parts.value,
      headings: rows.value.filter(row => row.checked || row.source !== 'word'),
      splitLevel: splitLevel.value,
      altCaptions: altCaptions.value,
      choices: builtChoices.value,
      ...(hasUnappliedChoices.value && { unappliedChoices: choices.value }),
      ...(areTablesUnapplied.value && { areTablesUnapplied: true }),
      aiFailure: aiFailure.value,
      tables: built?.tables,
      report: built?.report,
      confirmed: [...confirmed.value],
    }, null, 2)
    const sources = [...manuscripts, ...(cover.value ? [cover.value] : []), ...chosenPdfs, ...(built ? [built.epub] : [])]
    const isSame = review?.details === details
      && review.sources.length === sources.length
      && sources.every((source, i) => review!.sources[i] === source)
    if (!isSame) {
      review = {
        sources,
        details,
        files: filesWithContent([
          ...manuscripts.map(file => ({ kind: 'docx' as const, name: file.name, data: file })),
          ...(cover.value ? [{ kind: 'cover' as const, name: cover.value.name, data: cover.value }] : []),
          ...chosenPdfs.map(file => ({ kind: 'pdf' as const, name: file.name, data: file })),
          ...(built ? [{ kind: 'epub' as const, name: fileName.value, data: new Blob([built.epub as Uint8Array<ArrayBuffer>]) }] : []),
          { kind: 'details' as const, name: $t('docx_to_epub.review_details_name'), data: new Blob([details]) },
        ]),
      }
    }
    return review!.files
  }

  return {
    step,
    files,
    setFiles,
    parts,
    mergeGaps,
    docx,
    cover,
    meta,
    analysis,
    splitLevel,
    altCaptions,
    choices,
    hasUnappliedChoices,
    suggestedSplitLevel,
    articleCount,
    rows,
    aiHeadings,
    gaps,
    isWordTrusted,
    setRole,
    setAll,
    result,
    confirmed,
    progress,
    aiFailure,
    aiResume,
    runAnalyze,
    runAi,
    resumeAiAfter,
    runBuild,
    tablePdfs,
    tableCapture,
    tablePdfError,
    setTablePdfs,
    fileName,
    isDownloadable,
    isPreviewDownloadable,
    download,
    downloadPreview,
    breakdown,
    reviewFiles,
  }
}

function readFiles(files: File[]) {
  return Promise.all(files.map(async file => ({ name: file.name, data: await file.arrayBuffer() })))
}
