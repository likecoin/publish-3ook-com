import type { PdfSource } from '@likecoin/docx-to-epub'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import type { DocumentInitParameters } from 'pdfjs-dist/types/src/display/api'
import { PDF_FILE_MISSING } from './indd-convert'

/** A font that has not come by then is one the book is not told of. */
const FONT_WAIT_MS = 5000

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

type Steps = { fnArray: number[], argsArray: unknown[] }

/**
 * Whether pdf.js is to take a step as it draws a page without its text, which it is not where that shows through letters alone.
 * Its steps are not those `getOperatorList` tells, some of which it joins, so they are read from the drawing at hand.
 */
export function withoutLetters(page: PDFPageProxy, find: (steps: Steps) => Set<number>) {
  const { _intentStates: drawings } = page as unknown as { _intentStates: Map<string, { operatorList?: Steps, renderTasks?: Set<unknown> }> }
  let known = 0
  let ofLetters = new Set<number>()
  return (step: number) => {
    if (step >= known) {
      // More come in while the first are drawn.
      const steps = [...drawings.values()].find(({ renderTasks }) => renderTasks?.size)?.operatorList
      if (!steps || steps.fnArray.length <= step) { throw new Error('PDF_STEPS_UNKNOWN') }
      known = steps.fnArray.length
      ofLetters = find(steps)
    }
    return !ofLetters.has(step)
  }
}

