import test from 'node:test'
import assert from 'node:assert/strict'

import {
  getLocalePreferenceToApply,
  loadLocalePreference,
  saveLocalePreference,
} from '../app/utils/localePreference.ts'

const SUPPORTED = ['en', 'zh']

function stubLocalStorage(t, storage) {
  const original = globalThis.localStorage
  globalThis.localStorage = storage
  t.after(() => { globalThis.localStorage = original })
}

function createMemoryStorage() {
  const items = new Map()
  return {
    getItem: key => (items.has(key) ? items.get(key) : null),
    setItem: (key, value) => { items.set(key, String(value)) },
  }
}

test('applies the saved language when the page opened in another one', () => {
  assert.equal(getLocalePreferenceToApply('en', SUPPORTED, 'zh'), 'zh')
  assert.equal(getLocalePreferenceToApply('zh', SUPPORTED, 'en'), 'en')
})

test('does nothing when the saved language is already showing', () => {
  assert.equal(getLocalePreferenceToApply('zh', SUPPORTED, 'zh'), '')
})

test('does nothing when no language was ever picked', () => {
  assert.equal(getLocalePreferenceToApply('en', SUPPORTED, ''), '')
})

test('ignores a saved language the site no longer supports', () => {
  assert.equal(getLocalePreferenceToApply('en', SUPPORTED, 'ja'), '')
})

test('saves and loads the picked language', (t) => {
  stubLocalStorage(t, createMemoryStorage())
  assert.equal(loadLocalePreference(), '')
  saveLocalePreference('zh')
  assert.equal(loadLocalePreference(), 'zh')
  assert.equal(getLocalePreferenceToApply('en', SUPPORTED), 'zh')
})

test('falls back to no preference when storage is unavailable', (t) => {
  stubLocalStorage(t, {
    getItem() { throw new Error('blocked') },
    setItem() { throw new Error('blocked') },
  })
  assert.doesNotThrow(() => saveLocalePreference('zh'))
  assert.equal(loadLocalePreference(), '')
})
