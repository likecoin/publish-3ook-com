// Lives outside app/ so Nuxt never auto-imports it into the bundle.
import './helpers/app-loader.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { FetchError } from 'ofetch'
import { computed, effectScope, ref, shallowRef, watch } from 'vue'

let answer
const requests = []
// The composables lean on Nuxt auto-imports, so provide them before loading them.
Object.assign(globalThis, {
  computed, ref, shallowRef, watch,
  onScopeDispose: () => {},
  useI18n: () => ({ t: (key, given) => `${key} ${JSON.stringify(given ?? {})}` }),
  useLikeCoApiFetch: () => async (path, options) => {
    requests.push({ path, body: options.body })
    return answer(options)
  },
})
globalThis.usePageAsking = (await import('../app/composables/usePageAsking.ts')).usePageAsking
const { usePictureJudging } = await import('../app/composables/usePictureJudging.ts')
const { usePictureDescribing } = await import('../app/composables/usePictureDescribing.ts')

const BOOK = {}
const pictureOn = number => ({ id: `p${number}`, number, description: '' })
const refused = status => Object.assign(new FetchError('refused'), { status, statusCode: status })
function describing({ pages = 3, judged = 0, unseen = [], captioned = [] } = {}) {
  const lang = ref('zh-TW')
  requests.length = 0
  const progress = ref('')
  const pictures = shallowRef(Array.from({ length: pages }, (_, i) => pictureOn(i + 1)))
  const own = effectScope().run(() => usePictureDescribing(progress, {
    wholePdf: async () => ({}),
    pictures: computed(() => pictures.value),
    captioned: computed(() => captioned),
    judged: () => judged,
    language: () => lang.value,
    load: async () => ({
      pageToDescribe: async ({ number, pictures: open }) => unseen.includes(number) ? null : ({ ids: { P1: open.find(one => one.number === number).id }, items: [{ id: 'P1' }], image: new Uint8Array([number]) }),
      descriptionsIn: ({ ids }, reply) => new Map((reply?.descriptions ?? []).map(({ id, text }) => [ids[id], text])),
    }),
  }))
  own.reset(BOOK)
  return { own, progress, pictures, lang }
}
const said = async () => ({ descriptions: [{ id: 'P1', text: '一座木橋' }] })

test('nothing is asked until whoever makes the book says so', async () => {
  answer = said
  const { own } = describing()
  assert.deepEqual(own.pending.value, [1, 2, 3])
  own.drafts.value.p1 = '木橋'
  own.applyDrafts()
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(requests.length, 0)
  await own.run()
  assert.deepEqual(requests.map(({ path }) => path), Array(2).fill('/likernft/book/indd/descriptions'))
  assert.deepEqual(own.descriptions.value.get('p1'), { text: '木橋', isByUser: true })
  assert.equal(own.isUnbuilt.value, true)
})

test('no more than 80 pages of a book are shown to AI with those shown before, and the rest are listed', async () => {
  answer = said
  const { own } = describing({ pages: 90, judged: 30 })
  assert.deepEqual(own.beyond.value, Array.from({ length: 40 }, (_, i) => i + 51))
  await own.run()
  assert.equal(requests.length, 50)
  assert.deepEqual([own.sent.value, own.pending.value.length, own.beyond.value.length], [50, 0, 40])
  await own.run()
  assert.equal(requests.length, 50)
})

test('a server without this ends the run at once, with no page asked about twice', async () => {
  answer = async () => { throw refused(404) }
  const { own, progress } = describing({ pages: 20 })
  await own.run()
  assert.ok(requests.length <= 3)
  assert.deepEqual([own.failure.value, own.isStoppable.value, progress.value, own.isUnbuilt.value, own.sent.value], ['unavailable', false, '', false, 0])
})

