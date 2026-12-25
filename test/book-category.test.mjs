// Lives outside app/ so Nuxt never auto-imports it into the bundle.
import test from 'node:test'
import assert from 'node:assert/strict'

import { BOOK_CATEGORIES } from '../app/constant/bookCategories.ts'
import { getBookCategoryName, resolveBookCategory, resolveBookGenres } from '../app/utils/bookCategory.ts'

const resolve = input => resolveBookCategory(input, BOOK_CATEGORIES)

test('a blank cell sets no category', () => {
  assert.equal(resolve(undefined), undefined)
  assert.equal(resolve(''), undefined)
  assert.equal(resolve('   '), undefined)
})

test('the stored value, which is also the English name, resolves in any case', () => {
  assert.equal(resolve('Fiction'), 'Fiction')
  assert.equal(resolve('  fiction '), 'Fiction')
  assert.equal(resolve('SELF-HELP'), 'Self-Help')
})

test('the Chinese name resolves to the stored value', () => {
  assert.equal(resolve('小說'), 'Fiction')
  assert.equal(resolve(' 身心靈 '), 'Mind, Body, Spirit')
})

// The page language picks the menu names but never narrows what a CSV may use.
test('either name resolves whichever locale the menu shows', () => {
  for (const locale of ['en', 'zh']) {
    const shown = getBookCategoryName(BOOK_CATEGORIES.find(c => c.value === 'Fiction'), locale)
    assert.equal(resolve(shown), 'Fiction')
  }
  assert.equal(getBookCategoryName(BOOK_CATEGORIES[0], 'en'), BOOK_CATEGORIES[0].value)
  assert.equal(getBookCategoryName(BOOK_CATEGORIES[0], 'zh'), BOOK_CATEGORIES[0].zh)
})

// The comma inside "Mind, Body, Spirit" is why a cell holds one category only.
test('a value containing a comma is one category, not a list', () => {
  assert.equal(resolve('Mind, Body, Spirit'), 'Mind, Body, Spirit')
  assert.equal(resolve('Fiction,Self-Help'), undefined)
})

test('an unknown category does not resolve', () => {
  assert.equal(resolve('Novels'), undefined)
  assert.equal(resolve('小'), undefined)
})

test('every name maps back to exactly one category', () => {
  const names = BOOK_CATEGORIES.flatMap(c => [c.value.toLowerCase(), c.zh])
  assert.equal(new Set(names).size, names.length)
  for (const category of BOOK_CATEGORIES) {
    assert.equal(resolve(category.value), category.value)
    assert.equal(resolve(category.zh), category.value)
  }
})

const genresOf = (genre, genres) => resolveBookGenres({ genre, genres }, 3)

test('a book from before multiple categories has its one genre as the list', () => {
  assert.deepEqual(genresOf('Fiction', undefined), ['Fiction'])
  assert.deepEqual(genresOf('', undefined), [])
  assert.deepEqual(genresOf(undefined, 'Fiction'), [])
})

test('the list is trimmed, deduped and capped', () => {
  assert.deepEqual(
    genresOf('Fiction', ['Fiction', ' History ', 'Fiction', '', 7, 'Poetry', 'Travel']),
    ['Fiction', 'History', 'Poetry'],
  )
})

test('a primary written on its own replaces the first entry', () => {
  assert.deepEqual(genresOf('Travel', ['Fiction', 'History']), ['Travel', 'History'])
  assert.deepEqual(genresOf('Travel', []), ['Travel'])
})

// Staging a store genre and then putting the chain's back must be a round trip.
test('a primary already in the list swaps places, so undoing it restores the order', () => {
  const chain = ['Fiction', 'History', 'Poetry']
  assert.deepEqual(genresOf('Poetry', chain), ['Poetry', 'History', 'Fiction'])
  assert.deepEqual(genresOf('Fiction', chain), chain)
})

test('the input list is left untouched', () => {
  const genres = ['Fiction', 'History']
  genresOf('History', genres)
  assert.deepEqual(genres, ['Fiction', 'History'])
})
