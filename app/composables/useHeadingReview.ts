import type { ParaInfo, StructureLabel } from '@likecoin/docx-to-epub'
import { chunkParagraphs } from '@likecoin/docx-to-epub/rules'
import type { AiFailure } from '~/utils/docxToEpub'
import {
  applyEditsToRows,
  applyUserEdits,
  chapterGaps,
  countAiHeadings,
  createGeneration,
  detectStructure,
  headingCandidates,
  labelChapterNumbers,
  outlineFromLabels,
  paragraphsForAi,
  roleOfLevel,
  suggestSplitLevel,
} from '~/utils/docxToEpub'
import { possibleTitles } from '~/utils/inddToEpub'

type Role = StructureLabel['role']

// The API takes 10 requests a minute, which most manuscripts stay within.
const AI_CONCURRENCY = 3

/** The titles of a book: suggested by the file, looked over by AI, and settled by whoever makes the book. */
export function useHeadingReview(progress: Ref<string>) {
  const { t: $t } = useI18n()
  const apiFetch = useLikeCoApiFetch()

  const paragraphs = shallowRef<ParaInfo[]>([])
  // Whether the file's own titles stand, with AI only suggesting others.
  const isTrusted = ref(false)
  const labels = shallowRef<StructureLabel[]>([])
  const edits = shallowRef(new Map<number, Role>())
  const splitChoice = ref<1 | 2 | null>(null)
  const aiFailure = ref<AiFailure | null>(null)
  // Where a failed run stopped, as the batches before it are kept for the next try.
  const aiResume = ref<{ current: number, total: number } | null>(null)
  let completed: StructureLabel[][] = []
  let batches: ParaInfo[][] = []
  let controller: AbortController | null = null
  // Another book or a hand edit outdates a running AI call.
  const generation = createGeneration()

  function reset(next: ParaInfo[] = [], isNextTrusted = false) {
    generation.bump()
    controller?.abort()
    paragraphs.value = next
    isTrusted.value = isNextTrusted
    labels.value = []
    edits.value = new Map()
    splitChoice.value = null
    aiFailure.value = null
    aiResume.value = null
    completed = []
    batches = []
  }
  onScopeDispose(reset)

  // `isFull` sends every paragraph even when the chapter numbers already account for the titles.
  async function runAi({ isResuming = false, isFull = false } = {}) {
    if (!isResuming) {
      completed = []
      batches = chunkParagraphs(paragraphsForAi(paragraphs.value, { isFull }))
    }
    const total = batches.length
    if (!total) { return }
    controller?.abort()
    controller = new AbortController()
    const own = completed
    const next = () => own.filter(Boolean).length + 1
    const isCurrent = generation.start()
    aiFailure.value = null
    aiResume.value = null
    progress.value = $t('docx_to_epub.progress_ai', { current: next(), total })
    try {
      const outcome = await detectStructure(
        batches,
        (body, signal) => apiFetch<{ labels: StructureLabel[] }>('/likernft/book/docx/structure', { method: 'POST', body, signal }),
        {
          signal: controller.signal,
          outline: outlineFromLabels(paragraphs.value, []) as { index: number, level: 1 | 2 | 3, text: string }[],
          completed: own,
          concurrency: AI_CONCURRENCY,
          onRetry: (current) => { progress.value = $t('docx_to_epub.progress_retry', { current, total }) },
          onBatch: (current) => { progress.value = $t('docx_to_epub.progress_ai', { current, total }) },
          onRateLimit: (s) => { progress.value = $t('docx_to_epub.progress_rate_limited', { s }) },
        },
      )
      if (!outcome || !isCurrent()) { return }
      labels.value = outcome.labels
      // Cleared on failure too: an edit on an AI-only row would otherwise outlive it as a stray title.
      edits.value = new Map()
      aiFailure.value = outcome.failure
      if (outcome.failure) { aiResume.value = { current: next(), total } }
    }
    finally { progress.value = '' }
  }

  const reviewed = computed(() => labelChapterNumbers(paragraphs.value, labels.value, isTrusted.value))
  const candidates = computed(() => headingCandidates(paragraphs.value, reviewed.value.labels, isTrusted.value).map(row => ({
    ...row,
    ...(row.source === 'ai' && reviewed.value.numbered.has(row.index) && { source: 'number' as const }),
    isHeading: row.isHeading && !reviewed.value.doubtful.has(row.index),
  })))
  // Edits map over the candidates, so a tick does not re-walk every paragraph.
  const rows = computed(() => applyEditsToRows(
    [...candidates.value, ...possibleTitles(paragraphs.value, candidates.value)].sort((a, b) => a.index - b.index),
    edits.value,
  ))
  const gaps = computed(() => chapterGaps(paragraphs.value, rows.value))
  const aiHeadings = computed(() => countAiHeadings(candidates.value))
  const suggestedSplitLevel = computed(() => suggestSplitLevel(rows.value))
  // Follows the ticked titles until the author picks a level.
  const splitLevel = computed({
    get: () => splitChoice.value ?? suggestedSplitLevel.value,
    set: (level: 1 | 2) => { splitChoice.value = level },
  })
  // Suggestions reach the book only through the author's own ticks.
  const structure = computed(() => applyUserEdits(
    // A doubtful title is shown unticked, so the book must not keep it either, even where the file's own titles stand.
    applyUserEdits(isTrusted.value ? [] : reviewed.value.labels, new Map([...reviewed.value.doubtful].map(index => [index, 'body']))),
    edits.value,
  ))

  function setRole(index: number, role: Role) {
    generation.bump()
    edits.value = new Map(edits.value).set(index, role)
  }

  function setAll(isChecked: boolean) {
    generation.bump()
    const next = new Map(edits.value)
    for (const row of rows.value) {
      // Ticking all leaves out what is only suggested, which the author picks one by one.
      if (!isChecked || row.isHeading) { next.set(row.index, isChecked ? roleOfLevel(row.level) : 'body') }
    }
    edits.value = next
  }

  return {
    reset, runAi, setRole, setAll,
    isTrusted, rows, gaps, aiHeadings, aiFailure, aiResume, suggestedSplitLevel, splitLevel, structure,
  }
}
