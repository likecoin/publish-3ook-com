import type { ParaInfo, ReportItem, StructureLabel } from '@likecoin/docx-to-epub'
import { getApiErrorCode } from './apiError.ts'
import { isRateLimitError } from './genreSuggestQueue.ts'

type Role = StructureLabel['role']

const HEADING_LEVELS = { h1: 1, h2: 2, h3: 3, body: 0 } as const

// JSON keeps the parts apart whatever characters a detail or chapter title holds.
export function itemKey(item: ReportItem): string {
  return JSON.stringify([item.code, item.paragraph ?? null, item.chapter ?? null, item.detail ?? null])
}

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

const byIndex = (labels: Map<number, StructureLabel>) =>
  [...labels.values()].sort((a, b) => a.index - b.index)

export function mergeBatchLabels(batches: StructureLabel[][]): StructureLabel[] {
  return byIndex(new Map(batches.flat().map(label => [label.index, label])))
}

export function applyUserEdits(labels: StructureLabel[], edits: Map<number, Role>): StructureLabel[] {
  const merged = new Map(labels.map(label => [label.index, label]))
  for (const [index, role] of edits) {
    merged.set(index, { index, role })
  }
  return byIndex(merged)
}

// Mirrors build(): a label overrides the Word level, and table paragraphs never head a page.
export function outlineFromLabels(paragraphs: ParaInfo[], labels: StructureLabel[]) {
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

export function toStructureRequest(paragraphs: ParaInfo[]) {
  return {
    paragraphs: paragraphs.map(({ styleId: _styleId, text, styleName, ...rest }) => ({
      ...rest,
      styleName: cutToUtf16Length(styleName, STYLE_NAME_LENGTH),
      text: Array.from(text.slice(0, PROMPT_TEXT_LENGTH * 2)).slice(0, PROMPT_TEXT_LENGTH).join(''),
    })),
  }
}

export type AiFailure = 'quota' | 'permission' | 'failed'

export function aiFailureOf(error: unknown): AiFailure {
  switch (getApiErrorCode(error)) {
    case 'DAILY_QUOTA_EXCEEDED': return 'quota'
    case 'INSUFFICIENT_PERMISSION': return 'permission'
    default: return 'failed'
  }
}

type StructureRequest = ReturnType<typeof toStructureRequest>

// The endpoint allows 10 calls per wallet per minute; without a readable header, wait out a whole window.
const RATE_LIMIT_WINDOW_MS = 60 * 1000
const RATE_LIMIT_MARGIN_MS = 1000
const MAX_RATE_LIMIT_RETRIES = 2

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

interface FetchStructureOptions {
  onBatch?: (current: number, total: number) => Promise<void> | void
  onRateLimit?: (seconds: number) => void
  wait?: (ms: number, signal?: AbortSignal) => Promise<void>
  signal?: AbortSignal
}

// Throws on the first failed batch, so the caller never mixes AI labels with Word styles.
export async function fetchStructureLabels(
  batches: ParaInfo[][],
  post: (body: StructureRequest, signal?: AbortSignal) => Promise<{ labels: StructureLabel[] }>,
  { onBatch, onRateLimit, wait = sleep, signal }: FetchStructureOptions = {},
): Promise<StructureLabel[]> {
  const results: StructureLabel[][] = []
  for (const [index, batch] of batches.entries()) {
    const body = toStructureRequest(batch)
    for (let retries = 0; ; retries += 1) {
      signal?.throwIfAborted()
      await onBatch?.(index + 1, batches.length)
      try {
        results.push((await post(body, signal)).labels)
        break
      }
      catch (error) {
        if (signal?.aborted || !isRateLimitError(error) || retries >= MAX_RATE_LIMIT_RETRIES) { throw error }
        const delay = rateLimitDelayMs(error)
        onRateLimit?.(Math.ceil(delay / 1000))
        await wait(delay, signal)
      }
    }
  }
  return mergeBatchLabels(results)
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

export interface HeadingCandidate {
  index: number
  text: string
  level: 1 | 2 | 3
  source: 'ai' | 'word'
  /** False for a Word heading the AI called body: listed unticked, so the author can restore it. */
  isHeading: boolean
}

export interface HeadingRow extends HeadingCandidate {
  checked: boolean
}

const ROLE_OF_LEVEL = { 1: 'h1', 2: 'h2', 3: 'h3' } as const

export function roleOfLevel(level: 1 | 2 | 3) {
  return ROLE_OF_LEVEL[level]
}

// The headings from the AI labels or Word styles, before the author's edits.
export function headingCandidates(paragraphs: ParaInfo[], labels: StructureLabel[]): HeadingCandidate[] {
  const aiRoles = new Map(labels.map(label => [label.index, label.role]))
  const wordLevels = new Map(paragraphs.map(paragraph => [paragraph.index, paragraph.headingLevel]))
  const headings = outlineFromLabels(paragraphs, labels).map(({ index, level, text }): HeadingCandidate => {
    const aiRole = aiRoles.get(index)
    return {
      index,
      text,
      level: level as 1 | 2 | 3,
      source: aiRole && HEADING_LEVELS[aiRole] !== wordLevels.get(index) ? 'ai' : 'word',
      isHeading: true,
    }
  })
  const demoted = paragraphs
    .filter(({ index, headingLevel, inTable, text }) => (
      headingLevel && !inTable && text.trim() && aiRoles.get(index) === 'body'
    ))
    .map(({ index, text, headingLevel }): HeadingCandidate => ({
      index,
      text,
      level: headingLevel as 1 | 2 | 3,
      source: 'ai',
      isHeading: false,
    }))
  return [...headings, ...demoted].sort((a, b) => a.index - b.index)
}

// An unticked row stays listed, at its old level, so it can be ticked back.
export function applyEditsToRows(candidates: HeadingCandidate[], edits: Map<number, Role>): HeadingRow[] {
  return candidates.map((candidate) => {
    const edit = edits.get(candidate.index)
    return {
      ...candidate,
      level: edit && edit !== 'body' ? HEADING_LEVELS[edit] : candidate.level,
      checked: edit ? edit !== 'body' : candidate.isHeading,
    }
  })
}

export const DOCX_ACCEPT = '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document'
export const COVER_ACCEPT = '.jpg,.jpeg,.png,image/jpeg,image/png'

export function isDocxFile(file: File) {
  return /\.docx$/i.test(file.name)
}

// By extension, not file.type: browsers leave HEIC untyped or call it image/heic inconsistently.
export function coverMediaType(file: File): 'image/jpeg' | 'image/png' | null {
  if (/\.png$/i.test(file.name)) { return 'image/png' }
  if (/\.jpe?g$/i.test(file.name)) { return 'image/jpeg' }
  return null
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
