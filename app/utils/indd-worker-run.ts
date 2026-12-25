import type { InddErrorReason } from './indd-convert'

export type InddConvertResponse
  = | { ok: true, idml: Blob, warnings: string[] }
    | { ok: false, error: string, reason?: InddErrorReason }

type InddWorker = Pick<Worker, 'postMessage' | 'terminate' | 'onmessage' | 'onerror' | 'onmessageerror'>

export function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Converts one file in a fresh worker and always ends it: wasm memory never
 * shrinks and a panic leaves the instance broken, so no worker is reused.
 */
export function runInddConversion(
  createWorker: () => InddWorker,
  file: File,
  signal?: AbortSignal,
): Promise<InddConvertResponse> {
  // An abort before now fires no event, so it would leave the worker running.
  if (signal?.aborted) { return Promise.resolve({ ok: false, error: 'Aborted' }) }
  return new Promise((resolve) => {
    let worker: InddWorker
    try {
      worker = createWorker()
    }
    catch (error) {
      resolve({ ok: false, error: toErrorMessage(error) })
      return
    }
    const finish = (response: InddConvertResponse) => {
      worker.terminate()
      signal?.removeEventListener('abort', onAbort)
      resolve(response)
    }
    const onAbort = () => finish({ ok: false, error: 'Aborted' })
    signal?.addEventListener('abort', onAbort)
    worker.onmessage = (event: MessageEvent<InddConvertResponse>) => finish(event.data)
    worker.onerror = (event: ErrorEvent) => {
      event.preventDefault()
      finish({ ok: false, error: event.message || 'Worker error' })
    }
    worker.onmessageerror = () => finish({ ok: false, error: 'Worker reply could not be read' })
    worker.postMessage(file)
  })
}
