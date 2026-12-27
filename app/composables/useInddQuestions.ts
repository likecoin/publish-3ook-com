import type { BookMeta } from '@likecoin/docx-to-epub'
import type { IdmlBook, Level } from '@likecoin/docx-to-epub/idml'
import { roleOfLevel } from '~/utils/docxToEpub'
import type { NavLevel } from '~/utils/inddQuestions'
import { contentsTeller, hasAuthors, isNavLevelUnsure, isOfVersions, isSameTitle, levelOfMost, navLevelWithin, outlineOfParts, printedLevelNow, suggestNavLevel, titlesToMove } from '~/utils/inddQuestions'

/**
 * What is asked of a book as a whole before its titles are looked over, each with an answer from its files.
 * An answer given by hand stands until other files are read.
 */
export function useInddQuestions(book: Ref<IdmlBook | null>, meta: Ref<BookMeta>, headings: ReturnType<typeof useHeadingReview>) {
  const navChoice = ref<NavLevel | null>(null)
  watch(book, () => { navChoice.value = null }, { flush: 'sync' })

  const rowOf = computed(() => new Map(headings.rows.value.map(row => [row.index, row])))
  const isListed = computed(() => {
    const { infos = [], contents = [] } = book.value ?? {}
    return contentsTeller([...contents].map(at => infos[at]?.text ?? ''))
  })
  /** The titles set alike, with the level they have now and how many of them the printed contents has. */
  const groups = computed(() => (book.value?.titleGroups ?? []).flatMap(({ id, level: given, own }) => {
    const rows = own.flatMap(at => rowOf.value.get(at) ?? [])
    const titles = titlesToMove(rows)
    if (!titles.length) { return [] }
    return [{ id, given, level: levelOfMost(rows), titles, count: titles.length, listed: titles.filter(({ text }) => isListed.value(text)).length }]
  }))
  function setGroupLevel(id: number, level: Level | 0) {
    const titles = groups.value.find(group => group.id === id)?.titles ?? []
    headings.setRoles(titles.map(({ index }) => index), level ? roleOfLevel(level) : 'body')
  }

  /** The parts of the book with their chapters, none for one that has only chapters. */
  const parts = computed(() => book.value?.parts.length ? outlineOfParts(headings.rows.value) : [])
  const partsGiven = computed(() => new Set(book.value?.parts.map(({ own }) => own)))
  /** The page of the PDF a title is on, null where it was not found. */
  const pageOf = (index: number) => {
    const page = book.value?.paragraphs[index]?.place?.page
    return page === undefined ? null : page + 1
  }

  /** How deep the printed list of contents goes, null where there is none to go by. */
  const printedLevel = computed(() => printedLevelNow(book.value?.contentsLevel ?? null, groups.value))
  const navLevel = computed({
    get: () => navLevelWithin(navChoice.value ?? suggestNavLevel(printedLevel.value), headings.levels.value),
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

  /** Whether the levels are told only by how the titles are set. */
  const areLevelsUnsure = computed(() => !printedLevel.value && new Set(groups.value.map(({ given }) => given)).size > 1)

  /** Whether any answer is in doubt, without which none is asked. */
  const isAnyUnsure = computed(() => named.value.some(({ isSame }) => !isSame) || !!versions.value.length || isNavUnsure.value || areLevelsUnsure.value)

  return { groups, setGroupLevel, areLevelsUnsure, parts, partsGiven, pageOf, printedLevel, navLevel, isNavUnsure, named, versions, isAnyUnsure }
}
