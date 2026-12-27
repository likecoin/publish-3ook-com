import type { BookMeta } from '@likecoin/docx-to-epub'
import type { IdmlBook } from '@likecoin/docx-to-epub/idml'
import type { NavLevel } from '~/utils/inddQuestions'
import { hasAuthors, isNavLevelUnsure, isOfVersions, isSameTitle, suggestNavLevel } from '~/utils/inddQuestions'

/**
 * What is asked of a book as a whole before its titles are looked over, each with an answer from its files.
 * An answer given by hand stands until other files are read.
 */
export function useInddQuestions(book: Ref<IdmlBook | null>, meta: Ref<BookMeta>, headings: ReturnType<typeof useHeadingReview>) {
  const navChoice = ref<NavLevel | null>(null)
  watch(book, () => { navChoice.value = null }, { flush: 'sync' })

  /** How deep the printed list of contents goes, null where there is none to go by. */
  const printedLevel = computed(() => book.value?.contentsLevel ?? null)
  // No deeper than the titles there are.
  const navLevel = computed({
    get: () => Math.min(navChoice.value ?? suggestNavLevel(printedLevel.value), headings.levels.value.at(-1) ?? 1) as NavLevel,
    set: (level: NavLevel) => { navChoice.value = level },
  })
  const isNavUnsure = computed(() => navChoice.value === null && isNavLevelUnsure(printedLevel.value, headings.levels.value))

  /** What the imprint has, and whether what was typed goes by it. */
  const named = computed(() => {
    const { title, author } = book.value?.named ?? {}
    return [
      ...(title ? [{ key: 'title' as const, printed: title, isSame: isSameTitle(meta.value.title, title) }] : []),
      ...(author ? [{ key: 'author' as const, printed: author, isSame: hasAuthors(meta.value.author, author) }] : []),
    ]
  })
  const versions = computed(() => book.value?.report.filter(isOfVersions) ?? [])

  /** Whether any answer is in doubt, without which none is asked. */
  const isAnyUnsure = computed(() => named.value.some(({ isSame }) => !isSame) || !!versions.value.length || isNavUnsure.value)

  return { printedLevel, navLevel, isNavUnsure, named, versions, isAnyUnsure }
}
