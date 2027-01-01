import type { AnalyzeResult, BookMeta, MergePart, PageBreakMode, ParaInfo, ReportItem, StructureLabel } from '@likecoin/docx-to-epub'
import { chapterNumber, findUnnumberedHeadings, isEndMark, reviewChapterNumbers } from '@likecoin/docx-to-epub/rules'
import type { HeadingLevel } from '@likecoin/docx-to-epub/rules'
import type { IdmlLabel, Level } from '@likecoin/docx-to-epub/idml'
import { getApiErrorCode, isSignInNeeded } from './apiError.ts'
import { isRateLimitError } from './genreSuggestQueue.ts'

/** The fourth level is only for books made from InDesign. */
type Role = IdmlLabel['role']

const HEADING_LEVELS = { h1: 1, h2: 2, h3: 3, h4: 4, body: 0 } as const

// JSON keeps the parts apart whatever characters a detail or chapter title holds.
export function itemKey(item: ReportItem): string {
  return JSON.stringify([item.code, item.paragraph ?? null, item.chapter ?? null, item.detail ?? null])
}

/** Whether an item is on the tables or on what a PDF of them tells. */
export const isTableItem = ({ code }: ReportItem) => /^(?:tables?|pdf)-/.test(code)

// What stands between the author and the download: every red item, and every yellow one not yet confirmed.
export function blockingItems(report: ReportItem[], confirmed: Set<string>): ReportItem[] {
  return report.filter(item => (
    item.level === 'red' || (item.level === 'yellow' && !confirmed.has(itemKey(item)))
  ))
}

export function canDownload(report: ReportItem[], confirmed: Set<string>): boolean {
  return blockingItems(report, confirmed).length === 0
}

// The preview copy may go out with yellow items open, since confirming them can need the preview.
export function canDownloadPreview(report: ReportItem[]): boolean {
  return report.every(item => item.level !== 'red')
}

export function groupReport(report: ReportItem[]) {
  const groups: Record<ReportItem['level'], ReportItem[]> = { red: [], yellow: [], green: [] }
  for (const item of report) {
    groups[item.level].push(item)
  }
  return groups
}

/** Files with a later one taking the place of an earlier one of the same name, as a PDF saved again does. */
export function latestByName<T extends { name: string }>(files: T[]): T[] {
  return [...new Map(files.map(file => [file.name, file])).values()]
}

/** The levels the author has to act on, less those with nothing in them. */
export function flaggedLevels(report: ReportItem[]): ('red' | 'yellow')[] {
  return (['red', 'yellow'] as const).filter(level => report.some(item => item.level === level))
}

// Items of one code, in order of first appearance, so a run of the same issue can be confirmed together.
export function groupByCode(items: ReportItem[]): { code: string, items: ReportItem[] }[] {
  const byCode = new Map<string, ReportItem[]>()
  for (const item of items) {
    const grouped = byCode.get(item.code)
    if (grouped) { grouped.push(item) }
    else { byCode.set(item.code, [item]) }
  }
  return [...byCode].map(([code, grouped]) => ({ code, items: grouped }))
}

export function confirmItems(confirmed: Set<string>, items: ReportItem[]): Set<string> {
  return new Set([...confirmed, ...items.map(itemKey)])
}

const byIndex = <T extends IdmlLabel>(labels: Map<number, T>) =>
  [...labels.values()].sort((a, b) => a.index - b.index)

export function mergeBatchLabels<T extends IdmlLabel>(batches: T[][]): T[] {
  return byIndex(new Map(batches.flat().map(label => [label.index, label])))
}

export function applyUserEdits<R extends Role>(labels: { index: number, role: R }[], edits: Map<number, R>): { index: number, role: R }[] {
  const merged = new Map(labels.map(label => [label.index, label]))
  for (const [index, role] of edits) {
    merged.set(index, { index, role })
  }
  return byIndex(merged)
}

