import test from 'node:test'
import assert from 'node:assert/strict'

import { createApp, ref } from 'vue'
import { createPinia, defineStore, setActivePinia } from 'pinia'
import { getClient, getCurrentScope, getGlobalScope, getIsolationScope, prepareEvent } from '@sentry/core'
import { createSentryPiniaPlugin } from '@sentry/vue'

import { pickReportedState, stripQueries, withoutQueries } from '../app/utils/sentry-report.ts'

const LEFT_OUT = 'left-out'

test('keeps the listed fields and leaves out every other, known or not', () => {
  assert.deepEqual(
    pickReportedState({
      'book-api': { listingList: [LEFT_OUT], addedLater: LEFT_OUT, isShowLoginPanel: true, isRestoringSession: false },
      'orders': { allOrders: [{ email: LEFT_OUT }], isLoading: false },
      'stripe-connect': { stripeConnectStatusWalletMap: { [LEFT_OUT]: {} } },
      'added-later': { anything: LEFT_OUT },
    }),
    { 'book-api': { isShowLoginPanel: true, isRestoringSession: false }, 'orders': { isLoading: false } },
  )
})

test('reported events carry only the listed fields in the attachment and the context', async () => {
  const pinia = createPinia()
  pinia.use(createSentryPiniaPlugin({ stateTransformer: pickReportedState }))
  createApp({}).use(pinia)
  setActivePinia(pinia)
  const store = defineStore('book-api', () => {
    const listingList = ref([])
    const addedLater = ref('')
    const isShowLoginPanel = ref(false)
    const isRestoringSession = ref(true)
    function load() {
      listingList.value = [LEFT_OUT]
      addedLater.value = LEFT_OUT
      isRestoringSession.value = false
    }
    return { listingList, addedLater, isShowLoginPanel, isRestoringSession, load }
  })()
  store.load()

  // Replays go through `prepareEvent` with the same scopes.
  for (const type of [undefined, 'replay_event']) {
    const hint = {}
    const event = await prepareEvent({ normalizeDepth: 3, integrations: [] }, { type }, hint, getCurrentScope(), getClient(), getIsolationScope())
    const expected = { 'book-api': { isShowLoginPanel: false, isRestoringSession: false } }
    assert.deepEqual(event.contexts.state.state.value, expected)
    assert.deepEqual(hint.attachments.map(({ data }) => JSON.parse(data)), [expected])
    assert.ok(!JSON.stringify([event, hint]).includes(LEFT_OUT))
  }
  getGlobalScope().clear()
  getCurrentScope().clear()
})

test('takes the query off URLs wherever they stand in a text', () => {
  const cases = [
    ['https://a.example/b?c=1&d=2#e', 'https://a.example/b'],
    ['https://a.example/b?c=x`y\\z&d="1"', 'https://a.example/b'],
    ['https://a.example/b#c=1', 'https://a.example/b'],
    ['/b?url=https%3A%2F%2Fa.example%2Fc%3Fd%3D1', '/b'],
    ['/b?c', '/b'],
    ['?c=1', ''],
    ['ar://id?c=a+b/c=', 'ar://id'],
    ['[GET] "https://a.example/b?c=it\'s(one)": 403', '[GET] "https://a.example/b": 403'],
    ['GET /b?c=x`y\\z failed', 'GET /b failed'],
    ['undefined is not an object (evaluating \'a?.b.c=d.e\')', 'undefined is not an object (evaluating \'a?.b.c=d.e\')'],
    ['.a{background:url(/a.png?v=1)}.b{color:#fff}.c{src:url("/c.eot?#d")}', '.a{background:url(/a.png)}.b{color:#fff}.c{src:url("/c.eot")}'],
    ['[GET] "https://a.example/b(1).c?d=1": 403', '[GET] "https://a.example/b(1).c": 403'],
    ['GET https://a.example/b,c;d{e}?f=(1) failed', 'GET https://a.example/b,c;d{e} failed'],
    ['at https://a.example/it\'s?c=1', 'at https://a.example/it\'s'],
    ['https://a.example/b c.d?e=1 2', 'https://a.example/b c.d'],
    ['[GET] "https://a.example/b c.d?e=1 2": 403', '[GET] "https://a.example/b c.d": 403'],
    ['GET https://a.example/b c.d?e=1 failed', 'GET https://a.example/b c.d failed'],
    ['/b?name=c d&e=f', '/b'],
    ['from=/b?c=(1),2', 'from=/b'],
    ['font:1px/2px a;color:#fff', 'font:1px/2px a;color:#fff'],
    ['.a{background:url(https://a.example/b.png)}.c{color:#fff}', '.a{background:url(https://a.example/b.png)}.c{color:#fff}'],
    ['.a{b:url(/a.png?v=1,2;3)}', '.a{b:url(/a.png)}'],
    ['background:url(https://a.example/b);color:#fff', 'background:url(https://a.example/b);color:#fff'],
    ['background:url(\'https://a.example/b?c=d(e)f\');color:#fff', 'background:url(\'https://a.example/b\');color:#fff'],
    ['background:url( "b.png?c=d(e)f" );color:#fff', 'background:url( "b.png" );color:#fff'],
    ['.a{b:url(\'c.png?d=\\\'e(f)\')}.g{color:#fff}', '.a{b:url(\'c.png\')}.g{color:#fff}'],
    ['.a{b:url("c.png?d=\\"e f")}.g{color:#fff}', '.a{b:url("c.png")}.g{color:#fff}'],
    ['.a{b:url(it\\\'s.png?c)}.g{color:#fff}', '.a{b:url(it\\\'s.png)}.g{color:#fff}'],
    ['x=https://a.example/b,c#d', 'x=https://a.example/b,c'],
    ['/* a */.b{font:1px/2 c;color:#fff}', '/* a */.b{font:1px/2 c;color:#fff}'],
    ['#fff', '#fff'],
    ['Is it so? a = b', 'Is it so? a = b'],
  ]
  for (const [text, expected] of cases) { assert.equal(stripQueries(text), expected) }
})