async function lettersFilter(page: PDFPageProxy) {
  const [{ OPS }, { throughLetters }] = await Promise.all([loadPdfJs(), import('@likecoin/docx-to-epub')])
  return withoutLetters(page, steps => throughLetters(steps, OPS))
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

/** Those that lack something, as a file that pdf.js needed for them could not be loaded. */
const incomplete = new WeakSet<PDFDocumentProxy>()
export const isPdfIncomplete = (document: PDFDocumentProxy) => incomplete.has(document)

/** Opens a PDF in a worker that tells of files it could not load, and ends with the PDF. */
async function openWatched({ getDocument, PDFWorker }: typeof import('pdfjs-dist'), options: DocumentInitParameters) {
  const port = new Worker(new URL('../workers/pdf.worker.ts', import.meta.url), { type: 'module' })
  let isMissing = false
  let document: PDFDocumentProxy | undefined
  port.addEventListener('message', ({ data }) => {
    if (!data?.isPdfFileMissing) { return }
    isMissing = true
    if (document) { incomplete.add(document) }
  })
  // Else a worker that could not be loaded itself would be waited for without end.
  const broken = new Promise<never>((_, reject) => {
    port.addEventListener('error', () => { reject(new Error(PDF_FILE_MISSING)) })
  })
  broken.catch(() => {})
  const worker = PDFWorker.create({ port })
  const task = getDocument({ ...options, worker })
  const destroy = task.destroy.bind(task)
  // pdf.js leaves a worker it was given running.
  task.destroy = async () => {
    try { await destroy() }
    finally {
      worker.destroy()
      port.terminate()
    }
  }
  try {
    document = await Promise.race([task.promise, broken])
    if (isMissing) { incomplete.add(document) }
    return document
  }
  catch (error) {
    task.destroy().catch(() => {})
    throw error
  }
}

// The cmaps are what make CJK text draw rather than come out blank, so every
// caller needs them passed. Detaches `data`: callers must not read it after.
// `hasPrintColours` converts the inks of print by their profiles, where pdf.js otherwise
// guesses and draws black as a pale blue-grey. It takes both URLs: without the fonts',
// pdf.js reads no profile at all, not even one inside the PDF.
// `isLayered` lets `pdfSource` draw its pages without their text.
// `isWatched` has `pdfSource` fail once a file pdf.js needs could not be loaded, where it otherwise goes on
// without. It takes `hasPrintColours`, with which the worker loads them all itself.
export async function getPdfDocument(data: ArrayBuffer, { hasPrintColours = false, isLayered = false, isWatched = false } = {}) {
  const pdfjs = await loadPdfJs()
  // Copied from the package by nuxt.config.ts.
  const files = `${window.location.origin}/pdfjs/${pdfjs.version}`
  const options: DocumentInitParameters = {
    data,
    wasmUrl: `${files}/wasm/`,
    cMapUrl: `${files}/cmaps/`,
    cMapPacked: true,
    ...(hasPrintColours && { iccUrl: `${files}/iccs/`, standardFontDataUrl: `${files}/standard_fonts/` }),
    ...(isLayered && { CanvasFactory: LayeredCanvasFactory }),
  }
  return isWatched ? openWatched(pdfjs, options) : pdfjs.getDocument(options).promise
}

/** A page as large as another, with nothing on it. */
function emptyPage(like: PDFPageProxy): PDFPageProxy {
  const own = {
    view: like.view,
    rotate: like.rotate,
    ref: like.ref,
    getViewport: (options: Parameters<PDFPageProxy['getViewport']>[0]) => like.getViewport(options),
    getTextContent: async () => ({ items: [] }),
    getOperatorList: async () => ({ fnArray: [], argsArray: [] }),
    render: ({ canvas }: { canvas: HTMLCanvasElement }) => {
      const context = canvas.getContext('2d')!
      context.fillStyle = '#fff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      return { promise: Promise.resolve() }
    },
    cleanup: () => like.cleanup(),
  }
  return own as unknown as PDFPageProxy
}

/**
 * PDFs as one run of pages, for docx-to-epub to cut the tables out of.
 * `trims` are those of each from `pdfTrims`, as pdf.js does not tell where a page is to be cut;
 * `taken` are the pages to take of each in their order, null for an empty one, or all where there is none.
 */
export function pdfSource(documents: PDFDocumentProxy[], trims?: Map<number, number[]>[], taken?: ((number | null)[] | null)[]): PdfSource {
  const pages = documents.flatMap((document, at) => {
    const numbers = taken?.[at] ?? Array.from({ length: document.numPages }, (_, i) => i + 1)
    // An empty page is as large as the one before it, or the next, as the first may be wider than the rest.
    const like = (i: number) => numbers.slice(0, i).findLast(number => number !== null) ?? numbers.find(number => number !== null) ?? 1
    return numbers.map((number, i) => ({ document, number: number ?? like(i), isEmpty: number === null, trims: trims?.[at] }))
  })
  const open = async (number: number) => {
    const page = pages[number - 1]!
    const { PagesMapper } = await loadPdfJs()
    // pdf.js keeps one count of pages for all its documents, that of the last one opened, and refuses the pages past it.
    PagesMapper.instance.pagesNumber = page.document.numPages
    const own = await page.document.getPage(page.number)
    return page.isEmpty ? emptyPage(own) : own
  }
  // What was read may lack letters or colours, which nobody could tell from what the page has.
  const checked = <T>(number: number, result: T): T => {
    if (isPdfIncomplete(pages[number - 1]!.document)) { throw new Error(PDF_FILE_MISSING) }
    return result
  }
  /** The pages known to have nothing that shows through letters alone. */
  const plain = new Set<number>()
  const drawPage = async (number: number, scale: number, without?: Without) => {
    const page = await open(number)
    const viewport = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    if (without) { quiet(canvas.getContext('2d', { alpha: false, willReadFrequently: true })!, without) }
    try {
      const operationsFilter = without && !plain.has(number) ? await lettersFilter(page) : undefined
      // As for print, since the other way waits for frames that a background tab never gets; 0 leaves out comments.
      await page.render({ canvas, viewport, intent: 'print', annotationMode: 0, operationsFilter }).promise
      return checked(number, canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height))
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
      return checked(number, { view: page.view, trim: pages[number - 1]!.trims?.get(page.ref?.num ?? -1), rotate: page.rotate, items: items.filter(item => 'str' in item), ...(pages[number - 1]!.isEmpty && { isMissing: true }) })
    },
    async pictures(number) {
      const [page, { OPS }, { pdfPictures, throughLetters }] = await Promise.all([open(number), loadPdfJs(), import('@likecoin/docx-to-epub')])
      const list = await page.getOperatorList({ annotationMode: 0 })
      if (!throughLetters(list, OPS).size) { plain.add(number) }
      // Before the clean-up below, which lets go of the fonts too.
      const names = new Set(list.fnArray.flatMap((fn, i) => (fn === OPS.setFont ? [String(list.argsArray[i][0])] : [])))
      // The list may be there before the browser has loaded a font.
      const fonts = Object.fromEntries((await Promise.all([...names].map(async (key) => {
        const name = await Promise.race([
          new Promise<unknown>((resolve) => { page.commonObjs.get(key, (font: { name?: unknown } | null) => { resolve(font?.name) }) }),
          new Promise((resolve) => { setTimeout(resolve, FONT_WAIT_MS) }),
        ])
        return typeof name === 'string' ? [[key, name] as const] : []
      }))).flat())
      const found = { ...pdfPictures(list, OPS), fonts }
      // The page's images stay in memory otherwise, a gigabyte over a whole book.
      page.cleanup()
      return checked(number, found)
    },
    render: (number, scale) => draw(number, scale),
    ...(documents.every(factoryOf) && { renderWithout: draw }),
  }
}
