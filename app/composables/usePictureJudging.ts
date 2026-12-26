import type { IdmlBook, JudgedPage, PageCandidates, PictureItem, PictureJudgement } from '@likecoin/docx-to-epub/idml'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { createGeneration } from '~/utils/docxToEpub'
import type { JudgeFailure } from '~/utils/inddToEpub'
import { PICTURE_PAGES_MAX, judgePages } from '~/utils/inddToEpub'
import { pdfSource } from '~/utils/pdf'

/**
 * The pages whose pictures the build cannot tell by itself, shown to AI only when whoever makes the book says so.
 * `wholePdfs` gives the PDFs of the book, or null once they are closed.
 */
export function usePictureJudging(progress: Ref<string>, wholePdfs: () => Promise<PDFDocumentProxy[] | null>) {
  const { t: $t } = useI18n()
  const apiFetch = useLikeCoApiFetch()

  const pages = shallowRef<number[]>([])
  // By page: what AI made of it, or null where nothing on it was in question after all.
  const answers = shallowRef(new Map<number, JudgedPage | null>())
  const isSkipped = ref(false)
  const failure = ref<JudgeFailure | null>(null)
  let read: IdmlBook | null = null
  let controller: AbortController | null = null
  const isStoppable = ref(false)
  const generation = createGeneration()

  async function reset(book?: IdmlBook) {
    // A run under way is of another book from here on, so it no longer clears up after itself.
    generation.bump()
    controller?.abort()
    if (isStoppable.value) { progress.value = '' }
    isStoppable.value = false
    const isCurrent = generation.start()
    read = book ?? null
    pages.value = []
    answers.value = new Map()
    isSkipped.value = false
    failure.value = null
    if (!book) { return }
    const { pagesToJudge } = await import('@likecoin/docx-to-epub/idml')
    if (isCurrent()) { pages.value = pagesToJudge(book) }
  }
  onScopeDispose(reset)

  /** By AI, or for want of a question. */
  const isSettled = (number: number) => {
    const answer = answers.value.get(number)
    return answer !== undefined && answer?.reply !== null
  }
  /** The pages that may still be sent, those past the most for a book being left out. */
  const pending = computed(() => pages.value.slice(0, PICTURE_PAGES_MAX).filter(number => !isSettled(number)))
  /** The pages past that most, by number. */
  const beyond = computed(() => pages.value.slice(PICTURE_PAGES_MAX).sort((a, b) => a - b))
  const answered = computed(() => pages.value.filter(isSettled).length)
  const unanswered = computed(() => pages.value.filter(number => answers.value.get(number)?.reply === null).sort((a, b) => a - b))
  const judged = computed(() => [...answers.value.values()].filter(one => one !== null))

  async function run() {
    const book = read
    const numbers = pending.value
    if (!book || !numbers.length) { return }
    const isCurrent = generation.start()
    controller = new AbortController()
    const { signal } = controller
    const total = numbers.length
    isSkipped.value = false
    failure.value = null
    isStoppable.value = true
    progress.value = $t('indd_to_epub.progress_judge', { current: 1, total })
    try {
      const { pageToJudge } = await import('@likecoin/docx-to-epub/idml')
      const documents = await wholePdfs()
      if (!documents || !isCurrent()) { return }
      const pdf = pdfSource(documents)
      const stopped = await judgePages<PageCandidates, PictureItem>(numbers, {
        prepare: number => pageToJudge({ book, pdf, number }),
        ask: ({ image, items }, askSignal) => apiFetch<PictureJudgement>('/likernft/book/indd/pictures', {
          method: 'POST', body: { image: Buffer.from(image).toString('base64'), items }, signal: askSignal,
        }),
        signal,
        onAnswer: (number, answer, done) => {
          if (!isCurrent()) { return }
          answers.value = new Map(answers.value).set(number, answer)
          if (!signal.aborted) { progress.value = $t('indd_to_epub.progress_judge', { current: Math.min(done + 1, total), total }) }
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

  return {
    pages, pending, beyond, unanswered, answered, judged, isSkipped, failure, isStoppable,
    reset, run,
    skip: () => { isSkipped.value = true },
    stop: () => { controller?.abort() },
  }
}
