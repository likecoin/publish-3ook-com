import test from 'node:test'
import assert from 'node:assert/strict'
import { setUpNuxt } from './helpers/nuxt.mjs'

let labels = []
setUpNuxt({ globals: { useI18n: () => ({ t: key => key }), useLikeCoApiFetch: () => async () => ({ labels }) } })
const { useHeadingReview } = await import('~/composables/useHeadingReview')

const paragraphs = ['晨霧', '山谷', '樹影在水上。', '木橋'].map((text, index) => ({ index, text, headingLevel: index === 2 ? 0 : 1, inTable: false, styleName: '' }))
/** Lines joined by hand, as a book keeps them. */
function linesOf() {
  const joined = new Set()
  return {
    after: first => first === 0 ? 1 : null,
    isJoined: first => joined.has(first),
    join: (first) => {
      joined.add(first)
      return paragraphs.map(one => one.index === 0 ? { ...one, text: '晨霧山谷' } : one.index === 1 ? { ...one, text: '', headingLevel: 0 } : one)
    },
    part: (first) => {
      joined.delete(first)
      return { paragraphs, apart: [1], others: [] }
    },
  }
}
function reviewOf() {
  const scope = effectScope()
  const headings = scope.run(() => useHeadingReview(ref('')))
  headings.reset(paragraphs, true, new Set(), [], linesOf())
  return { headings, stop: () => scope.stop() }
}
const stateOf = headings => headings.rows.value.map(({ index, level, checked }) => [index, level, checked])

test('lines joined by hand and parted again are each what they were', () => {
  const { headings, stop } = reviewOf()
  headings.setRole(0, 'body')
  headings.setRole(1, 'h2')
  const before = stateOf(headings)
  assert.deepEqual(before[0], [0, 1, false])
  headings.joinNext(0)
  assert.equal(headings.rows.value[0].checked, true)
  headings.part(0)
  assert.deepEqual(stateOf(headings), before)
  stop()
})

test('ticking all leaves what was settled by hand to outlast another look by the AI', async () => {
  const { headings, stop } = reviewOf()
  headings.setRole(0, 'h2')
  headings.setRole(3, 'body')
  headings.setAll(true)
  assert.deepEqual(stateOf(headings), [[0, 2, true], [1, 1, true], [3, 1, true]])
  labels = [{ index: 0, role: 'h1' }]
  await headings.runAi({ isFull: true })
  assert.deepEqual(stateOf(headings)[0], [0, 2, true])
  stop()
})

test('three lines joined in two steps and parted at once are each what they were', () => {
  const scope = effectScope()
  const headings = scope.run(() => useHeadingReview(ref('')))
  const all = ['晨霧', '山谷', '木橋'].map((text, index) => ({ index, text, headingLevel: 1, inTable: false, styleName: '' }))
  const joined = new Set()
  headings.reset(all, true, new Set(), [], {
    after: first => first < 2 ? first + 1 : null,
    isJoined: first => joined.has(first),
    join: (first) => {
      joined.add(first)
      return all
    },
    part: () => {
      joined.clear()
      return { paragraphs: all, apart: [1, 2], others: [] }
    },
  })
  headings.setRole(1, 'body')
  const before = stateOf(headings)
  headings.joinNext(1)
  headings.joinNext(0)
  headings.part(0)
  assert.deepEqual(stateOf(headings), before)
  scope.stop()
})

test('what was decided after lines were joined stands once they are parted', () => {
  const { headings, stop } = reviewOf()
  headings.joinNext(0)
  headings.setAll(false)
  headings.part(0)
  assert.deepEqual(stateOf(headings)[0], [0, 1, false])
  headings.setRole(0, 'h1')
  headings.joinNext(0)
  headings.setRole(0, 'h3')
  headings.part(0)
  assert.deepEqual(stateOf(headings)[0], [0, 3, true])
  stop()
})

test('a title parted that AI names no longer is in the book as the list has it', async () => {
  const lines = ['晨霧', '山谷', '樹影在水上。'].map((text, index) => ({ index, text, headingLevel: 0, inTable: false, styleName: '' }))
  const joined = new Set()
  const scope = effectScope()
  const headings = scope.run(() => useHeadingReview(ref('')))
  headings.reset(lines, false, new Set(), [], {
    after: first => first === 0 ? 1 : null,
    isJoined: first => joined.has(first),
    join: (first) => {
      joined.add(first)
      return lines
    },
    part: (first) => {
      joined.delete(first)
      return { paragraphs: lines, apart: [1], others: [] }
    },
  })
  labels = [{ index: 0, role: 'h1' }, { index: 1, role: 'h1' }]
  await headings.runAi({ isFull: true })
  headings.joinNext(0)
  assert.ok(headings.joined.value.has(0))
  labels = [{ index: 1, role: 'h1' }]
  await headings.runAi({ isFull: true })
  headings.part(0)
  const shown = headings.rows.value.filter(({ checked }) => checked).map(({ index }) => index)
  assert.deepEqual(shown, [0, 1])
  assert.deepEqual(headings.structure.value.filter(({ role }) => role !== 'body').map(({ index }) => index), shown)
  scope.stop()
})

test('AI leaves the numbers over sections as the book has them, and a hand may still change them', async () => {
  const texts = [['山谷', 1], ['1', 2], ['樹影在水上。', 0], ['2', 2], ['漁網', 2], ['木橋', 2], ['3', 0], ['細雨落在屋簷。', 0]]
  const all = texts.map(([text, headingLevel], index) => ({ index, text, headingLevel, inTable: false, styleName: '' }))
  const lines = linesOf()
  const { headings, stop } = reviewOf()
  const read = async (sections, signedTitles = []) => {
    headings.reset(all, false, new Set(), [], lines, { sections: new Set(sections), signedTitles: new Set(signedTitles), repeated: [] })
    await headings.runAi({ isFull: true })
  }
  const roleOf = index => headings.structure.value.find(label => label.index === index)?.role
  const rowOf = index => headings.rows.value.find(row => row.index === index)
  labels = [{ index: 1, role: 'body' }, { index: 3, role: 'h1' }, { index: 4, role: 'body' }, { index: 5, role: 'body' }, { index: 6, role: 'h2' }]

  await read([1, 3, 4, 6], [4])
  assert.deepEqual([rowOf(1), rowOf(3)].map(({ level, checked }) => [level, checked]), [[2, true], [2, true]])
  assert.deepEqual([roleOf(1), roleOf(3)], [undefined, undefined])
  // The title of a signed piece, any other, and a number that is no title in the book are for AI to tell, as before.
  assert.deepEqual([roleOf(4), roleOf(5), roleOf(6)], ['body', 'body', 'h2'])
  headings.setRole(1, 'body')
  headings.setRole(3, 'h3')
  assert.deepEqual([roleOf(1), roleOf(3)], ['body', 'h3'])
  assert.equal(rowOf(1).checked, false)
  await headings.runAi({ isFull: true })
  assert.deepEqual([roleOf(1), roleOf(3)], ['body', 'h3'])

  // Joined to the name of its section, it is a title as others are.
  lines.join(1)
  await read([1, 3])
  assert.deepEqual([roleOf(1), roleOf(3)], ['body', undefined])
  stop()
})
