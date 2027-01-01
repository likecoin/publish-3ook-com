import type { ParaInfo, StructureLabel } from '@likecoin/docx-to-epub'
import type { IdmlBook, IdmlLabel, Level, PossibleTitles } from '@likecoin/docx-to-epub/idml'
import { chunkParagraphs } from '@likecoin/docx-to-epub/rules'
import type { AiFailure, HeadingCandidate } from '~/utils/docxToEpub'
import {
  applyEditsToRows,
  applyUserEdits,
  chapterGaps,
  confirmedTitles,
  countAiHeadings,
  createGeneration,
  detectStructure,
  editsForAll,
  keptEdits,
  outlineFromLabels,
  paragraphsForAi,
  roleOfLevel,
  withFourthLevel,
} from '~/utils/docxToEpub'
import type { SplitLevel, TitleCandidate } from '~/utils/inddToEpub'
import { SPLIT_LEVELS_OFFERED, addedRows, isNeverListed, isWithinChapter, levelToStart, linesWith, possibleRows, reviewTitles, searchLines, suggestSplitLevels } from '~/utils/inddToEpub'

type Role = IdmlLabel['role']

/** What joins the lines of a title that print has on several and parts them again, and what settles titles by how they are set. */
export interface TitleLines {
  /** The line after a title that may be more of it. */
  after: (first: number) => number | null
  isJoined: (first: number) => boolean
  /** Gives the paragraphs anew. */
  join: (first: number, second: number) => ParaInfo[]
  /** Gives them too, with the lines now apart, and which of these were not joined by hand and so never on their own. */
  part: (first: number) => { paragraphs: ParaInfo[], apart: number[], others: number[] }
  /** What AI says with one answer for all that are set alike, and none where the book is sure. */
  agreed: (labels: IdmlLabel[]) => IdmlLabel[]
  /** The labels with the numbers over sections, and the titles told only by how they are set, under the titles they are of, but for those `settled` by hand. */
  nested: (labels: IdmlLabel[], settled: ReadonlySet<number>) => IdmlLabel[]
}
/** Those of a book, which keeps what is joined. */
export async function titleLinesOf(book: IdmlBook): Promise<TitleLines> {
  const { joinTitles, labelsByGroup, lineAfterTitle, numbersUnder, partTitle, titleInfos } = await import('@likecoin/docx-to-epub/idml')
  const byHand = new Set<number>()
  return {
    after: first => lineAfterTitle(book, first),
    isJoined: first => book.joined.has(first),
    join: (first, second) => {
      joinTitles(book, first, second)
      byHand.add(second)
      return titleInfos(book)
    },
    part: (first) => {
      const apart = partTitle(book, first, byHand)
      return { paragraphs: titleInfos(book), apart, others: apart.filter(index => !byHand.delete(index)) }
    },
    agreed: labels => labelsByGroup(book, labels),
    nested: (labels, settled) => numbersUnder(book, labels, settled),
  }
}

// The API takes 10 requests a minute, which most manuscripts stay within.
const AI_CONCURRENCY = 3

