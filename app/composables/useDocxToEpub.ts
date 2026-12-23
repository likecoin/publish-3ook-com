import type { AnalyzeResult, BookMeta, BuildResult, StructureLabel } from '@likecoin/docx-to-epub'
import { chunkParagraphs } from '@likecoin/docx-to-epub/rules'
import type { AiFailure } from '~/utils/docxToEpub'
import {
  applyUserEdits,
  canDownload,
  canDownloadPreview,
  coverMediaType,
  detectStructure,
} from '~/utils/docxToEpub'

type Role = StructureLabel['role']

// About a frame, so a 6,900-paragraph manuscript paints its progress text before the main thread is busy again;
// requestAnimationFrame would stall the whole run in a background tab.
function yieldToBrowser() {
  return new Promise<void>(resolve => setTimeout(resolve, 16))
}

export function useDocxToEpub() {
  const { t: $t } = useI18n()
  const apiFetch = useLikeCoApiFetch()

  const step = ref<1 | 2 | 3 | 4>(1)
  const docx = shallowRef<File | null>(null)
  const cover = shallowRef<File | null>(null)
  const meta = ref<BookMeta>({ title: '', author: '', lang: 'zh-TW' })
  // Shallow: a long manuscript has thousands of paragraphs that are only ever replaced whole.
  const analysis = shallowRef<AnalyzeResult | null>(null)
  const labels = shallowRef<StructureLabel[]>([])
  const edits = shallowRef(new Map<number, Role>())
  const splitLevel = ref<1 | 2>(1)
  const result = shallowRef<BuildResult | null>(null)
  const confirmed = shallowRef(new Set<string>())
  const progress = ref('')
  const aiFailure = ref<AiFailure | null>(null)

  let docxBytes: ArrayBuffer | null = null

  watch(docx, () => {
    docxBytes = null
    analysis.value = null
    labels.value = []
    edits.value = new Map()
    aiFailure.value = null
  })
  // Anything build() reads makes the last EPUB stale; entering step ③ rebuilds it.
  const dropResult = () => { result.value = null }
  watch([docx, cover, splitLevel, labels, edits], dropResult)
  watch(meta, dropResult, { deep: true })

  async function withProgress<T>(message: string, task: () => Promise<T>) {
    progress.value = message
    try {
      await yieldToBrowser()
      return await task()
    }
    finally {
      progress.value = ''
    }
  }

  async function runAi() {
    const paragraphs = analysis.value?.paragraphs
    if (!paragraphs?.length) { return }
    aiFailure.value = null
    const batches = chunkParagraphs(paragraphs)
    // Set before the first await, so the step's buttons never look idle between analysis and AI.
    progress.value = $t('docx_to_epub.progress_ai', { current: 1, total: batches.length })
    try {
      const outcome = await detectStructure(
        batches,
        body => apiFetch<{ labels: StructureLabel[] }>('/likernft/book/docx/structure', {
          method: 'POST',
          body,
        }),
        {
          onBatch: async (current, total) => {
            progress.value = $t('docx_to_epub.progress_ai', { current, total })
            await yieldToBrowser()
          },
        },
      )
      labels.value = outcome.labels
      edits.value = outcome.edits
      aiFailure.value = outcome.failure
    }
    finally {
      progress.value = ''
    }
  }

  async function runAnalyze() {
    if (!docx.value) { return }
    const file = docx.value
    await withProgress($t('docx_to_epub.progress_analyze'), async () => {
      docxBytes = await file.arrayBuffer()
      const { analyze } = await import('@likecoin/docx-to-epub')
      analysis.value = await analyze(docxBytes)
    })
    if (analysis.value && !analysis.value.headingsConsistent) {
      await runAi()
    }
  }

  async function runBuild() {
    if (!docxBytes) { return }
    const bytes = docxBytes
    const coverFile = cover.value
    const mediaType = coverFile && coverMediaType(coverFile)
    await withProgress($t('docx_to_epub.progress_build'), async () => {
      const { build } = await import('@likecoin/docx-to-epub')
      result.value = await build({
        docx: bytes,
        cover: coverFile && mediaType
          ? { data: new Uint8Array(await coverFile.arrayBuffer()), mediaType }
          : undefined,
        meta: cleanMeta(meta.value),
        structure: applyUserEdits(labels.value, edits.value),
        options: { splitLevel: splitLevel.value },
      })
    })
    confirmed.value = new Set()
  }

  const baseName = computed(() => meta.value.title.trim() || 'book')
  const fileName = computed(() => `${baseName.value}.epub`)
  const previewFileName = computed(() => `${baseName.value}-preview.epub`)
  const isDownloadable = computed(() => !!result.value && canDownload(result.value.report, confirmed.value))
  const isPreviewDownloadable = computed(() => !!result.value && canDownloadPreview(result.value.report))

  async function saveEpub(name: string) {
    if (!result.value) { return }
    const { saveAs } = await import('file-saver')
    saveAs(new Blob([result.value.epub as Uint8Array<ArrayBuffer>], { type: 'application/epub+zip' }), name)
  }

  async function download() {
    if (isDownloadable.value) { await saveEpub(fileName.value) }
  }

  async function downloadPreview() {
    if (isPreviewDownloadable.value) { await saveEpub(previewFileName.value) }
  }

  return {
    step,
    docx,
    cover,
    meta,
    analysis,
    labels,
    edits,
    splitLevel,
    result,
    confirmed,
    progress,
    aiFailure,
    runAnalyze,
    runAi,
    runBuild,
    fileName,
    isDownloadable,
    isPreviewDownloadable,
    download,
    downloadPreview,
  }
}

function cleanMeta(meta: BookMeta): BookMeta {
  const entries = Object.entries(meta)
    .map(([key, value]) => [key, typeof value === 'string' ? value.trim() : value])
    .filter(([, value]) => value !== '' && value !== undefined)
  return Object.fromEntries(entries) as BookMeta
}
