import type { IdmlBook, JudgedPage, PageCandidates, PictureItem, PictureJudgement } from '@likecoin/docx-to-epub/idml'
import type { PdfSource } from '@likecoin/docx-to-epub'
import { createGeneration } from '~/utils/docxToEpub'
import type { JudgeFailure, PageReply } from '~/utils/inddToEpub'
import { PICTURE_PAGES_MAX, judgePages } from '~/utils/inddToEpub'

/**
 * The pages whose pictures the build cannot tell by itself, shown to AI only when whoever makes the book says so.
 * `wholePdf` gives the PDFs of the book as one, or null once they are closed.
 */
export function usePictureJudging(progress: Ref<string>, wholePdf: () => Promise<PdfSource | null>) {
  const { t: $t } = useI18n()
  const apiFetch = useLikeCoApiFetch()

  const pages = shallowRef<number[]>([])
  // By page: what AI made of it, or null where nothing on it was in question after all.
  const answers = shallowRef(new Map<number, (JudgedPage & PageReply) | null>())
  // Asked is so whatever came of it, so that AI that is down holds nobody up.
  const choice = ref<'asked' | 'skipped' | null>(null)
  const isSkipped = computed(() => choice.value === 'skipped')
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
    choice.value = null
    failure.value = null
    if (!book) { return }
    const { pagesToJudge } = await import('@likecoin/docx-to-epub/idml')
    if (isCurrent()) { pages.value = pagesToJudge(book) }
  }
  onScopeDispose(reset)

  /** Settled is by AI, or for want of a question. Undefined for a page not shown yet. */
  const stateOf = (number: number) => {
    const answer = answers.value.get(number)
    if (answer === undefined) { return undefined }
    if (answer?.reply !== null) { return 'settled' }
    return answer.isRefused ? 'refused' : 'unanswered'
  }
  /** The pages that may still be sent, those past the most for a book being left out. */
  const pending = computed(() => pages.value.slice(0, PICTURE_PAGES_MAX).filter(number => [undefined, 'unanswered'].includes(stateOf(number))))
  /** The pages past that most, by number. */
  const beyond = computed(() => pages.value.slice(PICTURE_PAGES_MAX).sort((a, b) => a - b))
  const answered = computed(() => pages.value.filter(number => stateOf(number) === 'settled').length)
  const unanswered = computed(() => pages.value.filter(number => stateOf(number) === 'unanswered').sort((a, b) => a - b))
  const refused = computed(() => pages.value.filter(number => stateOf(number) === 'refused').sort((a, b) => a - b))
  /** Neither shown to AI nor passed over yet, which is for whoever makes the book to say. */
  const isUndecided = computed(() => !!pending.value.length && !choice.value)
  const judged = computed(() => [...answers.value.values()].filter(one => one !== null))

  async function run() {
    const book = read
    const numbers = pending.value
    if (!book || !numbers.length) { return }
    const isCurrent = generation.start()
    controller = new AbortController()
    const { signal } = controller
    const total = numbers.length
    choice.value = 'asked'
    failure.value = null
    isStoppable.value = true
    progress.value = $t('indd_to_epub.progress_judge', { current: 1, total })
    try {
      const { pageToJudge } = await import('@likecoin/docx-to-epub/idml')
      const pdf = await wholePdf()
      if (!pdf || !isCurrent()) { return }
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
    pages, pending, beyond, unanswered, refused, answered, judged, isSkipped, isUndecided, failure, isStoppable,
    reset, run,
    skip: () => { choice.value = 'skipped' },
    stop: () => { controller?.abort() },
  }
}
