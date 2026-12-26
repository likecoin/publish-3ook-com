import type { PdfSource } from '@likecoin/docx-to-epub'
import type { PDFDocumentProxy } from 'pdfjs-dist'

/** What a page is drawn without: its text, or all but its images. */
type Without = 'text' | 'all-but-images'

const QUIETED = {
  'text': ['fillText', 'strokeText'],
  'all-but-images': ['fill', 'stroke', 'fillText', 'strokeText'],
} as const

function quiet(context: CanvasRenderingContext2D, without: Without) {
  for (const method of QUIETED[without]) { context[method] = () => {} }
}

/**
 * The canvases pdf.js draws groups and masks on, which leave out what the page does. It is not told for which page
 * one is made, so the pages of a document are drawn one at a time.
 */
class LayeredCanvasFactory {
  private without: Without | undefined
  private last: Promise<void> = Promise.resolve()

  draw<T>(without: Without | undefined, task: () => Promise<T>): Promise<T> {
    const next = this.last.then(async () => {
      this.without = without
      try { return await task() }
      finally { this.without = undefined }
    })
    // Without the page drawn, which would stay in memory.
    this.last = next.then(() => {}, () => {})
    return next
  }

  create(width: number, height: number) {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    if (this.without) { quiet(context, this.without) }
    return { canvas, context }
  }

  reset({ canvas }: { canvas: HTMLCanvasElement }, width: number, height: number) {
    canvas.width = width
    canvas.height = height
  }

  destroy(own: { canvas: HTMLCanvasElement | null, context: CanvasRenderingContext2D | null }) {
    if (own.canvas) {
      own.canvas.width = 0
      own.canvas.height = 0
    }
    own.canvas = null
    own.context = null
  }
}

let pdfjsLib: typeof import('pdfjs-dist') | null = null

// pdf.js and its worker are a large chunk, so it loads lazily and is shared.
async function loadPdfJs() {
  if (pdfjsLib) { return pdfjsLib }
  const pdfjs = await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url,
  ).toString()
  pdfjsLib = pdfjs
  return pdfjs
}

// The cmaps are what make CJK text draw rather than come out blank, so every
// caller needs them passed. Detaches `data`: callers must not read it after.
// `hasPrintColours` converts the inks of print by their profiles, where pdf.js otherwise
// guesses and draws black as a pale blue-grey. It takes both URLs: without the fonts',
// pdf.js reads no profile at all, not even one inside the PDF.
// `isLayered` lets `pdfSource` draw its pages without their text.
export async function getPdfDocument(data: ArrayBuffer, { hasPrintColours = false, isLayered = false } = {}) {
  const pdfjs = await loadPdfJs()
  const files = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjs.version}`
  return pdfjs.getDocument({
    data,
    wasmUrl: `${files}/wasm/`,
    cMapUrl: `${files}/cmaps/`,
    cMapPacked: true,
    ...(hasPrintColours && { iccUrl: `${files}/iccs/`, standardFontDataUrl: `${files}/standard_fonts/` }),
    ...(isLayered && { CanvasFactory: LayeredCanvasFactory }),
  }).promise
}

/**
 * PDFs as one run of pages, for docx-to-epub to cut the tables out of.
 * `trims` are those of each from `pdfTrims`, as pdf.js does not tell where a page is to be cut.
 */
export function pdfSource(documents: PDFDocumentProxy[], trims?: Map<number, number[]>[]): PdfSource {
  const pages = documents.flatMap((document, at) => Array.from({ length: document.numPages }, (_, i) => ({ document, number: i + 1, trims: trims?.[at] })))
  const open = async (number: number) => {
    const page = pages[number - 1]!
    const { PagesMapper } = await loadPdfJs()
    // pdf.js keeps one count of pages for all its documents, that of the last one opened, and refuses the pages past it.
    PagesMapper.instance.pagesNumber = page.document.numPages
    return page.document.getPage(page.number)
  }
  const drawPage = async (number: number, scale: number, without?: Without) => {
    const page = await open(number)
    const viewport = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    if (without) { quiet(canvas.getContext('2d', { alpha: false, willReadFrequently: true })!, without) }
    try {
      // As for print, since the other way waits for frames that a background tab never gets; 0 leaves out comments.
      await page.render({ canvas, viewport, intent: 'print', annotationMode: 0 }).promise
      return canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    }
    finally {
      // Safari holds on to a canvas's memory until it is emptied, also when the page fails and others go on.
      canvas.width = 0
      canvas.height = 0
      page.cleanup()
    }
  }
  const factoryOf = (document: PDFDocumentProxy) => (document.canvasFactory instanceof LayeredCanvasFactory ? document.canvasFactory : null)
  const draw = (number: number, scale: number, without?: Without) => {
    const task = () => drawPage(number, scale, without)
    return factoryOf(pages[number - 1]!.document)?.draw(without, task) ?? task()
  }
  return {
    numPages: pages.length,
    async page(number) {
      const page = await open(number)
      const { items } = await page.getTextContent()
      return { view: page.view, trim: pages[number - 1]!.trims?.get(page.ref?.num ?? -1), rotate: page.rotate, items: items.filter(item => 'str' in item) }
    },
    async pictures(number) {
      const [page, { OPS }, { pdfPictures }] = await Promise.all([open(number), loadPdfJs(), import('@likecoin/docx-to-epub')])
      const found = pdfPictures(await page.getOperatorList({ annotationMode: 0 }), OPS)
      // The page's images stay in memory otherwise, a gigabyte over a whole book.
      page.cleanup()
      return found
    },
    render: (number, scale) => draw(number, scale),
    ...(documents.every(factoryOf) && { renderWithout: draw }),
  }
}
