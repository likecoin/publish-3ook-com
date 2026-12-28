import test from 'node:test'
import assert from 'node:assert/strict'
import { setUpNuxt } from './helpers/nuxt.mjs'

setUpNuxt({ mocks: { 'pdfjs-dist': { PagesMapper: { instance: { pagesNumber: 0 } }, GlobalWorkerOptions: {} } } })
const { pdfSource } = await import('~/utils/pdf')

const page = number => ({ view: [0, 0, 100, 200], rotate: 0, ref: { num: number }, getTextContent: async () => ({ items: [{ str: `第${number}頁` }, { type: 'mark' }] }), cleanup: () => {} })
const pdf = { numPages: 2, getPage: async number => page(number) }

test('a page that the PDF lacks is told from one that is there', async () => {
  const source = pdfSource([pdf], undefined, [[1, null, 2]])
  const [first, lacked, last] = await Promise.all([1, 2, 3].map(number => source.page(number)))
  assert.equal(source.numPages, 3)
  assert.equal(lacked.isMissing, true)
  assert.deepEqual([lacked.items, lacked.view], [[], first.view])
  assert.ok(!('isMissing' in first) && !('isMissing' in last))
  assert.deepEqual([first, last].map(({ items }) => items.map(({ str }) => str)), [['第1頁'], ['第2頁']])
})
