import type { BookMeta } from '@likecoin/docx-to-epub'
import type { IdmlBook, JacketKind, Level } from '@likecoin/docx-to-epub/idml'
import { roleOfLevel } from '~/utils/docxToEpub'
import type { PagesOfFiles } from '~/utils/inddFiles'
import { nameFilePages } from '~/utils/inddFiles'
import type { NavLevel } from '~/utils/inddQuestions'
import { hasAuthors, isNavLevelUnsure, isOfVersions, isPublisherOf, isTitleOf, isTitlePrinted, levelNotes, levelOfMost, navLevelWithin, outlineOfParts, partLines, suggestNavLevel, titleTextsOf, titlesToMove, withFound } from '~/utils/inddQuestions'

/** A date that lacks the day, as 2026-12, cannot be put in the field as it is. */
const FULL_DATE = '2026-12-31'.length

/**
 * What is asked of a book as a whole before its titles are looked over, each with an answer from its files.
 * An answer given by hand stands until other files are read.
 */
export function useInddQuestions(book: Ref<IdmlBook | null>, meta: Ref<BookMeta>, headings: ReturnType<typeof useHeadingReview>, places: Ref<PagesOfFiles>) {
  const { t: $t } = useI18n()
  const navChoice = ref<{ level: NavLevel, isDeeper: boolean } | null>(null)
  /** The texts of the jacket that go in, by what each was said to be, null until it is. */
  const jacketChosen = shallowRef<Record<string, JacketKind | null>>({})
  const jacket = computed(() => Object.fromEntries(Object.entries(jacketChosen.value).filter((one): one is [string, JacketKind] => !!one[1])))
  const jacketTexts = computed(() => book.value?.jacket ?? [])
  const jacketUnsaid = computed(() => jacketTexts.value.filter(({ id }) => jacketChosen.value[id] === null))
  /** The publisher that was filled in from an imprint, to go when that of another book is read. */
  const filled = ref('')

  const rowOf = computed(() => new Map(headings.rows.value.map(row => [row.index, row])))
  /** The titles of each group that was made text, for them to come back together. */
  const dropped = shallowRef(new Map<number, ReadonlySet<number>>())
  /** The titles set alike as the book has them, with those that AI or the chapter numbers told. */
  const alike = computed(() => {
    if (!book.value) { return [] }
    const { titleGroups, infos } = book.value
    const isTitle = (index: number) => rowOf.value.get(index)?.checked || [...dropped.value.values()].some(own => own.has(index))
    // By the levels they were found with, as those chosen since would put them in other groups.
    return withFound(titleGroups, headings.listed.value.filter(({ index }) => isTitle(index)), infos)
  })
  /** Each group with the level it has now and how many of its titles the printed contents has. */
  const groups = computed(() => alike.value.flatMap(({ id, level: given, own, isSection, isSigned, isInferred }) => {
    const rows = own.flatMap(at => rowOf.value.get(at) ?? [])
    const titles = titlesToMove(rows, dropped.value.get(id))
    if (!titles.length) { return [] }
    return [{ id, given, isSection, isSigned, isInferred, level: levelOfMost(rows), titles, listed: titles.filter(({ index }) => book.value!.listed.has(index)).length }]
  }))
  function setGroupLevel(id: number, level: Level | 0) {
    const own = groups.value.find(group => group.id === id)?.titles.map(({ index }) => index) ?? []
    if (!level) { dropped.value = new Map(dropped.value).set(id, new Set(own)) }
    headings.setRoles(own, level ? roleOfLevel(level) : 'body')
  }
  watch(book, (own) => {
    if (own && (!meta.value.publisher?.trim() || meta.value.publisher === filled.value)) {
      filled.value = own.named.publisher ?? ''
      meta.value.publisher = filled.value
    }
    navChoice.value = null
    jacketChosen.value = {}
    dropped.value = new Map()
  }, { flush: 'sync' })
  const notesOf = (group: typeof groups.value[number]) => levelNotes(group, groups.value)

  /** The parts of the book with their chapters, none for one that has only chapters. */
  const parts = computed(() => {
    const given = book.value?.parts ?? []
    return given.length ? partLines(outlineOfParts(headings.main.value), new Set(given.map(({ own }) => own))) : []
  })
  /** The page of the PDF a title is on, null where it was not found. */
  const pageNameOf = (index: number) => {
    const page = book.value?.paragraphs[index]?.place?.page
    return page === undefined ? null : nameFilePages($t('indd_to_epub.files_page', { page: page + 1 }), places.value)
  }

  /** How deep the printed list of contents goes, null where there is none to go by. */
  const printedLevel = computed(() => book.value?.contentsLevel ?? null)
  /** How deep the contents of the EPUB go unless someone chooses. */
  const usualNavLevel = computed(() => navLevelWithin(suggestNavLevel(printedLevel.value), headings.toldLevels.value))
  const navLevel = computed({
    get: () => (navChoice.value === null ? usualNavLevel.value : navLevelWithin(navChoice.value.level, headings.navLevels.value)),
    set: (level: NavLevel) => { navChoice.value = { level, isDeeper: level > usualNavLevel.value } },
  })
  /** Whether the contents have the titles of signed pieces, as they do where someone chose deeper ones; that stays so whatever is ticked later. */
  const isSignedInNav = computed(() => !!navChoice.value?.isDeeper)
  const isNavUnsure = computed(() => navChoice.value === null && isNavLevelUnsure(printedLevel.value, headings.levels.value))

  /** The texts that may have the title of the book. */
  const titleTexts = computed(() => {
    if (!book.value) { return null }
    const { infos, contents, paragraphs, print, match, lettering, ornaments, stray, skipped, pictures } = book.value
    const drawn = new Set([...[...lettering, ...ornaments, ...stray].map(({ number }) => number), ...skipped.flatMap(({ number, others = [] }) => [number, ...others])])
    const pictured = new Set([...pictures.values()].flatMap(({ pages }) => pages.map(page => page + match.offset)))
    const pages = print.map(({ letters, number }, at) => ({ letters, text: '', isContents: false, isImprint: false, hasArt: drawn.has(number) || pictured.has(at) }))
    paragraphs.forEach(({ page: at, place }, index) => {
      const page = pages[place?.page ?? at + match.offset]
      if (!page) { return }
      page.text += `${infos[index]?.text ?? ''}\n`
      page.isContents ||= contents.has(index)
      page.isImprint ||= headings.imprint.value.has(index)
    })
    const first = infos.find(({ index, headingLevel }) => headingLevel && !contents.has(index) && paragraphs[index]?.place)?.index
    return titleTextsOf(pages, first === undefined ? null : paragraphs[first]!.place!.page)
  })
  /** What the imprint has, and whether what was typed goes by it, null where there is no telling; a title it does not label is only looked for. */
  const named = computed(() => {
    if (!titleTexts.value) { return [] }
    const { title, fullTitle = title ?? null, author, publisher, publisherNames, publishers, company, date } = book.value?.named ?? {}
    const typed = meta.value
    const names = publisherNames ?? publishers ?? []
    const isSameAs = title ? isTitleOf(typed.title, title, fullTitle!) : isTitlePrinted(typed.title, titleTexts.value)
    return [
      // Words that are only found there may as well be the subtitle.
      { key: 'title' as const, printed: fullTitle, uses: [...new Set([title, fullTitle])].filter(text => !!text) as string[], isSame: title || !isSameAs ? isSameAs : null, isFound: !title && !!isSameAs },
      ...(author ? [{ key: 'author' as const, printed: author, uses: [author], isSame: hasAuthors(typed.author, author) }] : []),
      ...(names.length ? [{ key: 'publisher' as const, printed: publisher ?? (publishers ?? names).join('／'), uses: publisher ? [publisher] : [], company, isSame: names.some(name => isPublisherOf(typed.publisher ?? '', name)) }] : []),
      // Print mostly names the month alone, and the day is for the user to give, who need not.
      ...(date ? [{ key: 'date' as const, printed: date, uses: date.length === FULL_DATE ? [date] : [], isSame: typed.date ? typed.date.startsWith(date) : null }] : []),
    ]
  })
  /** The publisher as it was filled in, none where someone typed another. */
  const publisherFilled = computed(() => filled.value && meta.value.publisher === filled.value ? filled.value : undefined)
  /** What to ask of, by what the imprint has. */
  const namesAsked = computed(() => named.value.length > 1 ? 'names' : named.value[0]?.key)
  const versions = computed(() => book.value?.report.filter(isOfVersions) ?? [])

  /** Whether the levels are told only by how the titles are set. */
  const areLevelsUnsure = computed(() => !printedLevel.value && new Set(groups.value.map(({ given }) => given)).size > 1)

  /** Whether any answer is in doubt, without which one can go right on. */
  const isAnyUnsure = computed(() => named.value.some(one => one.isSame === false || ('isFound' in one && one.isFound)) || !!versions.value.length || isNavUnsure.value || areLevelsUnsure.value || groups.value.some(({ isInferred }) => isInferred) || !!jacketTexts.value.length)
  /** Whether all is as the files have it, the levels and how deep the contents go too, and nothing is left to look over. */
  const isMatched = computed(() => !isAnyUnsure.value && !!named.value.length && named.value.every(({ isSame }) => isSame)
    && !!printedLevel.value && navLevel.value === usualNavLevel.value && groups.value.every(({ level, given }) => level === given))

  return { groups, setGroupLevel, notesOf, areLevelsUnsure, parts, pageNameOf, printedLevel, navLevel, usualNavLevel, isSignedInNav, isNavUnsure, named, namesAsked, publisherFilled, jacket, jacketChosen, jacketTexts, jacketUnsaid, versions, isMatched }
}
