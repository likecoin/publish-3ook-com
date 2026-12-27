// Lives outside app/ so Nuxt never auto-imports it into the bundle.
import './helpers/app-loader.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { FetchError } from 'ofetch'
import { computed, effectScope, ref, shallowRef } from 'vue'

let answer
const requests = []
// The composables lean on Nuxt auto-imports, so provide them before loading them.
Object.assign(globalThis, {
  computed, ref, shallowRef,
  onScopeDispose: () => {},
  useI18n: () => ({ t: (key, given) => `${key} ${JSON.stringify(given ?? {})}` }),
  useLikeCoApiFetch: () => async (path, options) => {
    requests.push({ path, body: options.body })
    return answer(options)
  },
})
globalThis.usePageAsking = (await import('../app/composables/usePageAsking.ts')).usePageAsking
const { usePictureDescribing } = await import('../app/composables/usePictureDescribing.ts')

const BOOK = {}
const pictureOn = number => ({ id: `p${number}`, number, description: '' })
const refused = status => Object.assign(new FetchError('refused'), { status, statusCode: status })
function describing({ pages = 3, judged = 0 } = {}) {
  requests.length = 0
  const progress = ref('')
  const pictures = shallowRef(Array.from({ length: pages }, (_, i) => pictureOn(i + 1)))
  const own = effectScope().run(() => usePictureDescribing(progress, {
    wholePdf: async () => ({}),
    pictures: computed(() => pictures.value),
    judged: () => judged,
    language: () => 'zh-TW',
    load: async () => ({
      pageToDescribe: async ({ number, pictures: open }) => ({ ids: { P1: open.find(one => one.number === number).id }, items: [{ id: 'P1' }], image: new Uint8Array([number]) }),
      descriptionsIn: ({ ids }, reply) => new Map((reply?.descriptions ?? []).map(({ id, text }) => [ids[id], text])),
    }),
  }))
  own.reset(BOOK)
  return { own, progress, pictures }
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
