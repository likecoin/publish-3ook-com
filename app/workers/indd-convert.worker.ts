import init, { convert } from '../wasm/indd/indd_wasm.js'
import wasmUrl from '../wasm/indd/indd_wasm_bg.wasm?url'
import { getInddErrorReason } from '../utils/indd-convert'
import { toErrorMessage, type InddConvertResponse } from '../utils/indd-worker-run'

const WASM_PAGE = 64 * 1024
// Chrome reads no file this large at once, and says only that it could not.
const READ_LIMIT = 2 ** 31

// The converter stops in the same way on a fault and for want of memory, so what is left tells them apart.
// A list in it doubles as it grows, so it may have asked for as much as it holds.
function canGrow(memory: WebAssembly.Memory, size: number): boolean {
  try {
    memory.grow(Math.ceil(Math.max(size, memory.buffer.byteLength / 2) / WASM_PAGE))
    return true
  }
  catch { return false }
}

self.onmessage = async (event: MessageEvent<File>) => {
  const file = event.data
  let response: InddConvertResponse
  let bytes: Uint8Array | undefined
  let memory: WebAssembly.Memory | undefined
  try {
    const [wasm, buffer] = await Promise.all([init({ module_or_path: wasmUrl }), file.arrayBuffer()])
    bytes = new Uint8Array(buffer)
    memory = wasm.memory
    const { idml, warnings } = convert(bytes, file.name)
    // A Blob crosses to the page by handle, so the main thread copies nothing.
    response = { ok: true, idml: new Blob([idml], { type: 'application/vnd.adobe.indesign-idml-package' }), warnings }
  }
  catch (error) {
    const message = toErrorMessage(error)
    const isTooLarge = bytes
      ? error instanceof WebAssembly.RuntimeError && !!memory && !canGrow(memory, bytes.length)
      : file.size >= READ_LIMIT
    const reason = isTooLarge
      ? 'memory'
      : getInddErrorReason(message, bytes)
    response = { ok: false, error: message, reason, ...(error instanceof Error && { name: error.name, stack: error.stack }) }
  }
  self.postMessage(response)
}
