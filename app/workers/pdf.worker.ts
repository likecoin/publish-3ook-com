import 'pdfjs-dist/build/pdf.worker.min.mjs'

// pdf.js goes on without a file it cannot load, leaving out the text or the colours that needed it, and tells
// nobody. So the page is told, ahead of what pdf.js made of it.
const tell = () => { self.postMessage({ isPdfFileMissing: true }) }

const load = self.fetch
self.fetch = async (...request) => {
  try {
    const response = await load(...request)
    if (!response.ok) { tell() }
    // Read here, as one that breaks off halfway is missing too.
    return new Response(await response.arrayBuffer(), response)
  }
  catch (error) {
    tell()
    throw error
  }
}

// Colour profiles are loaded this way.
const send = XMLHttpRequest.prototype.send
XMLHttpRequest.prototype.send = function (body) {
  this.addEventListener('loadend', () => { if (this.status !== 200) { tell() } })
  try { send.call(this, body as XMLHttpRequestBodyInit | null) }
  catch (error) {
    tell()
    throw error
  }
}
