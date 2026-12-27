import test from 'node:test'
import assert from 'node:assert/strict'

import { openPictures, pagesToDescribe, withAsked, withTyped } from '../app/utils/inddDescriptions.ts'
import { minutesForPages } from '../app/utils/inddToEpub.ts'

const picture = (id, number, description = '') => ({ id, number, description })
const NONE = new Map()

test('only pictures without words of anyone are asked about, a page once for all of them', () => {
  const pictures = [picture('a', 3), picture('b', 3), picture('c', 2), picture('d', 5, '木橋'), picture('e', 7)]
  assert.deepEqual(pagesToDescribe(pictures, new Map([['e', { text: '', isByUser: true }]]), NONE, 80), { pending: [2, 3], beyond: [] })
})

test('no more pages are sent than there is room for, and those left are told', () => {
  const pictures = [1, 2, 3].map(n => picture(`p${n}`, n))
  assert.deepEqual(pagesToDescribe(pictures, NONE, NONE, 2), { pending: [1, 2], beyond: [3] })
  assert.deepEqual(pagesToDescribe(pictures, NONE, NONE, -1), { pending: [], beyond: [1, 2, 3] })
})

test('a page without an answer is asked about again and counts once; one answered or refused is not', () => {
  const pictures = [1, 2, 3].map(n => picture(`p${n}`, n))
  let asked = withAsked(NONE, 1, ['p1'], 'unanswered')
  asked = withAsked(asked, 2, ['p2'], 'refused')
  asked = withAsked(asked, 3, ['p3'], 'settled')
  assert.deepEqual(pagesToDescribe(pictures, NONE, asked, 0), { pending: [1], beyond: [] })
  assert.equal(withAsked(asked, 1, ['p1'], 'settled').get(1).sent, 1)
})

test('a picture that comes to a page asked about before is asked about, which counts again', () => {
  const asked = withAsked(NONE, 1, ['a'], 'settled')
  const pictures = [picture('a', 1), picture('b', 1)]
  assert.deepEqual(openPictures(pictures, NONE, asked).map(({ id }) => id), ['b'])
  assert.deepEqual(pagesToDescribe(pictures, NONE, asked, 0).beyond, [1])
  assert.equal(withAsked(asked, 1, ['b'], 'settled').get(1).sent, 2)
})

test('what is typed stands as the words of whoever typed it, and what is left as it was does not', () => {
  const told = new Map([['a', { text: '木橋' }], ['b', { text: '山谷' }]])
  const out = withTyped(told, [picture('a', 1, '木橋'), picture('b', 1, '山谷'), picture('c', 2)], { a: ' 木橋 ', b: '', c: '一人  過橋' })
  assert.deepEqual([...out], [['a', { text: '木橋' }], ['b', { text: '', isByUser: true }], ['c', { text: '一人 過橋', isByUser: true }]])
})

test('the longest time goes by three pages at once', () => {
  assert.deepEqual([1, 3, 4, 80].map(minutesForPages), [1, 1, 2, 21])
})