test('takes no longer for a long text than its length asks', () => {
  const data = 'ab/c'.repeat(250_000)
  const start = performance.now()
  for (const text of [data, `${data}#`, 'url('.repeat(250_000), 'url("'.repeat(250_000), `url('${'\\a'.repeat(500_000)}`, `@font-face{src:url("data:font/woff2;base64,${data}")}.a{color:#fff}`]) { stripQueries(text) }
  assert.ok(performance.now() - start < 2000)
})

function createTransport() {
  const sent = []
  const makeTransport = () => ({
    send: async (envelope) => { sent.push(envelope); return { statusCode: 200 } },
    flush: async () => true,
  })
  return { sent, transport: withoutQueries(makeTransport)({}) }
}

test('sends events and replays without the queries of their URLs, and otherwise as they were', async () => {
  const { sent, transport } = createTransport()
  const urls = query => ({
    request: { url: `https://a.example/b${query}` },
    breadcrumbs: [{ data: { from: `/b${query}`, to: '/c' } }, { data: { url: `https://a.example/d${query}` } }],
    exception: { values: [{ value: `[GET] "https://a.example/d${query}": failed\n"quoted"` }] },
    spans: [{ description: `GET /d${query}`, data: { 'http.url': `https://a.example/d${query}` } }],
    urls: [`https://a.example/b${query}`],
    text: '中文',
  })
  const recording = query => [{ type: 4, data: { href: `https://a.example/b${query}`, width: 1 } }, { type: 2, data: { attributes: { href: `/b${query}` }, textContent: '中文 "x"' } }]
  const head = '{"segment_id":0}\n'
  const bytes = new Uint8Array([1, 2])

  const result = await transport.send([{ event_id: '1' }, [
    [{ type: 'event' }, urls('?c=left-out')],
    [{ type: 'attachment', length: 2 }, bytes],
    [{ type: 'replay_recording', length: 1 }, head + JSON.stringify(recording('?c=left-out'))],
  ]])

  assert.deepEqual(result, { statusCode: 200 })
  const [[header, [event, attachment, replay]]] = sent
  assert.deepEqual(header, { event_id: '1' })
  assert.deepEqual(event, [{ type: 'event' }, urls('')])
  assert.deepEqual(attachment, [{ type: 'attachment', length: 2 }, bytes])
  assert.equal(replay[1], head + JSON.stringify(recording('')))
  assert.equal(replay[0].length, Buffer.byteLength(replay[1]))
})

test('takes the query off a field that holds a URL, whatever its form', async () => {
  const { sent, transport } = createTransport()
  await transport.send([{}, [[{ type: 'event' }, { 'href': '?left-out', 'src': 'a b.png?left-out', 'url': 'c#left-out', 'http.query': '?left-out', 'xlink:href': '#left-out', 'color': '#fff' }]]])
  assert.deepEqual(sent[0][1][0][1], { 'href': '', 'src': 'a b.png', 'url': 'c', 'http.query': '', 'xlink:href': '', 'color': '#fff' })
})

test('sends nothing of what it cannot clean', async () => {
  const { sent, transport } = createTransport()
  const endless = {}
  endless.self = endless
  await assert.rejects(transport.send([{}, [[{ type: 'event' }, endless]]]))
  await assert.rejects(transport.send([{}, [[{ type: 'replay_recording' }, new Uint8Array([1])]]]))
  await assert.rejects(transport.send([{}, [[{ type: 'event' }, '{}']]]))
  assert.equal(sent.length, 0)
})
