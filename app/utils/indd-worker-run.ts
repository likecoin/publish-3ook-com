export interface InddConvertRequest {
  id: string
  file: File
}

export type InddConvertResponse
  = | { id: string, ok: true, idml: Uint8Array, warnings: string[] }
    | { id: string, ok: false, error: string }

type InddWorker = Pick<Worker, 'postMessage' | 'terminate' | 'onmessage' | 'onerror' | 'onmessageerror'>

/**
 * Converts one file in a fresh worker and always ends it: wasm memory never
 * shrinks and a panic leaves the instance broken, so no worker is reused.
 */
export function runInddConversion(
  createWorker: () => InddWorker,
  request: InddConvertRequest,
): Promise<InddConvertResponse> {
  return new Promise((resolve) => {
    let worker: InddWorker
    try {
      worker = createWorker()
    }
    catch (error) {
      resolve({ id: request.id, ok: false, error: error instanceof Error ? error.message : String(error) })
      return
    }
    const finish = (response: InddConvertResponse) => {
      worker.terminate()
      resolve(response)
    }
    worker.onmessage = (event: MessageEvent<InddConvertResponse>) => finish(event.data)
    worker.onerror = (event: ErrorEvent) => {
      event.preventDefault()
      finish({ id: request.id, ok: false, error: event.message || 'Worker error' })
    }
    worker.onmessageerror = () => finish({ id: request.id, ok: false, error: 'Worker reply could not be read' })
    worker.postMessage(request)
  })
}
