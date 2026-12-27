import type { ParaInfo, StructureLabel } from '@likecoin/docx-to-epub'
import type { IdmlLabel, Level, PossibleTitles } from '@likecoin/docx-to-epub/idml'
import { chunkParagraphs } from '@likecoin/docx-to-epub/rules'
import type { AiFailure, HeadingCandidate } from '~/utils/docxToEpub'
import {
  applyEditsToRows,
  applyUserEdits,
  chapterGaps,
  countAiHeadings,
  createGeneration,
  detectStructure,
  outlineFromLabels,
  paragraphsForAi,
  roleOfLevel,
  withFourthLevel,
} from '~/utils/docxToEpub'
import type { SplitLevel, TitleCandidate } from '~/utils/inddToEpub'
import { SPLIT_LEVELS_OFFERED, confirmedTitles, keptEdits, possibleRows, reviewTitles, suggestSplitLevels } from '~/utils/inddToEpub'

type Role = IdmlLabel['role']

// The API takes 10 requests a minute, which most manuscripts stay within.
const AI_CONCURRENCY = 3

/** The titles of a book: suggested by the file, looked over by AI, and settled by whoever makes the book. */
export function useHeadingReview(progress: Ref<string>) {
  const { t: $t } = useI18n()
  const apiFetch = useLikeCoApiFetch()

  const paragraphs = shallowRef<ParaInfo[]>([])
  // Whether the file's own titles stand, with AI only suggesting others.
  const isTrusted = ref(false)
  // The paragraphs of the imprint, where the book is known to have one.
  const imprint = shallowRef<ReadonlySet<number>>(new Set())
  // The lines that may be titles, by how they are set.
  const possible = shallowRef<PossibleTitles[]>([])
  const labels = shallowRef<IdmlLabel[]>([])
  const edits = shallowRef(new Map<number, Role>())
  // The rows settled one by one, which outlast another look by AI; ticking all does not.
  let settled = new Set<number>()
  // Of these, the titles that AI no longer names, which stay in the list and the book.
  const confirmed = shallowRef<HeadingCandidate<Level>[]>([])
  const splitChoice = ref<SplitLevel[] | null>(null)
  const aiFailure = ref<AiFailure | null>(null)
  // Where a failed run stopped, as the batches before it are kept for the next try.
  const aiResume = ref<{ current: number, total: number } | null>(null)
  let completed: StructureLabel[][] = []
  let batches: ParaInfo[][] = []
  let controller: AbortController | null = null
  // Another book or a hand edit outdates a running AI call.
  const generation = createGeneration()

  function reset(next: ParaInfo[] = [], isNextTrusted = false, nextImprint: ReadonlySet<number> = new Set(), nextPossible: PossibleTitles[] = []) {
    generation.bump()
    controller?.abort()
    paragraphs.value = next
    isTrusted.value = isNextTrusted
    imprint.value = nextImprint
    possible.value = nextPossible
    labels.value = []
    edits.value = new Map()
    settled = new Set()
    confirmed.value = []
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
          outline: outlineFromLabels(paragraphs.value, []),
          completed: own,
          concurrency: AI_CONCURRENCY,
          onRetry: (current) => { progress.value = $t('docx_to_epub.progress_retry', { current, total }) },
          onBatch: (current) => { progress.value = $t('docx_to_epub.progress_ai', { current, total }) },
          onRateLimit: (s) => { progress.value = $t('docx_to_epub.progress_rate_limited', { s }) },
        },
      )
      if (!outcome || !isCurrent()) { return }
      aiFailure.value = outcome.failure
      // What was settled before stands when AI fails.
      if (outcome.failure) {
        aiResume.value = { current: next(), total }
        return
      }
      const before = rows.value
      labels.value = withFourthLevel(outcome.labels, paragraphs.value)
      confirmed.value = confirmedTitles(before, settled, found.value)
      edits.value = keptEdits(edits.value, settled, listed.value)
    }
    finally { progress.value = '' }
  }

  const reviewed = computed(() => reviewTitles(paragraphs.value, labels.value, isTrusted.value, imprint.value))
  const candidates = computed(() => reviewed.value.candidates)
  const found = computed(() => [...candidates.value, ...possibleRows(possible.value, paragraphs.value, candidates.value)])
  const listed = computed((): TitleCandidate[] => [...found.value, ...confirmed.value].sort((a, b) => a.index - b.index))
  // Edits map over what is listed, so a tick does not re-walk every paragraph.
  const rows = computed(() => applyEditsToRows<Level, TitleCandidate>(listed.value, edits.value))
  const gaps = computed(() => chapterGaps(paragraphs.value, rows.value))
  const aiHeadings = computed(() => countAiHeadings(candidates.value))
  /** The levels that ticked titles have, from the highest. */
  const levels = computed(() => [...new Set(rows.value.filter(({ checked }) => checked).map(({ level }) => level))].sort())
  const suggestedSplit = computed(() => suggestSplitLevels(rows.value, paragraphs.value))
  /** What there is to choose from, which a level unticked does not leave. */
  const splitOffered = computed(() => levels.value.filter((level, i) => !i || SPLIT_LEVELS_OFFERED.includes(level) || suggestedSplit.value.includes(level)))
  // Follows the ticked titles until the author picks the levels. The highest of them always starts a page.
  const splitLevels = computed({
    get: () => [...new Set([levels.value[0] ?? 1, ...(splitChoice.value ?? suggestedSplit.value)])].sort(),
    set: (levels: SplitLevel[]) => { splitChoice.value = levels },
  })
  // Suggestions reach the book only through the author's own ticks.
  const structure = computed(() => applyUserEdits(reviewed.value.labels, edits.value))

  function setRoles(indexes: number[], role: Role) {
    generation.bump()
    const next = new Map(edits.value)
    for (const index of indexes) {
      settled.add(index)
      next.set(index, role)
    }
    edits.value = next
  }
  const setRole = (index: number, role: Role) => setRoles([index], role)

  function setAll(isChecked: boolean) {
    generation.bump()
    const next = new Map(edits.value)
    for (const row of rows.value) {
      // Ticking all leaves out what is only suggested, which the author picks one by one.
      if (isChecked && !row.isHeading) { continue }
      settled.delete(row.index)
      next.set(row.index, isChecked ? roleOfLevel(row.level) : 'body')
    }
    edits.value = next
  }

  return {
    reset, runAi, setRole, setRoles, setAll,
    isTrusted, imprint, listed, rows, gaps, aiHeadings, aiFailure, aiResume, levels, splitLevels, splitOffered, structure,
  }
}
