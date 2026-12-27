import type { IdmlBook, NamelessPicture, PageToDescribe, PictureDescription, PictureDescriptions, PictureItem } from '@likecoin/docx-to-epub/idml'
import type { PdfSource } from '@likecoin/docx-to-epub'
import { createGeneration } from '~/utils/docxToEpub'
import type { AskedPage } from '~/utils/inddDescriptions'
import { openPictures, pagesToDescribe, withAsked, withTyped } from '~/utils/inddDescriptions'
import type { JudgeFailure } from '~/utils/inddToEpub'
import { PICTURE_PAGES_MAX, judgePages } from '~/utils/inddToEpub'

/**
 * What the pictures show that nothing in the book tells of, for readers who cannot see them: written by AI only when whoever makes the book says so, or typed by them.
 * `pictures` are those of the last EPUB, and `judged` how many pages were shown to AI before, which count among the same pages.
 */
export function usePictureDescribing(progress: Ref<string>, { wholePdf, pictures, judged, language }: {
  wholePdf: () => Promise<PdfSource | null>
  pictures: ComputedRef<NamelessPicture[]>
  judged: () => number
  language: () => string | undefined
}) {
  const { t: $t } = useI18n()
  const apiFetch = useLikeCoApiFetch()

  const descriptions = shallowRef(new Map<string, PictureDescription>())
  const asked = shallowRef(new Map<number, AskedPage>())
  /** What is typed and not yet in the EPUB, by picture. */
  const drafts = ref<Record<string, string>>({})
  const failure = ref<JudgeFailure | null>(null)
  const isStoppable = ref(false)
  let read: IdmlBook | null = null
  let controller: AbortController | null = null
  const generation = createGeneration()

  function reset(book?: IdmlBook) {
    generation.bump()
    controller?.abort()
    if (isStoppable.value) { progress.value = '' }
    isStoppable.value = false
    read = book ?? null
    descriptions.value = new Map()
    asked.value = new Map()
    drafts.value = {}
    failure.value = null
  }
  onScopeDispose(reset)

  const sent = computed(() => [...asked.value.values()].reduce((sum, page) => sum + page.sent, 0))
  const pagesLeft = computed(() => pagesToDescribe(pictures.value, descriptions.value, asked.value, PICTURE_PAGES_MAX - judged() - sent.value))
  const pending = computed(() => pagesLeft.value.pending)
  const beyond = computed(() => pagesLeft.value.beyond)
  const plain = computed(() => pictures.value.filter(({ description }) => !description))
  /** The pictures the pages to send are for. */
  const wanted = computed(() => openPictures(pictures.value, descriptions.value, asked.value).filter(({ number }) => pending.value.includes(number)))
  const unanswered = computed(() => pending.value.filter(number => asked.value.get(number)?.state === 'unanswered'))
  /** Those asked about for nothing, which are not to be asked about again. */
  const untold = computed(() => plain.value.filter(({ id, number }) => {
    const page = asked.value.get(number)
    return !descriptions.value.has(id) && page && page.state !== 'unanswered' && page.ids.has(id)
  }))
  const written = computed(() => pictures.value.filter(({ id, description }) => description && !descriptions.value.get(id)?.isByUser))
  const isDirty = computed(() => pictures.value.some(({ id, description }) => drafts.value[id] !== undefined && drafts.value[id].trim() !== description))
  /** Whether there are descriptions that the last EPUB was made without. */
  const isUnbuilt = computed(() => pictures.value.some(({ id, description }) => (descriptions.value.get(id)?.text ?? description) !== description))

  /** Asks about the pages left; what is said goes into the next EPUB. */
  async function run() {
    const book = read
    const numbers = pending.value
    const own = wanted.value
    if (!book || !numbers.length) { return }
    const isCurrent = generation.start()
    controller = new AbortController()
    const { signal } = controller
    const total = numbers.length
    failure.value = null
    isStoppable.value = true
    progress.value = $t('indd_to_epub.progress_describe', { current: 1, total })
    try {
      const { descriptionsIn, pageToDescribe } = await import('@likecoin/docx-to-epub/idml')
      const pdf = await wholePdf()
      if (!pdf || !isCurrent()) { return }
      const stopped = await judgePages<PageToDescribe, PictureItem>(numbers, {
        prepare: async (number) => {
          const page = await pageToDescribe({ book, pdf, number, pictures: own })
          return page && { page, items: page.items, image: page.image }
        },
        ask: ({ image, items }, askSignal) => apiFetch<PictureDescriptions>('/likernft/book/indd/descriptions', {
          method: 'POST', body: { image: Buffer.from(image).toString('base64'), items }, signal: askSignal,
        }),
        signal,
        isEachTold: false,
        onAnswer: (number, answer, done) => {
          if (!isCurrent()) { return }
          if (answer) {
            asked.value = withAsked(asked.value, number, Object.values(answer.page.ids), answer.reply !== null ? 'settled' : answer.isRefused ? 'refused' : 'unanswered')
            const said = descriptionsIn(answer.page, answer.reply, language())
            // What was typed meanwhile stands.
            descriptions.value = new Map([...[...said].map(([id, text]) => [id, { text }] as const), ...descriptions.value])
          }
          if (!signal.aborted) { progress.value = $t('indd_to_epub.progress_describe', { current: Math.min(done + 1, total), total }) }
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
    pictures, plain, wanted, pending, beyond, unanswered, untold, written, sent, failure, isStoppable, descriptions, drafts, isDirty, isUnbuilt,
    reset, run,
    stop: () => { controller?.abort() },
    /** Takes what was typed into the descriptions, for the next EPUB. */
    applyDrafts: () => {
      descriptions.value = withTyped(descriptions.value, pictures.value, drafts.value)
      drafts.value = {}
    },
  }
}
