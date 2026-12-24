import init, { convert } from '../wasm/indd/indd_wasm.js'
import wasmUrl from '../wasm/indd/indd_wasm_bg.wasm?url'
import { getInddErrorReason } from '../utils/indd-convert'
import { toErrorMessage, type InddConvertResponse } from '../utils/indd-worker-run'

self.onmessage = async (event: MessageEvent<File>) => {
  const file = event.data
  let response: InddConvertResponse
  let bytes: Uint8Array | undefined
  try {
    const [, buffer] = await Promise.all([init({ module_or_path: wasmUrl }), file.arrayBuffer()])
    bytes = new Uint8Array(buffer)
    const { idml, warnings } = convert(bytes, file.name)
    // A Blob crosses to the page by handle, so the main thread copies nothing.
    response = { ok: true, idml: new Blob([idml], { type: 'application/vnd.adobe.indesign-idml-package' }), warnings }
  }
  catch (error) {
    const message = toErrorMessage(error)
    response = { ok: false, error: message, reason: getInddErrorReason(message, bytes) }
  }
  self.postMessage(response)
}
