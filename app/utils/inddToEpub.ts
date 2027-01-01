import type { ParaInfo } from '@likecoin/docx-to-epub'
import type { IdmlLabel, IdmlProgress, IdmlStage, Level, PossibleTitles } from '@likecoin/docx-to-epub/idml'
import { FetchError } from 'ofetch'
import { isNumberedTitle } from '@likecoin/docx-to-epub/rules'
import { MAX_RATE_LIMIT_RETRIES, aiFailureOf, applyUserEdits, headingCandidates, isTransientError, labelChapterNumbers, rateLimitDelayMs, sleep } from './docxToEpub.ts'
import { getApiErrorCode } from './apiError.ts'
import { isIdmlFileName } from './idmlFile.ts'
import { INDD_ACCEPT_ATTRIBUTE, isInddFileName } from './indd-convert.ts'
import { isRateLimitError } from './genreSuggestQueue.ts'
import type { AiFailure, HeadingCandidate, HeadingRow } from './docxToEpub.ts'
import { lookOf, wordsOf } from './inddQuestions.ts'

/** What a book is taken from: an INDD, or an IDML where that cannot be read. */
export const BOOK_ACCEPT = `${INDD_ACCEPT_ATTRIBUTE},.idml`
export const isBookFileName = (name: string) => isInddFileName(name) || isIdmlFileName(name)

export const PDF_ACCEPT = '.pdf,application/pdf'

const MB = 1024 * 1024
/** Files above these may take more memory than a browser gives one page. */
export const INDD_SIZE_ADVISED = 200 * MB
export const PDF_SIZE_ADVISED = 300 * MB

export function isPdfFileName(name: string): boolean {
  return /\.pdf$/i.test(name)
}

/** What comes after each stage whose pages or pictures are counted. */
const STAGE_AFTER: Partial<Record<IdmlStage, IdmlStage>> = {
  'read-texts': 'read-signs',
  'read-pictures': 'read-pages',
  'read-pages': 'read-titles',
  'cut-pictures': 'cut-diagrams',
  'cut-diagrams': 'cut-tables',
  'cut-plates': 'write',
}

/** What to show of how far a book is: once all of a stage are done, what is waited for is the one after it. */
export function stageShown({ stage, done = 0, total }: IdmlProgress): { stage: IdmlStage, count: { done: number, total: number } | null } {
  if (total === undefined) { return { stage, count: null } }
  const after = done >= total && STAGE_AFTER[stage]
  return after ? { stage: after, count: null } : { stage, count: { done, total } }
}

const TITLE_MAX_CHARS = 60
// Words that praise a book on its title page are shorter.
const SENTENCE_MIN_CHARS = 20