/** What a book tells of how its titles were found. */
type TitleKinds = Pick<IdmlBook, 'sections' | 'signedTitles' | 'repeated'>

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
  const settled = shallowRef<ReadonlySet<number>>(new Set())
  // Of these, the titles that AI no longer names, which stay in the list and the book.
  const confirmed = shallowRef<HeadingCandidate<Level>[]>([])
  // The lines picked from the text by hand, with the levels they started with.
  const added = shallowRef(new Map<number, Level>())
  const lines = shallowRef<TitleLines | null>(null)
  // What the first of the lines joined by hand was before, for when they are parted.
  let beforeJoin = new Map<number, { role?: Role, isSettled: boolean, given?: Role }>()
  // The numbers alone over the sections of chapters, the titles of signed pieces, and those that only how they are set tells.
  const kinds = shallowRef<TitleKinds | null>(null)
  const inferred = computed(() => new Set(kinds.value?.repeated.flatMap(({ own }) => own)))
  /** The group of each line that is told a title, if at all, by how it and others are set. */
  const alike = computed(() => new Map([...possible.value, ...(kinds.value?.repeated ?? [])].flatMap(({ own }) => own.map(index => [index, own[0]!] as const))))
  const splitChoice = ref<SplitLevel[] | null>(null)
  const aiFailure = ref<AiFailure | null>(null)
  /** Whether AI has looked at the titles of this book. */
  const isAsked = ref(false)
  // Where a failed run stopped, as the batches before it are kept for the next try.
  const aiResume = ref<{ current: number, total: number } | null>(null)
  let completed: StructureLabel[][] = []
  let batches: ParaInfo[][] = []
  let controller: AbortController | null = null
  // Another book or a hand edit outdates a running AI call.
  const generation = createGeneration()

  function reset(next: ParaInfo[] = [], isNextTrusted = false, nextImprint: ReadonlySet<number> = new Set(), nextPossible: PossibleTitles[] = [], nextLines: TitleLines | null = null, nextKinds: TitleKinds | null = null) {
    generation.bump()
    controller?.abort()
    paragraphs.value = next
    isTrusted.value = isNextTrusted
    imprint.value = nextImprint
    possible.value = nextPossible
    labels.value = []
    edits.value = new Map()
    settled.value = new Set()
    confirmed.value = []
    added.value = new Map()
    lines.value = nextLines
    beforeJoin = new Map()
    kinds.value = nextKinds
    splitChoice.value = null
    aiFailure.value = null
    isAsked.value = false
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
      isAsked.value = true
      aiFailure.value = outcome.failure
      // What was settled before stands when AI fails.
      if (outcome.failure) {
        aiResume.value = { current: next(), total }
        return
      }
      const before = rows.value
      labels.value = withFourthLevel(outcome.labels, paragraphs.value)
      confirmed.value = confirmedTitles(before, settled.value, known.value)
      edits.value = keptEdits(edits.value, settled.value, listed.value)
    }
    finally { progress.value = '' }
  }

  /** Whether there is something that AI has not been asked about, as it is not without leave. */
  const isAiDue = computed(() => !isAsked.value && !!paragraphsForAi(paragraphs.value).length)

  // One joined to the name of its section is a title as others are.
  const isSection = (index: number) => !!kinds.value?.sections.has(index) && !lines.value?.isJoined(index)
  const usable = computed(() => lines.value?.agreed(labels.value) ?? labels.value)
  const reviewed = computed(() => reviewTitles(paragraphs.value, usable.value, isTrusted.value, imprint.value))
  const candidates = computed(() => reviewed.value.candidates)
  const found = computed(() => [...candidates.value, ...possibleRows(possible.value, paragraphs.value, candidates.value)])
  const picked = computed(() => addedRows(added.value, paragraphs.value, found.value))
  const known = computed(() => [...found.value, ...picked.value])
  const listed = computed((): TitleCandidate[] => {
    // A title joined to another since has the text of both, and the other none.
    const texts = new Map(paragraphs.value.map(({ index, text }) => [index, text]))
    return [...known.value, ...confirmed.value.flatMap(row => (texts.has(row.index) ? [{ ...row, text: texts.get(row.index)! }] : []))].sort((a, b) => a.index - b.index)
  })
  const told = computed(() => applyUserEdits(reviewed.value.labels, new Map([...picked.value.map(({ index, level }) => [index, roleOfLevel(level)] as const), ...edits.value])))
  // Suggestions reach the book only through the author's own ticks.
  const structure = computed(() => lines.value?.nested(told.value, settled.value) ?? told.value)
  // The list shows each title as the book will have it.
  const rows = computed(() => applyEditsToRows<Level, TitleCandidate>(listed.value.map(row => ({
    ...row,
    ...(isSection(row.index) && { isSection: true as const, ...(kinds.value?.signedTitles.has(row.index) && { isSigned: true as const }) }),
    ...(inferred.value.has(row.index) && { isInferred: true as const }),
    ...(alike.value.has(row.index) && { alike: alike.value.get(row.index)! }),
  })), new Map(structure.value.map(({ index, role }) => [index, role]))))
  /** Those that may be in the contents and start a page. */
  const main = computed(() => rows.value.filter(row => !isWithinChapter(row)))
  const gaps = computed(() => chapterGaps(paragraphs.value, main.value))
  const aiHeadings = computed(() => countAiHeadings(candidates.value))
  /** The levels that ticked titles have, from the highest. */
  const levelsOf = (own: typeof rows.value) => [...new Set(own.filter(({ checked }) => checked).map(({ level }) => level))].sort()
  const levels = computed(() => levelsOf(main.value))
  /** Those that contents may go down to, and those that they do by themselves. */
  const navLevels = computed(() => levelsOf(rows.value.filter(row => !isNeverListed(row))))
  const toldLevels = computed(() => levelsOf(main.value.filter(({ isInferred }) => !isInferred)))
  const suggestedSplit = computed(() => suggestSplitLevels(main.value.filter(({ isInferred }) => !isInferred), paragraphs.value))
  /** What there is to choose from, which a level unticked does not leave. */
  const splitOffered = computed(() => levels.value.filter((level, i) => !i || SPLIT_LEVELS_OFFERED.includes(level) || suggestedSplit.value.includes(level)))
  // Follows the ticked titles until the author picks the levels. The highest of them always starts a page.
  const splitLevels = computed({
    get: () => [...new Set([levels.value[0] ?? 1, ...(splitChoice.value ?? suggestedSplit.value)])].sort(),
    set: (levels: SplitLevel[]) => { splitChoice.value = levels },
  })
  /** Whether the author picked those levels, which then hold for every title of them. */
  const isSplitChosen = computed(() => splitChoice.value !== null)

  function setRoles(indexes: number[], role: Role) {
    generation.bump()
    const next = new Map(edits.value)
    for (const index of indexes) { next.set(index, role) }
    settled.value = new Set([...settled.value, ...indexes])
    edits.value = next
  }
  const setRole = (index: number, role: Role) => setRoles([index], role)
  /** What is chosen in the list. A title that goes by the one it is under does so again once it is ticked again. */
  function choose(indexes: number[], role: Role) {
    const asked = new Set(indexes)
    const back = new Set(rows.value
      .filter(row => asked.has(row.index) && !row.checked && row.isHeading && (row.isInferred || (row.isSection && !row.isSigned)) && role === roleOfLevel(row.level))
      .map(({ index }) => index))
    setRoles(indexes.filter(index => !back.has(index)), role)
    if (!back.size) { return }
    settled.value = new Set([...settled.value].filter(index => !back.has(index)))
    edits.value = new Map([...edits.value].filter(([index]) => !back.has(index)))
  }

  /** The titles that the next line of the list may be joined to, each with that line. */
  const joinable = computed(() => {
    const indexes = new Set(listed.value.map(({ index }) => index))
    return new Map(listed.value.flatMap(({ index }) => {
      const next = lines.value?.after(index) ?? null
      return next !== null && indexes.has(next) ? [[index, next] as const] : []
    }))
  })
  const joined = computed(() => new Set(listed.value.filter(({ index }) => lines.value?.isJoined(index)).map(({ index }) => index)))
  function joinNext(first: number) {
    const second = joinable.value.get(first)
    if (second === undefined || !lines.value) { return }
    generation.bump()
    const [one, other] = [first, second].map(at => rows.value.find(({ index }) => index === at))
    const earlier = beforeJoin.get(first)
    // What was decided since the last join is what to go back to.
    const before = earlier && earlier.given === edits.value.get(first) ? earlier : { role: edits.value.get(first), isSettled: settled.value.has(first) }
    // The whole is a title where either line is, whatever its words together read as.
    const ticked = [one, other].find(row => row?.checked)
    if (ticked) { setRole(first, roleOfLevel(ticked.level)) }
    beforeJoin.set(first, { ...before, given: edits.value.get(first) })
    paragraphs.value = lines.value.join(first, second)
  }
  function part(first: number) {
    if (!lines.value) { return }
    generation.bump()
    const row = rows.value.find(({ index }) => index === first)
    const { paragraphs: next, apart, others } = lines.value.part(first)
    if (row) {
      if (row.checked) {
        // Each has to be in the list for it to be unticked.
        added.value = new Map([...added.value, ...others.map(index => [index, row.level] as const)])
        // The number of a chapter goes under it, which its own rule sees to.
        const isNumber = (index: number) => isSection(index) && !kinds.value?.signedTitles.has(index)
        setRoles(others.filter(index => !isNumber(index)), roleOfLevel(row.level))
      }
      else { setRoles(others, 'body') }
    }
    // A line that others were joined to may itself have been joined to the one before.
    const roles = new Map(edits.value)
    const kept = new Set(settled.value)
    for (const index of [first, ...apart]) {
      const before = beforeJoin.get(index)
      beforeJoin.delete(index)
      // What was decided since goes before what was there, and one that AI names no longer is in the book by its edit alone.
      if (!before || before.given !== roles.get(index) || (!before.role && confirmed.value.some(row => row.index === index))) { continue }
      if (before.role) { roles.set(index, before.role) }
      else { roles.delete(index) }
      if (!before.isSettled) { kept.delete(index) }
    }
    settled.value = kept
    edits.value = roles
    paragraphs.value = next
  }

  const searched = computed(() => searchLines(paragraphs.value))
  const search = (words: string) => linesWith(words, searched.value, listed.value)
  function addTitle(index: number) {
    const level = levelToStart(index, rows.value, paragraphs.value)
    added.value = new Map(added.value).set(index, level)
    setRole(index, roleOfLevel(level))
  }

  function setAll(isChecked: boolean) {
    generation.bump()
    const next = editsForAll(rows.value, edits.value, isChecked)
    const changed = new Set(next.changed)
    settled.value = new Set([...settled.value].filter(index => !changed.has(index)))
    edits.value = next.edits
  }

  return {
    reset, runAi, stopAi: () => { controller?.abort() }, isAiDue, setRole: (index: number, role: Role) => choose([index], role), setRoles: choose, setAll, search, addTitle, joinable, joined, joinNext, part,
    isTrusted, imprint, listed, rows, main, gaps, aiHeadings, aiFailure, aiResume, levels, navLevels, toldLevels, splitLevels, isSplitChosen, splitOffered, structure,
  }
}
