import type { NamelessPicture, PictureDescription } from '@likecoin/docx-to-epub/idml'

/** What became of a page that was shown to AI for what its pictures show. */
export interface AskedPage {
  ids: ReadonlySet<string>
  state: 'settled' | 'refused' | 'unanswered'
  /** How many times it counted among the pages a book may send, which one tried again does not. */
  sent: number
}

/** A picture that its caption tells of, which is what it is described as. */
export type CaptionedPicture = Pick<NamelessPicture, 'id' | 'number' | 'image'> & { caption: string }

type Told = ReadonlyMap<string, PictureDescription>
type Asked = ReadonlyMap<number, AskedPage>

/** What a picture is to be described as, which the last EPUB may not have yet. */
export const saidOf = ({ id, description }: NamelessPicture, told: Told): string => told.get(id)?.text ?? description

/** Whether a picture was asked about for good, whatever came of it. */
export function isAskedFor(asked: Asked, { id, number }: NamelessPicture): boolean {
  const page = asked.get(number)
  return !!page && page.state !== 'unanswered' && page.ids.has(id)
}

/** The pictures of a page still to be asked about: with no words from anyone, and not asked about before. */
export function openPictures(pictures: NamelessPicture[], told: Told, asked: Asked): NamelessPicture[] {
  return pictures.filter(one => !one.description && !told.has(one.id) && !isAskedFor(asked, one))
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

/** The pages with what came of one of them put in, `isSent` false for one with nothing on it to show. */
export function withAsked(asked: Asked, number: number, ids: string[], state: AskedPage['state'], isSent = true): Map<number, AskedPage> {
  const before = asked.get(number)
  const isAgain = !!before && ids.every(id => before.ids.has(id))
  return new Map(asked).set(number, { ids: new Set([...before?.ids ?? [], ...ids]), state, sent: (before?.sent ?? 0) + (isAgain || !isSent ? 0 : 1) })
}

/** The descriptions with what someone typed put in, "" being the plain name, and those left as they were passed over. */
export function withTyped(told: Told, pictures: NamelessPicture[], drafts: Readonly<Record<string, string>>): Map<string, PictureDescription> {
  const out = new Map(told)
  for (const one of pictures) {
    const { id } = one
    const text = drafts[id]?.replace(/\s+/g, ' ').trim()
    if (text !== undefined && text !== saidOf(one, told)) { out.set(id, { text, isByUser: true }) }
  }
  return out
}