const SENTENCE_END = /[。．！？!?][」』”’"'）)\]】]*$/u
const QUOTED = /^(?:\s*(?:「(?:[^「」]|「[^「」]*」)*」|『[^『』]*』|“[^“”]*”|‘[^‘’]*’|"[^"]*"))+$/u
// A full stop in Latin text may be of an abbreviation, so it takes a few words.
const LATIN_SENTENCE = /^(?:\S+\s+){2,}\S*[a-z]{2,}(?<!\b(?:etc|jr|sr|dr|mr|mrs|ms|st|inc|ltd|co|vol|no))\.["'”’)]*$/iu

/** Whether a line reads as something said, and not as a title. */
export function isSpoken(text: string): boolean {
  const line = text.trim()
  return SENTENCE_END.test(line) || QUOTED.test(line) || LATIN_SENTENCE.test(line)
}

// Two to four Chinese characters, or a name in Latin letters or with dots in it, with a remark after it.
const NAME = '(?:\\p{Script=Han}+(?:[·．・]\\p{Script=Han}+)+|\\p{Script=Han}{2,4}|\\p{Script=Latin}[\\p{Script=Latin}\\p{M}.\'’-]*(?: \\p{Script=Latin}[\\p{Script=Latin}\\p{M}.\'’-]*)*)(?:\\s*[（(][^）)]*[）)])?'
const NAMES = `${NAME}(?:\\s*[、,，&／/\\s]\\s*${NAME})*`
const CREDITS = [
  // 文／某某, 作者：某某
  new RegExp(`^(?:撰?文|文字|作者|編者|譯者|攝影|繪圖|插畫|採訪|整理|口述|[編翻]?譯)\\s*[／/｜|:：]\\s*${NAMES}$`, 'u'),
  // 某某 著, 某某 著 某某 譯
  new RegExp(`^(?:${NAMES}(?:\\s+|\\s*[／/]\\s*)(?:合?著|編著|[主合]?編|撰文?|[編翻合]?譯|繪)\\s*)+$`, 'u'),
]
const SLASH_CREDIT = new RegExp(`^[／/｜|]\\s*${NAMES}$`, 'u')
const CREDIT_MAX_CHARS = 30
// 第一章 翻譯, 第一 編
const NUMBERED = /^第\s*[\d０-９〇零一二三四五六七八九十百]/u
const isChinese = (text: string) => /\p{Script=Han}/u.test(text)

/** Whether a line is a number and nothing else, as those at the foot of pages and over sections are. */
export const isNumberAlone = (text: string) => /^[\s\p{P}]*\p{Nd}+[\s\p{P}]*$/u.test(text)

/** Whether a line says who wrote or translated something, and nothing else; `before` is the line it follows. */
export function isCredit(text: string, before = ''): boolean {
  const line = text.trim()
  if (Array.from(line).length > CREDIT_MAX_CHARS || NUMBERED.test(line)) { return false }
  // After a title in one language, a slash begins the same in another.
  return CREDITS.some(pattern => pattern.test(line)) || (SLASH_CREDIT.test(line) && isChinese(line) === isChinese(before))
}

/**
 * What the numbering and AI make of a book's titles. Those of the file itself stand, but for an author's name on
 * the title page; what else is a number alone, or reads as a sentence or an author's name, starts unticked, and so does all that AI adds where `isTrusted`, or with nothing after it but the `imprint`.
 */
export function reviewTitles(paragraphs: ParaInfo[], labels: IdmlLabel[], isTrusted: boolean, imprint: ReadonlySet<number> = new Set()) {
  const { labels: reviewed, numbered, doubtful } = labelChapterNumbers(paragraphs, labels, isTrusted)
  // A chapter's number, or the file itself, tells a title however it reads.
  const known = new Set([
    ...labelChapterNumbers(paragraphs, [], isTrusted).numbered,
    ...paragraphs.filter(({ headingLevel, text }) => headingLevel || isNumberedTitle(text)).map(({ index }) => index),
  ])
  // The last words of a book may be set apart as a title is.
  const lastText = paragraphs.findLast(({ index, text, hasImage }) => !imprint.has(index) && (hasImage || text.trim()))?.index
  const said = paragraphs.filter(({ text }) => text.trim())
  const before = new Map(said.map(({ index }, i) => [index, said[i - 1]?.text]))
  // The title page ends where the text begins.
  const textStart = said.find(({ text, headingLevel }) => {
    const { length } = Array.from(text.trim())
    return length > TITLE_MAX_CHARS || (!headingLevel && length >= SENTENCE_MIN_CHARS && SENTENCE_END.test(text.trim()))
  })?.index ?? Infinity
  const candidates = headingCandidates<Level>(paragraphs, reviewed, isTrusted).map((row): HeadingCandidate<Level> => ({
    ...row,
    ...(row.source === 'ai' && numbered.has(row.index) && { source: 'number' }),
    isHeading: row.isHeading && !doubtful.has(row.index)
      // A title page may set its author as large as a title.
      && !((!known.has(row.index) || row.index < textStart) && isCredit(row.text, before.get(row.index)))
      && (known.has(row.index) || (row.index !== lastText && !isSpoken(row.text) && !isNumberAlone(row.text))),
  }))
  return {
    candidates,
    // What starts unticked must stay out of the book too, even where the file's own titles stand.
    labels: applyUserEdits(isTrusted ? [] : reviewed, new Map(candidates.filter(row => !row.isHeading).map(({ index }) => [index, 'body']))),
  }
}

/** A row of the titles to look over; `possible` is the group of a line that may be one, which nothing sure tells. */
export interface TitleCandidate extends HeadingCandidate<Level> {
  possible?: number
  /** Whether it was picked from the text by hand. */
  isAdded?: true
  isSection?: TitleKind['isSection']
  isSigned?: TitleKind['isSigned']
  /** Whether only how it is set, all through the book, tells that it is a title. */
  isInferred?: true
  /** The group of those set as it is, where nothing surer than that tells them. */
  alike?: number
}
/** How a title was found, where that keeps it out of the contents. */
export interface TitleKind {
  /** Whether it is a number alone, over a section of a chapter, or the title of a signed piece in one. */
  isSection?: true
  /** Of these, whether it is the title of a signed piece. */
  isSigned?: true
  level: Level | 0
}
/** Whether a title is of a chapter that it neither parts nor starts a page in, unless it is put at the top. */
export const isWithinChapter = ({ isSection, level }: TitleKind) => !!isSection && level > 1
/** Whether a title is in no contents however deep that goes, as the number of a section is. */
export const isNeverListed = (title: TitleKind) => isWithinChapter(title) && !title.isSigned
/** Whether contents down to a level leave a title out. That of a signed piece is only in those that `isSignedIn` says have them. */
export const isUnlisted = (title: TitleKind, depth: number, isSignedIn: boolean) =>
  title.level > depth || isNeverListed(title) || (isWithinChapter(title) && !isSignedIn)

/** The lines picked from the text by hand as titles, with the levels they were given, less those `known`; one joined to another since is not among them. */
export function addedRows(added: ReadonlyMap<number, Level>, paragraphs: ParaInfo[], known: { index: number }[]): TitleCandidate[] {
  const listed = new Set(known.map(({ index }) => index))
  return paragraphs
    .filter(({ index }) => added.has(index) && !listed.has(index))
    .map(({ index, text }): TitleCandidate => ({ index, text, level: added.get(index)!, source: 'number', isHeading: true, isAdded: true }))
}

/** A line of the book to search, with its words as they are compared. */
export interface SearchLine { index: number, text: string, words: string }
/** The lines that can be made titles, to be searched again and again. */
export const searchLines = (paragraphs: ParaInfo[]): SearchLine[] =>
  paragraphs.filter(({ inTable }) => !inTable).map(({ index, text }) => ({ index, text, words: wordsOf(text) }))

/** The lines with some words in them, whatever their spaces and signs, those short enough for a title first. */
export function linesWith(words: string, lines: SearchLine[], listed: { index: number }[]): SearchLine[] {
  const looked = wordsOf(words)
  if (!looked) { return [] }
  const known = new Set(listed.map(({ index }) => index))
  const found = lines.filter(line => !known.has(line.index) && line.words.includes(looked))
  const isShort = ({ text }: SearchLine) => Array.from(text.trim()).length <= TITLE_MAX_CHARS
  return [...found.filter(isShort), ...found.filter(one => !isShort(one))]
}

/** The level a line picked as a title starts with: that of a title set as it is, or of the title before it. */
export function levelToStart(index: number, rows: Pick<HeadingRow<Level>, 'index' | 'level' | 'checked'>[], paragraphs: ParaInfo[]): Level {
  const looks = new Map(paragraphs.map(one => [one.index, lookOf(one)]))
  const ticked = rows.filter(({ checked }) => checked)
  return (ticked.find(row => looks.get(row.index) === looks.get(index)) ?? ticked.findLast(row => row.index < index))?.level ?? 1
}

/** The lines the converter says may be titles, less those `known`, listed unticked so that whoever makes the book can tell. */
export function possibleRows(groups: PossibleTitles[], paragraphs: ParaInfo[], known: { index: number }[]): TitleCandidate[] {
  const listed = new Set(known.map(({ index }) => index))
  // Those of the printed contents are left out, so their places are not their indexes.
  const textOf = new Map(paragraphs.map(({ index, text }) => [index, text]))
  // A look used again and again is likely one of small titles.
  return groups.flatMap(({ id, own }) => own
    .filter(index => textOf.has(index) && !listed.has(index))
    .map((index): TitleCandidate => ({ index, text: textOf.get(index)!, level: own.length > 1 ? 2 : 1, source: 'number', isHeading: false, possible: id })))
}

/** Rows by the group they are of, in the order these come, less the rows of none. */
function rowsByGroup<Row extends TitleCandidate>(rows: Row[], key: 'possible' | 'alike'): { id: number, rows: Row[] }[] {
  const groups = new Map<number, Row[]>()
  for (const row of rows) {
    const id = row[key]
    if (id === undefined) { continue }
    const own = groups.get(id)
    if (own) { own.push(row) }
    else { groups.set(id, [row]) }
  }
  return [...groups].map(([id, own]) => ({ id, rows: own }))
}

// More lines than this are ticked by group.
const POSSIBLE_LINES_MAX = 30
/** The lines that may be titles as groups to tick as a whole, none where there are few enough to go through one by one. */
export function possibleGroups<Row extends TitleCandidate>(rows: Row[]): { id: number, rows: Row[] }[] {
  return rows.filter(({ possible }) => possible !== undefined).length > POSSIBLE_LINES_MAX ? rowsByGroup(rows, 'possible') : []
}

/** The groups of titles set alike that the list has, to tick as a whole. One where few are titles is not among them, as ticking it would make titles of text. */
export function alikeGroups<Row extends TitleCandidate>(rows: Row[]): { id: number, rows: Row[] }[] {
  return rowsByGroup(rows, 'alike').filter(({ rows: own }) => own.length > 1 && own.filter(({ isHeading }) => isHeading).length > own.length / 2)
}

/** The most pages of one book that are shown to AI; the rest are left out and listed. */
export const PICTURE_PAGES_MAX = 80
const PICTURES_AT_ONCE = 6
/** From the first page that has to be asked for again, as with 429 or 502, until the end of the run. */
const PICTURES_AT_ONCE_SLOWED = 3
/** What a page is counted for before there is a pace to go by, which is more than most take. */
const PICTURE_MS = 11 * 1000
export const picturesMs = (pages: number) => Math.ceil(pages / PICTURES_AT_ONCE) * PICTURE_MS
// The server gives up on AI after 45 seconds, and the proxy before it at about 60.
const PICTURE_TIMEOUT_MS = 65 * 1000
const PICTURE_RETRY_DELAYS_MS = [2000, 5000, 10000]
// A reply that cannot be used is charged too, so a run has a limit of its own.
const PICTURE_RETRIES_MAX = 40
// This many pages without an answer, one after another, are taken for a service that is down.
const UNANSWERED_IN_A_ROW = 5

/** Lets so many go on at a time, the others in turn. */
function createPlaces() {
  let most = PICTURES_AT_ONCE
  let taken = 0
  const waiting: (() => void)[] = []
  const enter = () => new Promise<void>((resolve) => {
    waiting.push(resolve)
    admit()
  })
  const admit = () => {
    while (taken < most && waiting.length) {
      taken += 1
      waiting.shift()!()
    }
  }
  const leave = () => {
    taken -= 1
    admit()
  }
  return {
    enter,
    leave,
    /** For one that is to try again: from here on fewer go on at a time, and where there are too many it waits for a place. */
    async giveWay() {
      most = PICTURES_AT_ONCE_SLOWED
      if (taken <= most) { return }
      leave()
      await enter()
    },
  }
}

export type JudgeFailure = AiFailure | 'wallet' | 'unavailable'
const WALLET_CODES = ['WALLET_NOT_SET', 'LIKE_WALLET_NOT_SUPPORTED']

/** Why no page of the book would be judged, null when only this one was not. */
function judgeFailureOf(error: unknown): JudgeFailure | null {
  const reason = aiFailureOf(error)
  if (reason !== 'failed') { return reason }
  if (!(error instanceof FetchError)) { return null }
  return WALLET_CODES.includes(getApiErrorCode(error) ?? '') ? 'wallet' : null
}

interface PageShown<Page, Item> {
  page: Page
  items: Item[]
  image: Uint8Array
}

export interface PageReply {
  reply: unknown
  /** The server will not take this page, however often it is asked. */
  isRefused?: true
}
const NO_REPLY: PageReply = { reply: null }
// What the server says of a page itself; another refusal, as by a proxy, may pass.
const REFUSED_STATUSES = [400, 413, 422]

interface JudgePagesOptions<Page, Item> {
  /** Draws a page, null when nothing on it is in question. */
  prepare: (number: number) => Promise<PageShown<Page, Item> | null>
  ask: (shown: PageShown<Page, Item>, signal: AbortSignal) => Promise<unknown>
  onAnswer: (number: number, answer: ({ page: Page } & PageReply) | null, done: number) => void
  signal: AbortSignal
  wait?: (ms: number, signal?: AbortSignal) => Promise<void>
}

/**
 * Shows pages to AI, a few at a time. One that keeps failing or is refused has a null reply and the others go on;
 * only what would fail them all ends the run, and is returned. Stopping it keeps the answers there are. A page that cannot be
 * drawn has no answer, and is told of by an error once the others are done.
 */
export async function judgePages<Page, Item>(
  numbers: number[],
  { prepare, ask, onAnswer, signal, wait = sleep }: JudgePagesOptions<Page, Item>,
): Promise<JudgeFailure | null> {
  const queue = [...numbers]
  const told = new Set<number>()
  let done = 0
  let failure: JudgeFailure | null = null
  let undrawn: { error: unknown } | null = null
  let retriesOfAll = 0
  let unansweredInARow = 0
  const places = createPlaces()
  // Pages are drawn one after another, as each takes much memory.
  let drawing: Promise<unknown> = Promise.resolve()
  const draw = (number: number) => {
    const next = drawing.then(() => (signal.aborted || failure ? undefined : prepare(number)))
    drawing = next.then(() => {}, () => {})
    return next
  }
  const replyTo = async (shown: PageShown<Page, Item>): Promise<PageReply | undefined> => {
    let retries = 0
    let rateLimitRetries = 0
    for (;;) {
      signal.throwIfAborted()
      // Another page may have ended the run while this one was drawn or waited.
      if (failure) { return undefined }
      try {
        const reply = await ask(shown, AbortSignal.any([signal, AbortSignal.timeout(PICTURE_TIMEOUT_MS)]))
        unansweredInARow = 0
        return { reply }
      }
      catch (error) {
        signal.throwIfAborted()
        if (isRateLimitError(error)) {
          if (rateLimitRetries >= MAX_RATE_LIMIT_RETRIES) {
            unansweredInARow = 0
            return NO_REPLY
          }
          rateLimitRetries += 1
          const delay = rateLimitDelayMs(error)
          await places.giveWay()
          await wait(delay, signal)
          continue
        }
        failure ??= judgeFailureOf(error)
        if (failure) { return undefined }
        if (!isTransientError(error)) {
          unansweredInARow = 0
          return REFUSED_STATUSES.includes((error as FetchError).statusCode ?? 0) ? { reply: null, isRefused: true } : NO_REPLY
        }
        const isOutOfRetries = retriesOfAll >= PICTURE_RETRIES_MAX
        const delay = isOutOfRetries ? undefined : PICTURE_RETRY_DELAYS_MS[retries]
        if (delay === undefined) {
          // So that a short break of the network does not take the next pages too.
          if (isOutOfRetries) { await wait(PICTURE_RETRY_DELAYS_MS.at(-1)!, signal) }
          unansweredInARow += 1
          if (unansweredInARow >= UNANSWERED_IN_A_ROW) { failure = 'unavailable' }
          return NO_REPLY
        }
        retries += 1
        retriesOfAll += 1
        await places.giveWay()
        await wait(delay, signal)
      }
    }
  }
  const tell = (number: number, answer: ({ page: Page } & PageReply) | null) => {
    told.add(number)
    done += 1
    onAnswer(number, answer, done)
  }
  /** Whether to go on with the next page. */
  const judge = async (number: number): Promise<boolean> => {
    let shown
    try { shown = await draw(number) }
    catch (error) {
      undrawn ??= { error }
      return true
    }
    if (shown === undefined) { return false }
    if (!shown) {
      tell(number, null)
      return true
    }
    const reply = await replyTo(shown)
    if (reply) { tell(number, { page: shown.page, ...reply }) }
    return !!reply
  }
  const work = async () => {
    for (let goesOn = true; goesOn;) {
      await places.enter()
      try { goesOn = !!queue.length && !failure && !signal.aborted && await judge(queue.shift()!) }
      finally { places.leave() }
    }
  }
  const ends = await Promise.allSettled(Array.from({ length: PICTURES_AT_ONCE }, work))
  const broken = ends.find(end => end.status === 'rejected')
  if (signal.aborted) { return failure }
  if (broken) { throw broken.reason }
  // The report says of these too that AI did not answer.
  if (failure as JudgeFailure | null === 'unavailable') {
    for (const number of numbers.filter(one => !told.has(one))) {
      if (signal.aborted) { return failure }
      try {
        const shown = await prepare(number)
        tell(number, shown && { page: shown.page, ...NO_REPLY })
      }
      catch (error) { undrawn ??= { error } }
    }
  }
  // TypeScript does not see what the workers set.
  const lost = undrawn as { error: unknown } | null
  if (lost && !failure) { throw lost.error }
  return failure
}

export type SplitLevel = HeadingRow<Level>['level']
/** Titles below these never start a page. */
export const SPLIT_LEVELS_OFFERED: SplitLevel[] = [1, 2]

// A part that only names what is in it may still have a line or two under its name.
const DIVIDER_CHARS = 100
const DIVIDER_CHILDREN = 2
const NEW_PAGE_SHARE = 0.8

const median = (numbers: number[]) => [...numbers].sort((a, b) => a - b)[Math.floor(numbers.length / 2)] ?? 0

/**
 * The levels whose titles are chapters, or parts of several chapters, each of which starts a page. The level of the chapters is the highest there is,
 * or the second where the titles above only divide the book, or where print starts nearly all of its titles on a new page.
 */
export function suggestSplitLevels(rows: Pick<HeadingRow<Level>, 'index' | 'level' | 'checked'>[], paragraphs: Pick<ParaInfo, 'index' | 'text' | 'pageBreakBefore'>[]): SplitLevel[] {
  const ticked = rows.filter(({ checked }) => checked)
  const isTitlePage = ticked[0]?.level === 1 && ticked.slice(1).every(({ level }) => level > 1)
  const titles = isTitlePage ? ticked.slice(1) : ticked
  if (!titles.length) { return [1] }
  const opensPage = new Set(paragraphs.filter(({ pageBreakBefore }) => pageBreakBefore).map(({ index }) => index))
  // How much text each title has before the next one.
  const lengths = new Map<number, number>()
  let at = -1
  for (const { index, text } of paragraphs) {
    while (titles[at + 1] && titles[at + 1]!.index <= index) { at += 1 }
    const own = titles[at]?.index
    if (own !== undefined && own !== index) { lengths.set(own, (lengths.get(own) ?? 0) + Array.from(text.trim()).length) }
  }
  const top = Math.min(...titles.map(({ level }) => level)) as SplitLevel
  const own = titles.filter(({ level }) => level === 2)
  if (top > 1 || !own.length) { return [top] }
  const parents = titles.filter((one, i) => {
    if (one.level > 1) { return false }
    const next = titles.slice(i + 1).find(({ level }) => level <= 2)
    return next?.level === 2
  })
  const isDivided = median(parents.map(({ index }) => lengths.get(index) ?? 0)) <= DIVIDER_CHARS && own.length >= parents.length * DIVIDER_CHILDREN
  const isOnNewPage = own.filter(({ index }) => opensPage.has(index)).length >= own.length * NEW_PAGE_SHARE
  return isDivided || isOnNewPage ? [1, 2] : [1]
}
