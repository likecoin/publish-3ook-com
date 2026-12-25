// Lives outside app/ so Nuxt never auto-imports it into the bundle.
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  joinBookContributorNames,
  listOtherBookContributors,
  resolveBookAuthorSummary,
  resolveBookContributors,
  summarizeBookAuthors,
} from '../app/utils/bookContributor.ts'

test('a book from before the list has its lone author', () => {
  assert.deepEqual(resolveBookContributors({ author: ' 魯迅 ' }), [
    { name: '魯迅', role: 'author', description: '' },
  ])
  assert.deepEqual(resolveBookContributors({ author: { name: '魯迅', description: '作家' } }), [
    { name: '魯迅', role: 'author', description: '作家' },
  ])
  assert.deepEqual(resolveBookContributors({ author: { name: '', description: '' } }), [])
  assert.deepEqual(resolveBookContributors({}), [])
})

test('the list wins over the author it was summarized into', () => {
  const contributors = [
    { name: '陳大文', role: 'author', description: '' },
    { name: '李小明', role: 'translator', description: '譯者' },
  ]
  assert.deepEqual(resolveBookContributors({ author: '陳大文', contributors }), contributors)
})

test('unnamed rows are dropped and unknown roles become other', () => {
  assert.deepEqual(
    resolveBookContributors({
      author: { name: '陳大文', description: '' },
      contributors: [
        { name: ' ', role: 'author', description: 'left blank' },
        { name: '李小明', role: 'ghostwriter' },
      ],
    }),
    [{ name: '李小明', role: 'other', description: '' }],
  )
})

test('only blank rows fall back to the author', () => {
  assert.deepEqual(
    resolveBookContributors({ author: { name: '陳大文' }, contributors: [{ name: '', role: 'author' }] }),
    [{ name: '陳大文', role: 'author', description: '' }],
  )
})

test('names join by the language of the book', () => {
  assert.equal(joinBookContributorNames(['陳大文', '黃欣儀'], 'zh'), '陳大文、黃欣儀')
  assert.equal(joinBookContributorNames(['陳大文', '黃欣儀'], 'zh-TW'), '陳大文、黃欣儀')
  assert.equal(joinBookContributorNames(['Ann Lee', 'Bo Chan'], 'en'), 'Ann Lee, Bo Chan')
  assert.equal(joinBookContributorNames(['Ann Lee', 'Bo Chan']), 'Ann Lee, Bo Chan')
})

test('the author summary leaves other roles out', () => {
  const contributors = [
    { name: '陳大文', role: 'author', description: '香港作家。' },
    { name: '李小明', role: 'translator', description: '譯者。' },
    { name: '黃欣儀', role: 'author', description: '' },
    { name: '張三', role: 'author', description: '詩人。' },
  ]
  assert.deepEqual(summarizeBookAuthors(contributors, 'zh'), {
    name: '陳大文、黃欣儀、張三',
    description: '香港作家。\n\n詩人。',
  })
  assert.deepEqual(summarizeBookAuthors([contributors[1]], 'zh'), { name: '', description: '' })
})

test('other contributors are listed with their roles', () => {
  const contributors = [
    { name: '陳大文', role: 'author', description: '' },
    { name: '李小明', role: 'translator', description: '' },
    { name: '黃欣儀', role: 'illustrator', description: '' },
  ]
  const label = role => ({ translator: '譯者', illustrator: '插畫' })[role]
  assert.equal(listOtherBookContributors({ contributors, language: 'zh' }, label), '李小明 (譯者)、黃欣儀 (插畫)')
  assert.equal(listOtherBookContributors({ contributors: [contributors[0]], language: 'zh' }, label), '')
})

test('a form author summary follows its list and language', () => {
  const contributors = [
    { name: 'Ann Lee', role: 'author', description: '' },
    { name: 'Bo Chan', role: 'author', description: '' },
  ]
  assert.equal(resolveBookAuthorSummary({ author: { name: 'stale' }, contributors, language: 'en' }).name, 'Ann Lee, Bo Chan')
  assert.equal(resolveBookAuthorSummary({ author: { name: '魯迅' }, language: 'zh' }).name, '魯迅')
})
