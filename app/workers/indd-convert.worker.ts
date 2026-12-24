import init, { convert } from '../wasm/indd/indd_wasm.js'
import wasmUrl from '../wasm/indd/indd_wasm_bg.wasm?url'
import { toErrorMessage, type InddConvertResponse } from '../utils/indd-worker-run'

self.onmessage = async (event: MessageEvent<File>) => {
  const file = event.data
  let response: InddConvertResponse
  try {
    const [, buffer] = await Promise.all([init({ module_or_path: wasmUrl }), file.arrayBuffer()])
    const { idml, warnings } = convert(new Uint8Array(buffer), file.name)
    // A Blob crosses to the page by handle, so the main thread copies nothing.
    response = { ok: true, idml: new Blob([idml], { type: 'application/vnd.adobe.indesign-idml-package' }), warnings }
  }
  catch (error) {
    response = { ok: false, error: toErrorMessage(error) }
  }
  self.postMessage(response)
}
