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
