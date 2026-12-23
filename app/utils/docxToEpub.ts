import type { ParaInfo, ReportItem, StructureLabel } from '@likecoin/docx-to-epub'

type Role = StructureLabel['role']

const HEADING_LEVELS = { h1: 1, h2: 2, h3: 3, body: 0 } as const

export function itemKey(item: ReportItem): string {
  return `${item.code}:${item.paragraph ?? ''}:${item.detail ?? ''}`
}

export function canDownload(report: ReportItem[], confirmed: Set<string>): boolean {
  return report.every(item => (
    item.level === 'green' || (item.level === 'yellow' && confirmed.has(itemKey(item)))
  ))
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

// The API takes 80 code points of text, so a cut must not split a surrogate pair.
const PROMPT_TEXT_LENGTH = 80

export function toStructureRequest(paragraphs: ParaInfo[]) {
  return {
    paragraphs: paragraphs.map(({ styleId: _styleId, text, ...rest }) => ({
      ...rest,
      text: Array.from(text).slice(0, PROMPT_TEXT_LENGTH).join(''),
    })),
  }
}

export type AiFailure = 'quota' | 'permission' | 'failed'

interface FetchLikeError {
  status?: number
  statusCode?: number
  data?: unknown
}

function errorStatus(error: unknown) {
  const { status, statusCode } = (error ?? {}) as FetchLikeError
  return status ?? statusCode
}

// The API answers a ValidationError as plain text, or as JSON with `error` when it carries a payload.
function errorCode(error: unknown) {
  const { data } = (error ?? {}) as FetchLikeError
  if (typeof data === 'string') { return data }
  return (data as { error?: string } | undefined)?.error ?? ''
}

export function aiFailureOf(error: unknown): AiFailure {
  if (errorStatus(error) !== 403) { return 'failed' }
  switch (errorCode(error)) {
    case 'DAILY_QUOTA_EXCEEDED': return 'quota'
    case 'INSUFFICIENT_PERMISSION': return 'permission'
    default: return 'failed'
  }
}

type StructureRequest = ReturnType<typeof toStructureRequest>

interface FetchStructureOptions {
  onBatch?: (current: number, total: number) => Promise<void> | void
  wait?: (ms: number) => Promise<void>
  retryDelayMs?: number
}

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

// Throws on the first failed batch, so the caller never mixes AI labels with Word styles.
export async function fetchStructureLabels(
  batches: ParaInfo[][],
  post: (body: StructureRequest) => Promise<{ labels: StructureLabel[] }>,
  { onBatch, wait = sleep, retryDelayMs = 2000 }: FetchStructureOptions = {},
): Promise<StructureLabel[]> {
  const results: StructureLabel[][] = []
  for (const [index, batch] of batches.entries()) {
    await onBatch?.(index + 1, batches.length)
    const body = toStructureRequest(batch)
    let response
    try {
      response = await post(body)
    }
    catch (error) {
      if (errorStatus(error) !== 429) { throw error }
      await wait(retryDelayMs)
      response = await post(body)
    }
    results.push(response.labels)
  }
  return mergeBatchLabels(results)
}

// Edits are always cleared: one made on an AI-only row would otherwise outlive a failed re-check as a stray heading.
export async function detectStructure(
  ...args: Parameters<typeof fetchStructureLabels>
): Promise<{ labels: StructureLabel[], edits: Map<number, Role>, failure: AiFailure | null }> {
  try {
    return { labels: await fetchStructureLabels(...args), edits: new Map(), failure: null }
  }
  catch (error) {
    return { labels: [], edits: new Map(), failure: aiFailureOf(error) }
  }
}

export interface HeadingRow {
  index: number
  text: string
  level: 1 | 2 | 3
  checked: boolean
  source: 'ai' | 'word'
}

const ROLE_OF_LEVEL = { 1: 'h1', 2: 'h2', 3: 'h3' } as const

export function roleOfLevel(level: 1 | 2 | 3) {
  return ROLE_OF_LEVEL[level]
}

// The candidates from the AI labels or Word styles; an unticked row stays listed so it can be ticked back.
export function headingRows(
  paragraphs: ParaInfo[],
  labels: StructureLabel[],
  edits: Map<number, Role>,
): HeadingRow[] {
  const aiRoles = new Map(labels.map(label => [label.index, label.role]))
  const wordLevels = new Map(paragraphs.map(paragraph => [paragraph.index, paragraph.headingLevel]))
  return outlineFromLabels(paragraphs, labels).map(({ index, level, text }) => {
    const edit = edits.get(index)
    const aiRole = aiRoles.get(index)
    return {
      index,
      text,
      level: (edit && edit !== 'body' ? HEADING_LEVELS[edit] : level) as 1 | 2 | 3,
      checked: edit !== 'body',
      source: aiRole && HEADING_LEVELS[aiRole] !== wordLevels.get(index) ? 'ai' : 'word',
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