test('a page the server refuses is not asked about again, nor one it had nothing to say of', async () => {
  answer = async ({ body }) => {
    if (body.image === Buffer.from([1]).toString('base64')) { throw refused(400) }
    return { descriptions: [] }
  }
  const { own } = describing({ pages: 2 })
  await own.run()
  assert.equal(own.failure.value, null)
  assert.deepEqual([own.pending.value, own.untold.value.map(({ id }) => id)], [[], ['p1', 'p2']])
})

test('stopping keeps what is written, and the rest can be asked about later', async () => {
  const { own } = describing({ pages: 12 })
  answer = async () => {
    if (requests.length === 4) { own.stop() }
    return said()
  }
  await own.run()
  const kept = own.descriptions.value.size
  assert.ok(kept >= 3 && kept < 12)
  answer = said
  await own.run()
  assert.equal(own.descriptions.value.size, 12)
})

test('a book that is left while it is asked about gets nothing of it', async () => {
  const { own, progress } = describing()
  answer = async () => {
    own.reset()
    return said()
  }
  await own.run()
  assert.deepEqual([own.descriptions.value.size, own.sent.value, progress.value], [0, 0, ''])
})

test('a page with nothing to be seen on it is not asked about again, nor counted', async () => {
  answer = said
  const { own } = describing({ pages: 2, unseen: [2] })
  await own.run()
  assert.deepEqual([own.pending.value, own.sent.value, own.untold.value.map(({ id }) => id)], [[], 1, ['p2']])
})

test('what is typed and taken back leaves the picture to AI', async () => {
  answer = said
  const { own, pictures } = describing({ pages: 1 })
  const [one] = pictures.value
  own.type(one, '木')
  assert.equal(own.isDirty.value, true)
  own.type(one, '')
  await own.run()
  assert.deepEqual([own.isDirty.value, own.textOf(one)], [false, '一座木橋'])
})

test('descriptions wait for an EPUB that has them, however often it fails to be made', () => {
  const { own, pictures } = describing()
  const [one] = pictures.value
  own.type(one, '木橋')
  own.applyDrafts()
  assert.deepEqual([own.isUnbuilt.value, own.isDirty.value, own.textOf(one)], [true, false, '木橋'])
  own.markBuilt(own.descriptions.value)
  assert.equal(own.isUnbuilt.value, false)
})

test('in another language AI is asked anew, and what the user wrote stays', async () => {
  answer = said
  const { own, pictures, lang } = describing()
  own.type(pictures.value[0], '木橋')
  own.applyDrafts()
  await own.run()
  assert.deepEqual([own.pending.value, own.sent.value], [[], 2])
  lang.value = 'en'
  assert.deepEqual([[...own.descriptions.value.keys()], own.pending.value, own.sent.value], [['p1'], [2, 3], 2])
  await own.run()
  assert.equal(own.sent.value, 4)
})

test('a picture with a caption is shown with it, and neither sent nor counted', async () => {
  answer = said
  const { own } = describing({ pages: 2, captioned: [{ id: 'c', number: 9, caption: '圖1　山谷的木橋' }] })
  assert.deepEqual(own.pending.value, [1, 2])
  await own.run()
  assert.equal(requests.length, 2)
  assert.deepEqual([own.sent.value, own.descriptions.value.has('c'), own.captioned.value[0].caption], [2, false, '圖1　山谷的木橋'])
})

test('pages that a run of judging never sent leave their room to others', async () => {
  requests.length = 0
  const numbers = Array.from({ length: 80 }, (_, i) => i + 1)
  const own = effectScope().run(() => usePictureJudging(ref(''), async () => ({}), () => 0, async () => ({
    pagesToJudge: () => numbers,
    pageToJudge: async ({ number }) => ({ page: { number }, items: [], image: new Uint8Array() }),
  })))
  await own.reset(BOOK)
  answer = async () => { throw refused(404) }
  await own.run()
  assert.equal(own.failure.value, 'unavailable')
  assert.deepEqual([own.sent.value, own.pending.value.length, own.unanswered.value.length], [0, 80, 80])
  answer = async () => ({})
  await own.run()
  assert.deepEqual([own.sent.value, own.pending.value.length], [80, 0])
})
