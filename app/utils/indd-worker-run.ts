import { getInddErrorReason } from './indd-convert.ts'
import type { InddErrorReason } from './indd-convert.ts'

interface InddConvertFailure { ok: false, error: string, reason: InddErrorReason, name?: string, stack?: string }

export type InddConvertResponse = { ok: true, idml: Blob, warnings: string[] } | InddConvertFailure

/** A failed conversion as an error; one that a worker throws does not cross to the page whole. */
export class InddConversionError extends Error {
  readonly reason: InddErrorReason

  constructor({ error, reason, name, stack }: InddConvertFailure) {
    super(error)
    this.name = name ?? 'InddConversionError'
    this.reason = reason
    if (stack) { this.stack = stack }
  }
}

type InddWorker = Pick<Worker, 'postMessage' | 'terminate' | 'onmessage' | 'onerror' | 'onmessageerror'>

export function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function toFailure(error: string): InddConvertFailure {
  return { ok: false, error, reason: getInddErrorReason(error) }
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
  if (signal?.aborted) { return Promise.resolve(toFailure('Aborted')) }
  return new Promise((resolve) => {
    let worker: InddWorker
    try {
      worker = createWorker()
    }
    catch (error) {
      resolve(toFailure(toErrorMessage(error)))
      return
    }
    const finish = (response: InddConvertResponse) => {
      worker.terminate()
      signal?.removeEventListener('abort', onAbort)
      resolve(response)
    }
    const onAbort = () => finish(toFailure('Aborted'))
    signal?.addEventListener('abort', onAbort)
    worker.onmessage = (event: MessageEvent<InddConvertResponse>) => finish(event.data)
    worker.onerror = (event: ErrorEvent) => {
      event.preventDefault()
      finish(toFailure(event.message || 'Worker error'))
    }
    worker.onmessageerror = () => finish(toFailure('Worker reply could not be read'))
    worker.postMessage(file)
  })
}
