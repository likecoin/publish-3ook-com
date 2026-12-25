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

/** Draws the pages of a document one at a time, as pdf.js makes its canvases without telling for which page. */
class Drawer {
  private without: Without | undefined
  private last: Promise<unknown> = Promise.resolve()

  draw<T>(without: Without | undefined, task: () => Promise<T>): Promise<T> {
    const next = this.last.then(async () => {
      this.without = without
      try { return await task() }
      finally { this.without = undefined }
    })
    this.last = next.catch(() => {})
    return next
  }

  /** The canvases pdf.js draws groups and masks on, which leave out the same. */
  get factory() {
    const isWithout = () => this.without
    return class {
      create(width: number, height: number) {
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const context = canvas.getContext('2d', { willReadFrequently: true })!
        const without = isWithout()
        if (without) { quiet(context, without) }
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
  }
}
const drawers = new WeakMap<PDFDocumentProxy, Drawer>()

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
  const drawer = isLayered ? new Drawer() : null
  const document = await pdfjs.getDocument({
    data,
    wasmUrl: `${files}/wasm/`,
    cMapUrl: `${files}/cmaps/`,
    cMapPacked: true,
    ...(hasPrintColours && { iccUrl: `${files}/iccs/`, standardFontDataUrl: `${files}/standard_fonts/` }),
    ...(drawer && { CanvasFactory: drawer.factory }),
  }).promise
  if (drawer) { drawers.set(document, drawer) }
  return document
}

/**
 * PDFs as one run of pages, for docx-to-epub to cut the tables out of.
 * `trims` are those of a lone PDF from `pdfTrims`, as pdf.js does not tell where a page is to be cut.
 */
export function pdfSource(documents: PDFDocumentProxy[], trims?: Map<number, number[]>): PdfSource {
  const pages = documents.flatMap(document => Array.from({ length: document.numPages }, (_, i) => ({ document, number: i + 1 })))
  const open = (number: number) => {
    const page = pages[number - 1]!
    return page.document.getPage(page.number)
  }
  const draw = async (number: number, scale: number, without?: Without) => {
    const page = await open(number)
    const viewport = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    if (without) { quiet(canvas.getContext('2d')!, without) }
    // As for print, since the other way waits for frames that a background tab never gets; 0 leaves out comments.
    await page.render({ canvas, viewport, intent: 'print', annotationMode: 0 }).promise
    const image = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    // Safari holds on to a canvas's memory until it is emptied.
    canvas.width = 0
    canvas.height = 0
    page.cleanup()
    return image
  }
  const drawerOf = (number: number) => drawers.get(pages[number - 1]!.document)
  return {
    numPages: pages.length,
    async page(number) {
      const page = await open(number)
      const { items } = await page.getTextContent()
      return { view: page.view, trim: trims?.get(page.ref?.num ?? -1), rotate: page.rotate, items: items.filter(item => 'str' in item) }
    },
    async pictures(number) {
      const [page, { OPS }, { pdfPictures }] = await Promise.all([open(number), loadPdfJs(), import('@likecoin/docx-to-epub')])
      const found = pdfPictures(await page.getOperatorList({ annotationMode: 0 }), OPS)
      // The page's images stay in memory otherwise, a gigabyte over a whole book.
      page.cleanup()
      return found
    },
    render: (number, scale) => drawerOf(number)?.draw(undefined, () => draw(number, scale)) ?? draw(number, scale),
    ...(documents.every(document => drawers.has(document)) && {
      renderWithout: (number: number, scale: number, without: Without) => drawerOf(number)!.draw(without, () => draw(number, scale, without)),
    }),
  }
}
