import test from 'node:test'
import assert from 'node:assert/strict'
import * as vue from 'vue'
import { setUpNuxt } from './helpers/nuxt.mjs'

setUpNuxt({ globals: { useI18n: () => ({ t: key => key }) } })
const { useInddQuestions } = await import('~/composables/useInddQuestions')

/** A book of chapters alone, whose imprint has the title and the author, with what is asked of it. */
function ask(t, { contentsLevel = 1, date } = {}) {
  const infos = [0, 1].map(index => ({ index, text: `第${index}章`, headingLevel: 1 }))
  const book = vue.shallowRef({
    infos, contentsLevel, contents: new Set(), listed: new Set([0, 1]), report: [], jacket: [], parts: [],
    paragraphs: infos.map(({ index }) => ({ page: index, place: { page: index } })),
    print: [0, 1].map(number => ({ letters: '', number })),
    match: { offset: 0 }, lettering: [], ornaments: [], stray: [], skipped: [], pictures: new Map(),
    titleGroups: [{ id: 0, level: 1, own: [0, 1] }],
    named: { title: '山谷', author: '漁人', date },
  })
  const rows = vue.ref(infos.map(({ index, text }) => ({ index, text, level: 1, checked: true, role: 'chapter' })))
  const headings = {
    rows, listed: rows, main: rows, imprint: vue.ref(new Set()), levels: vue.ref([1, 1]), toldLevels: vue.ref([1, 2]), navLevels: vue.ref([1, 2]),
    setRoles: (own, role) => { rows.value = rows.value.map(row => own.includes(row.index) ? { ...row, role, level: 2, checked: role !== 'body' } : row) },
  }
  const scope = vue.effectScope()
  t.after(() => scope.stop())
  return scope.run(() => useInddQuestions(book, vue.ref({ title: '山谷', author: '漁人' }), headings, vue.ref([])))
}

test('all is said to match only where the imprint and the printed contents bear it out', (t) => {
  assert.equal(ask(t).isMatched.value, true)
  assert.equal(ask(t, { contentsLevel: null }).isMatched.value, false)
  assert.equal(ask(t, { date: '2026-12' }).isMatched.value, false)
})

test('all is said to match no more once a level or how deep the contents go is changed', (t) => {
  const moved = ask(t)
  moved.setGroupLevel(0, 2)
  assert.equal(moved.isMatched.value, false)
  const dropped = ask(t)
  dropped.setGroupLevel(0, 0)
  assert.equal(dropped.isMatched.value, false)
  const deeper = ask(t)
  deeper.navLevel.value = 2
  assert.equal(deeper.isMatched.value, false)
  deeper.navLevel.value = 1
  assert.equal(deeper.isMatched.value, true)
})
