import type { IdmlBook, NamelessPicture, PageToDescribe, PictureDescription, PictureItem } from '@likecoin/docx-to-epub/idml'
import type { PdfSource } from '@likecoin/docx-to-epub'
import type { AskedPage, CaptionedPicture } from '~/utils/inddDescriptions'
import { isAskedFor, openPictures, pagesToDescribe, saidOf, withAsked, withTyped } from '~/utils/inddDescriptions'
import { PICTURE_PAGES_MAX } from '~/utils/inddToEpub'

/**
 * What the pictures show that nothing in the book tells of, for readers who cannot see them: written by AI only when whoever makes the book says so, or typed by them.
 * `pictures` are those of the last EPUB, and `judged` how many pages were shown to AI before, which count among the same pages.
 */
export function usePictureDescribing(progress: Ref<string>, { wholePdf, pictures, captioned = computed(() => []), judged, language, load = () => import('@likecoin/docx-to-epub/idml') }: {
  wholePdf: () => Promise<PdfSource | null>
  pictures: ComputedRef<NamelessPicture[]>
  /** Those with a caption, which AI is never asked about. */
  captioned?: ComputedRef<CaptionedPicture[]>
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
  /** The descriptions the last EPUB was made with. */
  const built = shallowRef(descriptions.value)
  let read: IdmlBook | null = null

  function reset(book?: IdmlBook) {
    cancel()
    read = book ?? null
    descriptions.value = new Map()
    built.value = descriptions.value
    asked.value = new Map()
    drafts.value = {}
  }
  onScopeDispose(reset)
  // What AI wrote is in the language the book had, and is asked for anew in another, which counts again.
  watch(language, () => {
    const own = [...descriptions.value].filter(([, { isByUser }]) => isByUser)
    if (own.length < descriptions.value.size) { descriptions.value = new Map(own) }
    asked.value = new Map([...asked.value].map(([number, page]) => [number, { ...page, ids: new Set<string>() }]))
  }, { flush: 'sync' })

  const sent = computed(() => [...asked.value.values()].reduce((sum, page) => sum + page.sent, 0))
  const pagesLeft = computed(() => pagesToDescribe(pictures.value, descriptions.value, asked.value, PICTURE_PAGES_MAX - judged() - sent.value))
  const pending = computed(() => pagesLeft.value.pending)
  const beyond = computed(() => pagesLeft.value.beyond)
  const plain = computed(() => pictures.value.filter(({ description }) => !description))
  const unanswered = computed(() => pending.value.filter(number => asked.value.get(number)?.state === 'unanswered'))
  /** Those asked about for nothing, which are not to be asked about again. */
  const untold = computed(() => plain.value.filter(one => !descriptions.value.has(one.id) && isAskedFor(asked.value, one)))
  const written = computed(() => pictures.value.filter(({ id, description }) => description && !descriptions.value.get(id)?.isByUser))
  const isDirty = computed(() => pictures.value.some(one => drafts.value[one.id] !== undefined && drafts.value[one.id]!.trim() !== saidOf(one, descriptions.value)))
  /** Whether there are descriptions that the last EPUB was made without. */
  const isUnbuilt = computed(() => descriptions.value !== built.value)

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
        // Those that cannot be seen on the page are not to be asked about again either.
        const ids = open.filter(one => one.number === number).map(({ id }) => id)
        if (!answer) {
          asked.value = withAsked(asked.value, number, ids, 'settled', false)
          return
        }
        asked.value = withAsked(asked.value, number, ids, answer.reply !== null ? 'settled' : answer.isRefused ? 'refused' : 'unanswered')
        const said = converter.descriptionsIn(answer.page, answer.reply, language())
        // What was typed meanwhile stands.
        if (said.size) { descriptions.value = new Map([...[...said].map(([id, text]) => [id, { text }] as const), ...descriptions.value]) }
      },
    })
  }

  return {
    pictures, captioned, plain, pending, beyond, unanswered, untold, written, sent, failure, isStoppable, descriptions, drafts, isDirty, isUnbuilt,
    reset, run, stop,
    /** Tells which descriptions the EPUB now there was made with. */
    markBuilt: (own: typeof descriptions.value) => { built.value = own },
    /** What a picture is to be described as, with what is being typed. */
    textOf: (one: NamelessPicture) => drafts.value[one.id] ?? saidOf(one, descriptions.value),
    /** Keeps what is typed, but not where it comes back to what was there, which AI may yet write. */
    type: (one: NamelessPicture, text: string) => {
      const { [one.id]: _, ...others } = drafts.value
      drafts.value = text.trim() === saidOf(one, descriptions.value) ? others : { ...others, [one.id]: text }
    },
    /** Takes what was typed into the descriptions, for the next EPUB. */
    applyDrafts: () => {
      descriptions.value = withTyped(descriptions.value, pictures.value, drafts.value)
      drafts.value = {}
    },
  }
}
