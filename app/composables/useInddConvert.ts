import type { InddWarningGroup } from '~/utils/indd-convert'
import type { InddConvertResponse } from '~/utils/indd-worker-run'
import type { InddFailure } from './useInddFailure'

export type InddItemStatus = 'queued' | 'converting' | 'done' | 'failed'

export interface InddItem {
  id: string
  file: File
  status: InddItemStatus
  idml?: Blob
  idmlName: string
  warningGroups: InddWarningGroup[]
  failure?: InddFailure
  /** The converter's own English messages. */
  details: string[]
}

export function useInddConvert() {
  const items = ref<InddItem[]>([])
  const controller = new AbortController()
  const { report, noteUntested } = useInddFailure('indd-to-idml')

  function createWorker() {
    return new Worker(new URL('../workers/indd-convert.worker.ts', import.meta.url), { type: 'module' })
  }

  function applyResult(item: InddItem, response: InddConvertResponse) {
    if (response.ok) {
      item.status = 'done'
      item.idml = response.idml
      item.warningGroups = groupInddWarnings(response.warnings)
      item.details = markRaw(response.warnings)
      noteUntested(item.file)
    }
    else {
      item.status = 'failed'
      item.failure = report(new InddConversionError(response), { step: 'convert', indd: item.file })
      item.details = [response.error]
    }
    convertNext()
  }

  // One file at a time, so several large INDD files never sit in memory together.
  function convertNext() {
    if (controller.signal.aborted || items.value.some(item => item.status === 'converting')) return
    const next = items.value.find(item => item.status === 'queued')
    if (!next) return
    next.status = 'converting'
    runInddConversion(createWorker, next.file, controller.signal)
      .then((response) => { if (!controller.signal.aborted) { applyResult(next, response) } })
  }

  /** Queues the INDD files among `files` and returns how many were rejected. */
  function addFiles(files: File[]): number {
    const accepted = files.filter(file => isInddFileName(file.name))
    items.value.push(...accepted.map(file => ({
      id: crypto.randomUUID(),
      file,
      status: 'queued' as const,
      idmlName: toIdmlFileName(file.name),
      warningGroups: [],
      details: [],
    })))
    convertNext()
    return files.length - accepted.length
  }

  function removeItem(id: string) {
    items.value = items.value.filter(item => item.id !== id)
  }

  function clear() {
    items.value = items.value.filter(item => item.status === 'converting')
  }

  onScopeDispose(() => controller.abort())

  return { items, addFiles, removeItem, clear }
}