// Mirrors build(): a label overrides the Word level, and table paragraphs never head a page.
export function outlineFromLabels(paragraphs: ParaInfo[], labels: IdmlLabel[]) {
  const roles = new Map(labels.map(label => [label.index, label.role]))
  return paragraphs
    .flatMap(({ index, text, headingLevel, inTable }) => {
      const role = roles.get(index)
      const level = role ? HEADING_LEVELS[role] : headingLevel
      return level && !inTable && text.trim() ? [{ index, level, text }] : []
    })
    .sort((a, b) => a.index - b.index)
}

// The API takes 80 code points of text, so a cut must not split a surrogate pair;
// 160 UTF-16 units always hold 80 code points, so slicing them first bounds the work on a long paragraph.
const PROMPT_TEXT_LENGTH = 80
// zod's max(100) on styleName counts UTF-16 units, not code points.
const STYLE_NAME_LENGTH = 100

// Whole code points only, so a pair is dropped rather than split at the limit.
export function cutToUtf16Length(text: string, max: number): string {
  if (text.length <= max) { return text }
  let cut = ''
  for (const char of text) {
    if (cut.length + char.length > max) { break }
    cut += char
  }
  return cut
}

// The API takes at most 200 headings, enough to show how the book names its chapters.
const MAX_REQUEST_HEADINGS = 200

const cutPromptText = (text: string) =>
  Array.from(text.slice(0, PROMPT_TEXT_LENGTH * 2)).slice(0, PROMPT_TEXT_LENGTH).join('')

// Blank lines are half of many manuscripts and head nothing; one with a page break says the next line opens a page.
export function paragraphsForAi(paragraphs: ParaInfo[], { isFull = true } = {}): ParaInfo[] {
  const all = paragraphs.filter(({ text, inTable, pageBreakBefore }) => !inTable && (text.trim() || pageBreakBefore))
  if (isFull || !isNumberedThroughout(paragraphs)) { return all }
  const size = usualFontSize(all)
  const isLikely = (p: ParaInfo) => p.headingLevel > 0 || p.pageBreakBefore || p.bold || p.centered
    || (p.fontSizePt ?? 0) > (size ?? Infinity) || isShortLine(p.text.trim())
  // The line after each says whether text follows it or another short line does.
  return all.filter((p, i) => isLikely(p) || (i > 0 && isLikely(all[i - 1]!)))
}

const NUMBERED_CHAPTERS_MIN = 10
const SHORT_LINE_MAX = 40

// The numbering has found the chapters by itself, leaving only titles without a number, such as 楔子, to look for.
function isNumberedThroughout(paragraphs: ParaInfo[]): boolean {
  const styled = headingsOf(paragraphs, [])
  const { added, gaps } = reviewChapterNumbers(paragraphs, styled)
  const texts = new Map(paragraphs.map(p => [p.index, p.text]))
  const numbered = styled.filter(({ index }) => chapterNumber(texts.get(index)!))
  return !gaps.length && added.length + numbered.length >= NUMBERED_CHAPTERS_MIN
}

