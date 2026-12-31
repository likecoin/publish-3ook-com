import type { PdfSource } from '@likecoin/docx-to-epub'

/** Lets the page paint and take clicks; a timer would be slowed down in a background tab. */
export function nextTurn(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      port1.close()
      resolve()
    }
    port2.postMessage(null)
  })
}

interface Waiting { isUrgent: () => boolean, start: () => Promise<void> }

/** Runs one task at a time, as a page takes much memory; those in waiting go in turn, the urgent first. */
export function createPdfQueue() {
  const waiting: Waiting[] = []
  let isRunning = false
  async function work() {
    if (isRunning) { return }
    isRunning = true
    while (waiting.length) {
      // Asked anew each time, as what was begun in the background may be waited for since.
      const at = Math.max(0, waiting.findIndex(one => one.isUrgent()))
      await waiting.splice(at, 1)[0]!.start()
      await nextTurn()
    }
    isRunning = false
  }
  return <T>(task: () => Promise<T>, isUrgent: () => boolean = () => true) => new Promise<T>((resolve, reject) => {
    waiting.push({ isUrgent, start: () => task().then(resolve, reject) })
    void work()
  })
}
export type PdfQueue = ReturnType<typeof createPdfQueue>

interface GuardOptions {
  queue?: PdfQueue
  isUrgent?: () => boolean
  /** Once aborted, no page is read or drawn any more, which is what stops the converter. */
  signal?: AbortSignal
}

/** A PDF whose pages are read and drawn in turn, until it is stopped. */
export function guardedPdf(source: PdfSource, { queue, isUrgent, signal }: GuardOptions): PdfSource {
  const guarded = <Args extends unknown[], T>(make: (...args: Args) => Promise<T>) => async (...args: Args): Promise<T> => {
    const task = async () => {
      signal?.throwIfAborted()
      return make(...args)
    }
    if (queue) { return queue(task, isUrgent) }
    const made = await task()
    await nextTurn()
    return made
  }
  return {
    numPages: source.numPages,
    page: guarded(source.page.bind(source)),
    render: guarded(source.render.bind(source)),
    ...(source.pictures && { pictures: guarded(source.pictures.bind(source)) }),
    ...(source.renderWithout && { renderWithout: guarded(source.renderWithout.bind(source)) }),
  }
}
