import type { IdmlBook, NamelessPicture, PageToDescribe, PictureDescription, PictureItem } from '@likecoin/docx-to-epub/idml'
import type { PdfSource } from '@likecoin/docx-to-epub'
import type { AskedPage } from '~/utils/inddDescriptions'
import { isAskedFor, openPictures, pagesToDescribe, withAsked, withTyped } from '~/utils/inddDescriptions'
import { PICTURE_PAGES_MAX } from '~/utils/inddToEpub'

/**
 * What the pictures show that nothing in the book tells of, for readers who cannot see them: written by AI only when whoever makes the book says so, or typed by them.
 * `pictures` are those of the last EPUB, and `judged` how many pages were shown to AI before, which count among the same pages.
 */
export function usePictureDescribing(progress: Ref<string>, { wholePdf, pictures, judged, language, load = () => import('@likecoin/docx-to-epub/idml') }: {
  wholePdf: () => Promise<PdfSource | null>
  pictures: ComputedRef<NamelessPicture[]>
  judged: () => number
  language: () => string | undefined
  load?: () => Promise<Pick<typeof import('@likecoin/docx-to-epub/idml'), 'descriptionsIn' | 'pageToDescribe'>>
}) {
  const { t: $t } = useI18n()
  const { failure, isStoppable, cancel, run: ask, stop } = usePageAsking(progress, wholePdf)

  const descriptions = shallowRef(new Map<string, PictureDescription>())
  const asked = shallowRef(new Map<number, AskedPage>())
  /** What is typed and not yet in the EPUB, by picture. */
  const drafts = ref<Record<string, string>>({})
  let read: IdmlBook | null = null

  function reset(book?: IdmlBook) {
    cancel()
    read = book ?? null
    descriptions.value = new Map()
    asked.value = new Map()
    drafts.value = {}
  }
  onScopeDispose(reset)

  const sent = computed(() => [...asked.value.values()].reduce((sum, page) => sum + page.sent, 0))
  const pagesLeft = computed(() => pagesToDescribe(pictures.value, descriptions.value, asked.value, PICTURE_PAGES_MAX - judged() - sent.value))
  const pending = computed(() => pagesLeft.value.pending)
  const beyond = computed(() => pagesLeft.value.beyond)
  const plain = computed(() => pictures.value.filter(({ description }) => !description))
  const unanswered = computed(() => pending.value.filter(number => asked.value.get(number)?.state === 'unanswered'))
  /** Those asked about for nothing, which are not to be asked about again. */
  const untold = computed(() => plain.value.filter(one => !descriptions.value.has(one.id) && isAskedFor(asked.value, one)))
  const written = computed(() => pictures.value.filter(({ id, description }) => description && !descriptions.value.get(id)?.isByUser))
  const isDirty = computed(() => pictures.value.some(({ id, description }) => drafts.value[id] !== undefined && drafts.value[id].trim() !== description))
  /** Whether there are descriptions that the last EPUB was made without. */
  const isUnbuilt = computed(() => pictures.value.some(({ id, description }) => (descriptions.value.get(id)?.text ?? description) !== description))

  /** Asks about the pages left; what is said goes into the next EPUB. */
  async function run() {
    const book = read
    if (!book || !pending.value.length) { return }
    const open = openPictures(pictures.value, descriptions.value, asked.value)
    // Loaded within the run, for the buttons never to look idle.
    let converter: Awaited<ReturnType<typeof load>>
    await ask<PageToDescribe, PictureItem>(pending.value, {
      path: '/likernft/book/indd/descriptions',
      message: page => $t('indd_to_epub.progress_describe', page),
      prepare: async (pdf, number) => {
        converter = await load()
        const page = await converter.pageToDescribe({ book, pdf, number, pictures: open })
        return page && { page, items: page.items, image: page.image }
      },
      isEachTold: false,
      onAnswer: (number, answer) => {
        if (!answer) { return }
        asked.value = withAsked(asked.value, number, Object.values(answer.page.ids), answer.reply !== null ? 'settled' : answer.isRefused ? 'refused' : 'unanswered')
        const said = converter.descriptionsIn(answer.page, answer.reply, language())
        // What was typed meanwhile stands.
        descriptions.value = new Map([...[...said].map(([id, text]) => [id, { text }] as const), ...descriptions.value])
      },
    })
  }

  return {
    pictures, plain, pending, beyond, unanswered, untold, written, sent, failure, isStoppable, descriptions, drafts, isDirty, isUnbuilt,
    reset, run, stop,
    /** Takes what was typed into the descriptions, for the next EPUB. */
    applyDrafts: () => {
      descriptions.value = withTyped(descriptions.value, pictures.value, drafts.value)
      drafts.value = {}
    },
  }
}
