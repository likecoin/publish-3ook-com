import type { IdmlBook, JudgedPage, PageCandidates, PictureItem } from '@likecoin/docx-to-epub/idml'
import type { PdfSource } from '@likecoin/docx-to-epub'
import type { PageReply } from '~/utils/inddToEpub'
import { PICTURE_PAGES_MAX } from '~/utils/inddToEpub'

/**
 * The pages whose pictures the build cannot tell by itself, shown to AI only when whoever makes the book says so.
 * `wholePdf` gives the PDFs of the book as one, or null once they are closed, and `sentElsewhere` how many pages were shown to AI for something else, which count among the same pages.
 */
export function usePictureJudging(progress: Ref<string>, wholePdf: () => Promise<PdfSource | null>, sentElsewhere: () => number = () => 0, load: () => Promise<Pick<typeof import('@likecoin/docx-to-epub/idml'), 'pageToJudge' | 'pagesToJudge'>> = () => import('@likecoin/docx-to-epub/idml')) {
  const { t: $t } = useI18n()
  const { failure, isStoppable, cancel, run: ask, stop } = usePageAsking(progress, wholePdf)

  const pages = shallowRef<number[]>([])
  // By page: what AI made of it, or null where nothing on it was in question after all.
  const answers = shallowRef(new Map<number, (JudgedPage & PageReply) | null>())
  const isSkipped = ref(false)
  let read: IdmlBook | null = null

  async function reset(book?: IdmlBook) {
    const isCurrent = cancel()
    read = book ?? null
    pages.value = []
    answers.value = new Map()
    isSkipped.value = false
    if (!book) { return }
    const { pagesToJudge } = await load()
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
  const sent = computed(() => [...answers.value.values()].filter(answer => answer && !answer.isUnsent).length)
  /** Those not sent yet, for which there has to be room, among them any that a run ended before. */
  const fresh = computed(() => pages.value.filter(number => !answers.value.has(number) || answers.value.get(number)?.isUnsent))
  const room = computed(() => Math.max(0, PICTURE_PAGES_MAX - sentElsewhere() - sent.value))
  /** The pages that may still be sent, those past the most for a book being left out. */
  const pending = computed(() => pages.value.filter(number => stateOf(number) === 'unanswered' && !answers.value.get(number)?.isUnsent).concat(fresh.value.slice(0, room.value)))
  /** The pages past that most, by number. */
  const beyond = computed(() => fresh.value.slice(room.value).sort((a, b) => a - b))
  const answered = computed(() => pages.value.filter(number => stateOf(number) === 'settled').length)
  const unanswered = computed(() => pages.value.filter(number => stateOf(number) === 'unanswered').sort((a, b) => a - b))
  const refused = computed(() => pages.value.filter(number => stateOf(number) === 'refused').sort((a, b) => a - b))
  const judged = computed(() => [...answers.value.values()].filter(one => one !== null))

  async function run() {
    const book = read
    if (!book || !pending.value.length) { return }
    isSkipped.value = false
    await ask<PageCandidates, PictureItem>(pending.value, {
      path: '/likernft/book/indd/pictures',
      message: page => $t('indd_to_epub.progress_judge', page),
      // Loaded within the run, for the buttons never to look idle.
      prepare: async (pdf, number) => (await load()).pageToJudge({ book, pdf, number }),
      onAnswer: (number, answer) => {
        const before = answers.value.get(number)
        // One sent in an earlier run stays counted.
        if (answer?.isUnsent && before && !before.isUnsent) { return }
        answers.value = new Map(answers.value).set(number, answer)
      },
    })
  }

  return {
    pages, pending, beyond, sent, unanswered, refused, answered, judged, isSkipped, failure, isStoppable,
    reset, run,
    skip: () => { isSkipped.value = true },
    stop,
  }
}
