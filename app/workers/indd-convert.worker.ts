import init, { convert } from '../wasm/indd/indd_wasm.js'
import wasmUrl from '../wasm/indd/indd_wasm_bg.wasm?url'
import type { InddConvertRequest, InddConvertResponse } from '../utils/indd-worker-run'

self.onmessage = async (event: MessageEvent<InddConvertRequest>) => {
  const { id, file } = event.data
  let response: InddConvertResponse
  try {
    await init({ module_or_path: wasmUrl })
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
