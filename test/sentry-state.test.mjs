import test from 'node:test'
import assert from 'node:assert/strict'

import { createApp, ref } from 'vue'
import { createPinia, defineStore, setActivePinia } from 'pinia'
import { getClient, getCurrentScope, getGlobalScope, getIsolationScope, prepareEvent } from '@sentry/core'
import { createSentryPiniaPlugin } from '@sentry/vue'

import { pickReportedState } from '../app/utils/sentry-state.ts'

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
