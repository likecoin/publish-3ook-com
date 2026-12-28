import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FetchError } from 'ofetch'
import * as vue from 'vue'
import { setUpNuxt } from './helpers/nuxt.mjs'

let pagesOf = []
let ask = async () => ({ pictures: [] })
setUpNuxt({
  mocks: {
    '@likecoin/docx-to-epub/idml': {
      pagesToJudge: () => pagesOf,
      pageToJudge: async ({ number }) => ({ page: { number }, items: [], image: new Uint8Array() }),
    },
  },
  globals: { useI18n: () => ({ t: key => key }), useLikeCoApiFetch: () => (...args) => ask(...args) },
})
const { usePictureJudging } = await import('~/composables/usePictureJudging')

async function start(t, pages) {
  pagesOf = pages
  const scope = vue.effectScope()
  t.after(() => scope.stop())
  const pictures = scope.run(() => usePictureJudging(vue.ref(''), async () => ({})))
  await pictures.reset({})
  return pictures
}

test('a book with nothing to judge leaves nothing to decide', async (t) => {
  assert.equal((await start(t, [])).isUndecided.value, false)
})

test('pictures are to be decided on until AI is asked, or they are skipped', async (t) => {
  const skipped = await start(t, [3, 5])
  assert.equal(skipped.isUndecided.value, true)
  skipped.skip()
  assert.equal(skipped.isUndecided.value, false)
  // Those of the next book are to be decided on anew.
  await skipped.reset({})
  assert.equal(skipped.isUndecided.value, true)

  const judged = await start(t, [3, 5])
  await judged.run()
  assert.equal(judged.answered.value, 2)
  assert.equal(judged.isUndecided.value, false)
})

test('AI that fails or is stopped holds nobody up, nor do pages past the most', async (t) => {
  t.after(() => { ask = async () => ({ pictures: [] }) })
  for (const [data, reason] of [[{ error: 'DAILY_QUOTA_EXCEEDED' }, 'quota'], [{ error: 'WALLET_NOT_SET' }, 'wallet'], [{ error: 'INSUFFICIENT_PERMISSION' }, 'permission']]) {
    ask = async () => { throw Object.assign(new FetchError(reason), { statusCode: 403, data }) }
    const pictures = await start(t, [3, 5])
    await pictures.run()
    assert.equal(pictures.failure.value, reason)
    assert.equal(pictures.pending.value.length, 2)
    assert.equal(pictures.isUndecided.value, false)
  }

  const stopped = await start(t, [3, 5])
  ask = async () => { stopped.stop(); throw new Error('stopped') }
  await stopped.run()
  assert.equal(stopped.isUndecided.value, false)

  ask = async () => ({ pictures: [] })
  const many = await start(t, Array.from({ length: 85 }, (_, i) => i + 1))
  await many.run()
  assert.equal(many.beyond.value.length, 5)
  assert.equal(many.isUndecided.value, false)
})