const isShortLine = (text: string) =>
  Array.from(text).length <= SHORT_LINE_MAX && !/^[「『“"]|[。！？!?…⋯，；：,;][」』”’）)\]】]*$/u.test(text)

function usualFontSize(paragraphs: ParaInfo[]): number | null {
  const counts = new Map<number, number>()
  for (const { fontSizePt } of paragraphs) {
    if (fontSizePt) { counts.set(fontSizePt, (counts.get(fontSizePt) ?? 0) + 1) }
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}

// It also refuses a fourth level, so such a title goes as one of the third.
const API_LEVEL_MAX = 3
type Heading = Omit<AnalyzeResult['outline'][number], 'level'> & { level: Level }

export function toStructureRequest(paragraphs: ParaInfo[], outline: Heading[] = []) {
  const headings = outline.filter(({ level }) => level <= API_LEVEL_MAX)
  return {
    ...(headings.length && {
      headings: headings.slice(0, MAX_REQUEST_HEADINGS).map(({ index, level, text }) => ({
        index, level, text: cutPromptText(text),
      })),
    }),
    paragraphs: paragraphs.map(({ styleId: _styleId, text, styleName, headingLevel, ...rest }) => ({
      ...rest,
      headingLevel: Math.min(headingLevel, API_LEVEL_MAX),
      styleName: cutToUtf16Length(styleName, STYLE_NAME_LENGTH),
      text: cutPromptText(text),
    })),
  }
}

/** The API's labels, in which a title it was told is of the third level and leaves there keeps its fourth. */
export function withFourthLevel(labels: StructureLabel[], paragraphs: ParaInfo[]): IdmlLabel[] {
  const fourth = new Set(paragraphs.filter(({ headingLevel }) => headingLevel > API_LEVEL_MAX).map(({ index }) => index))
  return labels.map(label => label.role === 'h3' && fourth.has(label.index) ? { ...label, role: 'h4' } : label)
}

export type AiFailure = 'quota' | 'permission' | 'failed'

export function aiFailureOf(error: unknown): AiFailure {
  if (isSignInNeeded(error)) { return 'permission' }
  return getApiErrorCode(error) === 'DAILY_QUOTA_EXCEEDED' ? 'quota' : 'failed'
}

type StructureRequest = ReturnType<typeof toStructureRequest>

// The endpoint allows 10 calls per wallet per minute; without a readable header, wait out a whole window.
const RATE_LIMIT_WINDOW_MS = 60 * 1000
const RATE_LIMIT_MARGIN_MS = 1000
export const MAX_RATE_LIMIT_RETRIES = 2

export function rateLimitDelayMs(error: unknown): number {
  const headers = (error as { response?: { headers?: Headers } } | undefined)?.response?.headers
  const seconds = Number(headers?.get('Retry-After') ?? headers?.get('RateLimit-Reset') ?? Number.NaN)
  const waitMs = Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : RATE_LIMIT_WINDOW_MS
  return waitMs + RATE_LIMIT_MARGIN_MS
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason)
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    function onAbort() {
      clearTimeout(timer)
      reject(signal?.reason)
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

// A dropped connection or a gateway timeout carries no status, since the browser hides a reply without CORS headers.
const TRANSIENT_RETRY_DELAYS_MS = [2000, 8000]

export function isTransientError(error: unknown): boolean {
  const { status, statusCode } = (error || {}) as { status?: number, statusCode?: number }
  const code = status ?? statusCode
  return code === undefined || code === 408 || code >= 500
}

interface FetchStructureOptions {
  /** The headings styled in Word, sent with every batch. */
  outline?: Heading[]
  /** Replies already received, by batch, filled as batches succeed, so a later run sends only the rest. */
  completed?: StructureLabel[][]
  /** How many batches may be under way at once. */
  concurrency?: number
  onRetry?: (current: number, total: number) => void
  onBatch?: (current: number, total: number) => Promise<void> | void
  onRateLimit?: (seconds: number) => void
  wait?: (ms: number, signal?: AbortSignal) => Promise<void>
  signal?: AbortSignal
}

// Throws on the first batch that keeps failing, so the caller never mixes AI labels with Word styles.
export async function fetchStructureLabels(
  batches: ParaInfo[][],
  post: (body: StructureRequest, signal?: AbortSignal) => Promise<{ labels: StructureLabel[] }>,
  {
    outline, completed = [], concurrency = 1, onBatch, onRateLimit, onRetry, wait = sleep, signal,
  }: FetchStructureOptions = {},
): Promise<StructureLabel[]> {
  const doneCount = () => completed.filter(Boolean).length
  const failures: unknown[] = []
  // Once a batch has failed for good, the others have nothing to wait for. Not AbortSignal.any, which older Safari lacks.
  const stopping = new AbortController()
  const stop = stopping.signal
  if (signal?.aborted) { stopping.abort(signal.reason) }
  signal?.addEventListener('abort', () => stopping.abort(signal.reason), { once: true })
  const fetchBatch = async (index: number) => {
    const body = toStructureRequest(batches[index]!, outline)
    let rateLimitRetries = 0
    let transientRetries = 0
    for (;;) {
      stop.throwIfAborted()
      await onBatch?.(Math.min(doneCount() + 1, batches.length), batches.length)
      try {
        completed[index] = (await post(body, signal)).labels
        return
      }
      catch (error) {
        if (stop.aborted) { throw error }
        if (isRateLimitError(error) && rateLimitRetries < MAX_RATE_LIMIT_RETRIES) {
          rateLimitRetries += 1
          const delay = rateLimitDelayMs(error)
          onRateLimit?.(Math.ceil(delay / 1000))
          await wait(delay, stop)
          continue
        }
        const delay = isTransientError(error) ? TRANSIENT_RETRY_DELAYS_MS[transientRetries] : undefined
        if (delay === undefined) { throw error }
        transientRetries += 1
        onRetry?.(index + 1, batches.length)
        await wait(delay, stop)
      }
    }
  }

  const queue = batches.map((_, index) => index).filter(index => !completed[index])
  // A failure stops new batches, while those already sent still finish, so a later run need not repeat them.
  const work = async () => {
    while (queue.length && !failures.length) {
      try { await fetchBatch(queue.shift()!) }
      catch (error) {
        failures.push(error)
        stopping.abort()
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, work))
  if (failures.length) { throw failures[0] }
  return mergeBatchLabels(completed)
}

// Null when aborted: the caller left or started over, so there is nothing to report.
export async function detectStructure(
  ...args: Parameters<typeof fetchStructureLabels>
): Promise<{ labels: StructureLabel[], failure: AiFailure | null } | null> {
  try {
    return { labels: await fetchStructureLabels(...args), failure: null }
  }
  catch (error) {
    if (args[2]?.signal?.aborted) { return null }
    return { labels: [], failure: aiFailureOf(error) }
  }
}

/** Word has three levels, which is what this stands for unless told otherwise. */
export interface HeadingCandidate<L extends Level = 1 | 2 | 3> {
  index: number
  text: string
  level: L
  source: 'ai' | 'word' | 'number'
  /** Whether the row starts ticked; an unticked one stays listed for the author to decide. */
  isHeading: boolean
  /** What the AI would make of a Word heading that is kept as Word has it. */
  suggestion?: Role
}

export interface HeadingRow<L extends Level = 1 | 2 | 3> extends HeadingCandidate<L> {
  checked: boolean
}

/** Those of a book made from InDesign. */
export const LEVELS = [1, 2, 3, 4] as const
const ROLE_OF_LEVEL = { 1: 'h1', 2: 'h2', 3: 'h3', 4: 'h4' } as const

export function roleOfLevel<T extends Level>(level: T) {
  return ROLE_OF_LEVEL[level]
}

// The headings from the AI labels or Word styles, before the author's edits.
// With `isWordTrusted` the AI only suggests: Word headings stay as they are, and AI additions start unticked.
export function headingCandidates<L extends Level = 1 | 2 | 3>(
  paragraphs: ParaInfo[],
  labels: IdmlLabel[],
  isWordTrusted = false,
): HeadingCandidate<L>[] {
  const aiRoles = new Map(labels.map(label => [label.index, label.role]))
  return paragraphs
    .flatMap(({ index, text, headingLevel, inTable }): HeadingCandidate<L>[] => {
      if (inTable || !text.trim()) { return [] }
      const aiRole = aiRoles.get(index)
      const aiLevel = aiRole ? HEADING_LEVELS[aiRole] : headingLevel
      if (!headingLevel && !aiLevel) { return [] }
      const isAi = aiLevel !== headingLevel
      if (isWordTrusted && headingLevel) {
        return [{
          index, text, level: headingLevel as L, source: 'word', isHeading: true, ...(isAi && { suggestion: aiRole }),
        }]
      }
      return [{
        index,
        text,
        level: (aiLevel || headingLevel) as L,
        source: isAi ? 'ai' : 'word',
        isHeading: !isWordTrusted && !!aiLevel,
      }]
    })
    .sort((a, b) => a.index - b.index)
}

/** How many headings are not as Word has them, and how many of those start out ticked. */
export function countAiHeadings(candidates: HeadingCandidate<Level>[]): { all: number, ticked: number } {
  const found = candidates.filter(row => row.source !== 'word' || row.suggestion)
  return { all: found.length, ticked: found.filter(row => row.source !== 'word' && row.isHeading).length }
}

// Adds what the chapter numbering shows was missed or levelled oddly, as labels like the AI's own.
export function labelChapterNumbers<T extends IdmlLabel>(
  paragraphs: ParaInfo[],
  labels: T[],
  isWordTrusted: boolean,
): { labels: T[], numbered: Set<number>, doubtful: Set<number> } {
  const { added, relevelled, doubtful } = reviewChapterNumbers(paragraphs, headingsOf(paragraphs, isWordTrusted ? [] : labels))
  const toLabels = (headings: HeadingLevel[]) => headings.map(({ index, level }) => ({ index, role: roleOfLevel(level) })) as T[]
  const numbered = [...added, ...relevelled]
  const reviewed = mergeBatchLabels([labels, toLabels(numbered)])
  // Lines such as 第二部完 head nothing, whatever the AI took them for.
  const endMarks = paragraphs.filter(({ text, headingLevel }) => !headingLevel && isEndMark(text)).map(({ index }) => index)
  const isDoubtful = new Set([...doubtful, ...endMarks])
  // Lines such as 番外 or 後記 that no style, number or AI has made a heading.
  const unnumbered = findUnnumberedHeadings(
    paragraphs,
    headingsOf(paragraphs, reviewed).filter(({ index }) => !isDoubtful.has(index)),
  ).filter(({ index }) => !isDoubtful.has(index))
  return {
    labels: mergeBatchLabels([reviewed, toLabels(unnumbered)]),
    numbered: new Set([...numbered, ...unnumbered].map(({ index }) => index)),
    // Listed but unticked, so they stay out of the book until the author says otherwise.
    doubtful: new Set([...isDoubtful, ...unnumbered.map(({ index }) => index)]),
  }
}

/** The rules for chapter numbers name three levels but only compare them, and give back the one they were given. */
const forNumbering = (headings: { index: number, level: Level }[]) => headings as HeadingLevel[]

const headingsOf = (paragraphs: ParaInfo[], labels: IdmlLabel[]) =>
  forNumbering(outlineFromLabels(paragraphs, labels))

// Texts either side of each hole in the numbering that no paragraph in the manuscript fills.
export function chapterGaps(paragraphs: ParaInfo[], rows: HeadingRow<Level>[]): { after: string, before: string }[] {
  const texts = new Map(rows.map(row => [row.index, row.text.trim()]))
  const checked = rows.filter(row => row.checked)
  const indexes = new Set(checked.map(row => row.index))
  return reviewChapterNumbers(paragraphs, forNumbering(checked)).gaps
    .filter(({ after, before }) => indexes.has(after) && indexes.has(before))
    .map(({ after, before }) => ({ after: texts.get(after) ?? '', before: texts.get(before) ?? '' }))
}

// An unticked row stays listed, at its old level, so it can be ticked back.
export function applyEditsToRows<L extends Level, C extends HeadingCandidate<L> = HeadingCandidate<L>>(candidates: (C & HeadingCandidate<L>)[], edits: Map<number, Role>): (C & HeadingRow<L>)[] {
  return candidates.map((candidate) => {
    const edit = edits.get(candidate.index)
    return {
      ...candidate,
      level: edit && edit !== 'body' ? HEADING_LEVELS[edit] as L : candidate.level,
      checked: edit ? edit !== 'body' : candidate.isHeading,
    }
  })
}

/** The titles someone ticked one by one that another look by AI no longer lists. */
export function confirmedTitles<L extends Level>(rows: HeadingRow<L>[], settled: ReadonlySet<number>, listed: { index: number }[]): HeadingCandidate<L>[] {
  const shown = new Set(listed.map(({ index }) => index))
  return rows
    .filter(({ index, checked }) => checked && settled.has(index) && !shown.has(index))
    .map(({ checked: _checked, ...row }) => row)
}

/**
 * The edits that outlast another look by AI: those made one by one. A title goes with its row, or it would
 * stay in the book unseen, while what was turned down stays so for when AI names it again.
 */
export function keptEdits<R extends Role>(edits: Map<number, R>, settled: ReadonlySet<number>, listed: { index: number }[]): Map<number, R> {
  const shown = new Set(listed.map(({ index }) => index))
  return new Map([...edits].filter(([index, role]) => settled.has(index) && (role === 'body' || shown.has(index))))
}

/** The edits with every row ticked or none, and the rows this changes. One that stays as it is is left alone. */
export function editsForAll<R extends Role>(rows: HeadingRow<Level>[], edits: Map<number, R>, isChecked: boolean): { edits: Map<number, R>, changed: number[] } {
  // Ticking all leaves out what is only suggested, which the author picks one by one.
  const changed = rows.filter(row => row.checked !== isChecked && (!isChecked || row.isHeading))
  return {
    edits: new Map([...edits, ...changed.map(row => [row.index, isChecked ? roleOfLevel(row.level) : 'body'] as [number, R])]),
    changed: changed.map(({ index }) => index),
  }
}

// Chapters styled one level down would otherwise all land in one file.
export function suggestSplitLevel(rows: Pick<HeadingRow, 'level' | 'checked'>[]): 1 | 2 {
  const levels = new Set(rows.filter(row => row.checked).map(row => row.level))
  return !levels.has(1) && levels.has(2) ? 2 : 1
}

export interface RejectedFile { name: string, kind: Exclude<ManuscriptKind, 'docx'> }

/** The files refused so far that no .docx of the same name has replaced, as a book short of them lacks chapters. */
export function stillRejected(earlier: RejectedFile[], chosen: { name: string, kind: ManuscriptKind }[]): RejectedFile[] {
  const stem = (name: string) => name.replace(/\.[^.]*$/, '').normalize('NFC').trim().toLowerCase()
  const accepted = new Set(chosen.filter(({ kind }) => kind === 'docx').map(({ name }) => stem(name)))
  const refused = [...earlier, ...chosen].filter((file): file is RejectedFile => file.kind !== 'docx' && !accepted.has(stem(file.name)))
  return [...new Map(refused.map(({ name, kind }) => [name, { name, kind }])).values()]
}

/** The manuscripts to go on with, the last of each name, and the names of which another was there before. A file refused takes the place of none. */
export function acceptedManuscripts(chosen: { file: File, kind: ManuscriptKind }[]): { files: File[], replaced: string[] } {
  const accepted = chosen.filter(({ kind }) => kind === 'docx').map(({ file }) => file)
  const files = latestByName(accepted)
  // The same file given twice is not told of.
  const replaced = accepted.filter(file => files.some(({ name, size, lastModified }) => name === file.name && (size !== file.size || lastModified !== file.lastModified)))
  return { files, replaced: [...new Set(replaced.map(({ name }) => name))] }
}

const ARTICLE_MIN_CHARS = 1500
const ARTICLES_MIN = 3

/** How many H2 under the book's H1 are long enough to be articles of their own, 0 when most are not. */
export function articleSections(paragraphs: ParaInfo[], rows: Pick<HeadingRow, 'index' | 'level' | 'checked'>[]): number {
  const headings = new Map(rows.filter(row => row.checked).map(row => [row.index, row.level]))
  if (![...headings.values()].includes(1)) { return 0 }
  const lengths: number[] = []
  let isInSection = false
  for (const { index, text } of paragraphs) {
    const level = headings.get(index)
    if (level !== undefined && level <= 2) {
      isInSection = level === 2
      if (isInSection) { lengths.push(0) }
    }
    else if (isInSection) { lengths[lengths.length - 1]! += Array.from(text.trim()).length }
  }
  const long = lengths.filter(length => length >= ARTICLE_MIN_CHARS).length
  return long >= ARTICLES_MIN && long * 2 > lengths.length ? lengths.length : 0
}

/** What the author decides once a build shows whether the book has any of it. */
export interface BuildChoices {
  /** The blank lines to keep as scene breaks, unset until the author answers so the report still raises them. */
  sceneBreaks?: number[]
  /** Unset until the author answers, like the scene breaks. */
  stripTitleMarks?: boolean
  /** The lines after pictures to set as captions, unset while none is ticked so the report still raises them. */
  captions?: number[]
  /** The captions taken from picture paragraphs that are body text after all, unset while there is none. */
  notCaptions?: number[]
  /** Whether the manuscript's own list of contents goes, unset until the author answers. */
  dropContentsPages?: boolean
  /** Whether the name of a Google Docs tab above the text goes, unset until the author answers. */
  dropTabName?: boolean
  /** What becomes of page breaks within chapters, unset until the author answers. */
  pageBreaks?: PageBreakMode
  /** The typed notes to make footnotes, by the paragraph that heads them, unset until the author answers. */
  typedNotes?: number[]
  /** The tables to set as lines of text, by their first paragraph, unset while none is ticked. */
  tablesAsRows?: number[]
  /** Whether pages designed around the title of a chapter have it as text, and are not kept as pictures. */
  hasTextOpeners?: boolean
  /** Spaces between Chinese and Latin text. */
  hasSpacing: boolean
}

export function isSameChoices(a: BuildChoices, b: BuildChoices): boolean {
  const sorted = (indexes?: number[]) => indexes ? [...indexes].sort((x, y) => x - y) : null
  const key = ({ sceneBreaks, stripTitleMarks, captions, notCaptions, dropContentsPages, dropTabName, pageBreaks, typedNotes, tablesAsRows, hasTextOpeners, hasSpacing }: BuildChoices) => JSON.stringify([
    sorted(sceneBreaks), stripTitleMarks ?? null, sorted(captions), sorted(notCaptions), dropContentsPages ?? null, dropTabName ?? null, pageBreaks ?? null, sorted(typedNotes), sorted(tablesAsRows), !!hasTextOpeners, hasSpacing,
  ])
  return key(a) === key(b)
}

const PAGE_NUMBER = /[0-9０-９]\s*$/

/** The lines of a list of contents, its title first, with those marked that have no page although most others do. */
export function contentsPageLines(lines: string[]): { text: string, isOdd: boolean }[] {
  const entries = lines.slice(1)
  const isPaged = entries.filter(line => PAGE_NUMBER.test(line)).length > entries.length / 2
  return lines.map((text, i) => ({ text, isOdd: isPaged && i > 0 && !PAGE_NUMBER.test(text) }))
}

const OPENING_CHARS = 15

// How a paragraph starts, since its number means nothing to an author looking at Word.
export function paragraphOpening(paragraphs: ParaInfo[], index: number): string {
  const text = Array.from(paragraphs[index]?.text.replace(/\s+/g, ' ').trim() ?? '')
  return text.length > OPENING_CHARS ? `${text.slice(0, OPENING_CHARS).join('')}⋯⋯` : text.join('')
}

// Old .doc files can be picked too, so the page can say how to convert them.
export const DOCX_ACCEPT = '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.doc,application/msword'
export const COVER_ACCEPT = '.jpg,.jpeg,.png,image/jpeg,image/png'

/** One Word file of a book that came as several. */
export interface DocxPart extends MergePart {
  isIncluded: boolean
  /** Whether the names of Google Docs tabs above its text stay, the first as its title. */
  keepTabNames?: boolean
}

export function moveItem<T>(items: T[], from: number, to: number): T[] {
  const moved = [...items]
  moved.splice(to, 0, ...moved.splice(from, 1))
  return moved
}

export type ManuscriptKind = 'docx' | 'doc' | 'locked' | 'damaged' | 'other'

// The container of both an old .doc and a .docx with a password, which names its streams in UTF-16.
const OLE_SIGNATURE = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]
const ENCRYPTED_STREAM = Array.from('EncryptedPackage', char => `${char}\0`).join('')

const RELATIONSHIP = /<Relationship\b(?:[^>"']|"[^"]*"|'[^']*')*>/g
const attributeOf = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}\\s*=\\s*(["'])(.*?)\\1`))?.[2]?.replaceAll('&amp;', '&') ?? ''

/** Where the text of a .docx is, which need not be the usual place; found as docx-to-epub does. */
function mainPartOf(rels: string): string {
  const main = rels.match(RELATIONSHIP)?.find(tag => attributeOf(tag, 'Type').endsWith('/officeDocument'))
  return main ? decodeURIComponent(new URL(attributeOf(main, 'Target'), 'file:///').pathname.slice(1)) : 'word/document.xml'
}

// Reads the document through, as a download cut short may still list what it lacks.
async function isReadableDocx(file: File): Promise<boolean> {
  try {
    const { default: JSZip } = await import('jszip')
    const zip = await JSZip.loadAsync(await file.arrayBuffer())
    const rels = await zip.file('_rels/.rels')?.async('string') ?? ''
    return !!await zip.file(mainPartOf(rels))?.async('string')
  }
  catch { return false }
}

/** What a chosen file is, by its content where the name says .docx, as an old .doc may only be renamed. */
export async function manuscriptKind(file: File): Promise<ManuscriptKind> {
  if (!/\.docx?$/i.test(file.name)) { return 'other' }
  const head = new Uint8Array(await file.slice(0, OLE_SIGNATURE.length).arrayBuffer())
  if (OLE_SIGNATURE.every((byte, i) => head[i] === byte)) {
    const content = new TextDecoder('latin1').decode(await file.arrayBuffer())
    return content.includes(ENCRYPTED_STREAM) ? 'locked' : 'doc'
  }
  if (/\.doc$/i.test(file.name)) { return 'doc' }
  return await isReadableDocx(file) ? 'docx' : 'damaged'
}

/** Why pdf.js could not open a PDF, by the name of its error. */
export function pdfFailure(error: unknown): 'locked' | 'damaged' {
  return (error as Error)?.name === 'PasswordException' ? 'locked' : 'damaged'
}

/** Whether pdf.js itself refused a PDF, rather than its files failing to load or the memory running out. */
export function isPdfRefused(error: unknown): boolean {
  return /Exception$/.test((error as Error)?.name ?? '')
}

// By extension, not file.type: browsers leave HEIC untyped or call it image/heic inconsistently.
export function coverMediaType(file: File): 'image/jpeg' | 'image/png' | null {
  if (/\.png$/i.test(file.name)) { return 'image/png' }
  if (/\.jpe?g$/i.test(file.name)) { return 'image/jpeg' }
  return null
}

/** Why a file cannot be the cover; `docx_to_epub.cover_*` has the words for each. */
export function coverProblem(file: File): 'rejected' | 'empty' | null {
  if (!coverMediaType(file)) { return 'rejected' }
  return file.size ? null : 'empty'
}

/** What comes of choosing a cover: the file where it can be one, or else what to say of it. */
export function chosenCover(file: File | null | undefined, say: (key: string, named: { file: string }) => string): { file: File | null, error: string } {
  const problem = file ? coverProblem(file) : null
  return file && problem ? { file: null, error: say(`docx_to_epub.cover_${problem}`, { file: file.name }) } : { file: file ?? null, error: '' }
}

// Lets an async run tell whether its inputs changed while it awaited, so a late result never lands on newer inputs.
export function createGeneration() {
  let current = 0
  return {
    bump() { current += 1 },
    start() {
      const token = current
      return () => token === current
    },
  }
}

/** The first line that reads `text`, a tab name as the converter gives it. */
export const lineNamed = (paragraphs: ParaInfo[], text: string) => paragraphs.find(p => p.text.replace(/\s+/g, ' ').trim() === text)

/** The analysis without the first line that reads `text`, a tab name of planMerge's, which the build is to drop. The others keep their numbers. */
export function withoutHeading(analysis: AnalyzeResult, text: string): AnalyzeResult {
  const dropped = lineNamed(analysis.paragraphs, text)
  if (!dropped) { return analysis }
  const paragraphs = analysis.paragraphs.map(p => (p === dropped ? { ...p, text: '', headingLevel: 0 as const } : p))
  const outline = analysis.outline.filter(({ index }) => index !== dropped.index)
  // As the converter has it: with neither, the headings are not the chapters.
  const hasChapters = outline.some(({ level }) => level === 1) || outline.filter(({ level }) => level === 2).length > 1
  return {
    ...analysis,
    paragraphs,
    outline,
    headingsConsistent: analysis.headingsConsistent && hasChapters,
  }
}

/** The details of a book without the fields left empty. */
export function cleanMeta(meta: BookMeta): BookMeta {
  const entries = Object.entries(meta)
    .map(([key, value]) => [key, typeof value === 'string' ? value.trim() : value])
    .filter(([, value]) => value !== '' && value !== undefined)
  return Object.fromEntries(entries) as BookMeta
}
