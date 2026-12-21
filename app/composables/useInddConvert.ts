import type { InddConvertResponse } from '~/utils/indd-worker-run'

export type InddItemStatus = 'queued' | 'converting' | 'done' | 'failed'

export interface InddItem {
  id: string
  file: File
  status: InddItemStatus
  idml?: Blob
  idmlName: string
  warnings: string[]
  error?: string
}

export function useInddConvert() {
  const items = ref<InddItem[]>([])
  let currentId: string | undefined
  let activeWorker: Worker | undefined
  let isDisposed = false

  const isConverting = computed(() => items.value.some(item => item.status === 'converting'))

  function createWorker() {
    activeWorker = new Worker(new URL('../workers/indd-convert.worker.ts', import.meta.url), { type: 'module' })
    return activeWorker
  }

  function onResult(response: InddConvertResponse) {
    currentId = undefined
    const item = items.value.find(item => item.id === response.id)
    if (item) {
      if (response.ok) {
        item.status = 'done'
        item.idml = new Blob([response.idml as Uint8Array<ArrayBuffer>], { type: 'application/vnd.adobe.indesign-idml-package' })
        item.warnings = response.warnings
      }
      else {
        item.status = 'failed'
        item.error = response.error
      }
    }
    convertNext()
  }

  // One file at a time, so several large INDD files never sit in memory together.
  function convertNext() {
    if (currentId || isDisposed) return
    const next = items.value.find(item => item.status === 'queued')
    if (!next) return
    next.status = 'converting'
    currentId = next.id
    runInddConversion(createWorker, { id: next.id, file: next.file }).then(onResult)
  }

  /** Queues the INDD files among `files` and returns how many were rejected. */
  function addFiles(files: File[]): number {
    const accepted = files.filter(file => isInddFileName(file.name))
    items.value.push(...accepted.map(file => ({
      id: crypto.randomUUID(),
      file,
      status: 'queued' as const,
      idmlName: toIdmlFileName(file.name),
      warnings: [],
    })))
    convertNext()
    return files.length - accepted.length
  }

  function removeItem(id: string) {
    items.value = items.value.filter(item => item.id !== id)
  }

  function clear() {
    items.value = items.value.filter(item => item.id === currentId)
  }

  onScopeDispose(() => {
    isDisposed = true
    activeWorker?.terminate()
  })

  return { items, addFiles, removeItem, clear, isConverting }
}
