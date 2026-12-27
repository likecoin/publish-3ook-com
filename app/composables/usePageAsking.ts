import type { PdfSource } from '@likecoin/docx-to-epub'
import { createGeneration } from '~/utils/docxToEpub'
import type { JudgeFailure, JudgePagesOptions } from '~/utils/inddToEpub'
import { judgePages } from '~/utils/inddToEpub'

/** A run that shows pages of a book to AI, which can be stopped, and of which only the last counts. */
export function usePageAsking(progress: Ref<string>, wholePdf: () => Promise<PdfSource | null>) {
  const { t: $t } = useI18n()
  const apiFetch = useLikeCoApiFetch()
  const failure = ref<JudgeFailure | null>(null)
  const isStoppable = ref(false)
  let controller: AbortController | null = null
  const generation = createGeneration()

  /** Ends a run under way, which is of another book from here on, so it no longer clears up after itself. */
  function cancel() {
    generation.bump()
    controller?.abort()
    if (isStoppable.value) { progress.value = '' }
    isStoppable.value = false
    failure.value = null
    return generation.start()
  }

  async function run<Page, Item>(numbers: number[], { path, message, prepare, onAnswer, isEachTold }: {
    path: string
    /** The words for the page it is at. */
    message: (page: { current: number, total: number }) => string
    prepare: (pdf: PdfSource, number: number) => ReturnType<JudgePagesOptions<Page, Item>['prepare']>
    onAnswer: (...answer: Parameters<JudgePagesOptions<Page, Item>['onAnswer']>) => void
  } & Pick<JudgePagesOptions<Page, Item>, 'isEachTold'>) {
    const isCurrent = generation.start()
    controller = new AbortController()
    const { signal } = controller
    const total = numbers.length
    failure.value = null
    isStoppable.value = true
    progress.value = message({ current: 1, total })
    try {
      const pdf = await wholePdf()
      if (!pdf || !isCurrent()) { return }
      const stopped = await judgePages<Page, Item>(numbers, {
        prepare: number => prepare(pdf, number),
        ask: ({ image, items }, askSignal) => apiFetch(path, {
          method: 'POST', body: { image: Buffer.from(image).toString('base64'), items }, signal: askSignal,
        }),
        signal,
        isEachTold,
        onAnswer: (number, answer, done) => {
          if (!isCurrent()) { return }
          onAnswer(number, answer, done)
          if (!signal.aborted) { progress.value = message({ current: Math.min(done + 1, total), total }) }
        },
        onRateLimit: (s) => { progress.value = $t('docx_to_epub.progress_rate_limited', { s }) },
      })
      if (isCurrent()) { failure.value = stopped }
    }
    finally {
      if (isCurrent()) {
        isStoppable.value = false
        progress.value = ''
      }
    }
  }

  return { failure, isStoppable, cancel, run, stop: () => { controller?.abort() } }
}
