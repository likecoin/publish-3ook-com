import type { NamelessPicture, PictureDescription } from '@likecoin/docx-to-epub/idml'

/** What became of a page that was shown to AI for what its pictures show. */
export interface AskedPage {
  ids: ReadonlySet<string>
  state: 'settled' | 'refused' | 'unanswered'
  /** How many times it counted among the pages a book may send, which one tried again does not. */
  sent: number
}

type Told = ReadonlyMap<string, PictureDescription>
type Asked = ReadonlyMap<number, AskedPage>

/** The pictures of a page still to be asked about: with no words from anyone, and not asked about before. */
export function openPictures(pictures: NamelessPicture[], told: Told, asked: Asked): NamelessPicture[] {
  return pictures.filter(({ id, number, description }) => {
    const page = asked.get(number)
    return !description && !told.has(id) && !(page && page.state !== 'unanswered' && page.ids.has(id))
  })
}

/** The pages to send and those there is no room for, by number, `room` being how many more the book may send. */
export function pagesToDescribe(pictures: NamelessPicture[], told: Told, asked: Asked, room: number): { pending: number[], beyond: number[] } {
  const open = new Map<number, NamelessPicture[]>()
  for (const one of openPictures(pictures, told, asked)) { open.set(one.number, [...open.get(one.number) ?? [], one]) }
  const pending: number[] = []
  const beyond: number[] = []
  let left = room
  for (const [number, own] of [...open].sort(([a], [b]) => a - b)) {
    const isAgain = own.every(({ id }) => asked.get(number)?.ids.has(id))
    if (isAgain || left > 0) {
      pending.push(number)
      if (!isAgain) { left -= 1 }
    }
    else { beyond.push(number) }
  }
  return { pending, beyond }
}

/** The pages with what came of one of them put in. */
export function withAsked(asked: Asked, number: number, ids: string[], state: AskedPage['state']): Map<number, AskedPage> {
  const before = asked.get(number)
  const isAgain = !!before && ids.every(id => before.ids.has(id))
  return new Map(asked).set(number, { ids: new Set([...before?.ids ?? [], ...ids]), state, sent: (before?.sent ?? 0) + (isAgain ? 0 : 1) })
}

/** The descriptions with what someone typed put in, "" being the plain name, and those left as they were passed over. */
export function withTyped(told: Told, pictures: NamelessPicture[], drafts: Readonly<Record<string, string>>): Map<string, PictureDescription> {
  const out = new Map(told)
  for (const { id, description } of pictures) {
    const text = drafts[id]?.replace(/\s+/g, ' ').trim()
    if (text !== undefined && text !== description) { out.set(id, { text, isByUser: true }) }
  }
  return out
}

// As many pages at once, and as long for each, as `judgePages` allows before it asks again.
const PAGES_AT_ONCE = 3
const PAGE_SECONDS = 45
/** The longest that so many pages take when none is asked twice. */
export const minutesToDescribe = (pages: number) => Math.max(1, Math.ceil(Math.ceil(pages / PAGES_AT_ONCE) * PAGE_SECONDS / 60))
