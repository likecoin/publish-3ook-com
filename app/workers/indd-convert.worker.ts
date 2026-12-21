import init, { convert } from '../wasm/indd/indd_wasm.js'
import wasmUrl from '../wasm/indd/indd_wasm_bg.wasm?url'

export interface InddConvertRequest {
  id: string
  file: File
}

export type InddConvertResponse
  = | { id: string, ok: true, idml: Uint8Array, warnings: string[] }
    | { id: string, ok: false, error: string }

let ready: Promise<unknown> | undefined

self.onmessage = async (event: MessageEvent<InddConvertRequest>) => {
  const { id, file } = event.data
  let response: InddConvertResponse
  try {
    ready ??= init({ module_or_path: wasmUrl })
    await ready
    const bytes = new Uint8Array(await file.arrayBuffer())
    const { idml, warnings } = convert(bytes, file.name)
    response = { id, ok: true, idml, warnings }
  }
  catch (error) {
    response = { id, ok: false, error: error instanceof Error ? error.message : String(error) }
  }
  const transfer = response.ok ? [response.idml.buffer as ArrayBuffer] : []
  self.postMessage(response, { transfer })
}
