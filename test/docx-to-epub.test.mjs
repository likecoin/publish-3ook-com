// Lives outside app/ so Nuxt never auto-imports it into the bundle.
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  applyUserEdits,
  canDownload,
  groupReport,
  itemKey,
  mergeBatchLabels,
  outlineFromLabels,
} from '../app/utils/docxToEpub.ts'

const item = (level, code, extra = {}) => ({ level, code, message: code, ...extra })

const para = (index, text, extra = {}) => ({ index, text, headingLevel: 0, inTable: false, ...extra })

test('canDownload refuses any red item, even with everything confirmed', () => {
  const report = [item('red', 'broken'), item('yellow', 'check')]
  assert.equal(canDownload(report, new Set(report.map(itemKey))), false)
})

test('canDownload waits until every yellow item is confirmed', () => {
  const report = [
    item('yellow', 'check', { paragraph: 1 }),
    item('yellow', 'check', { paragraph: 2 }),
    item('green', 'done'),
  ]
  assert.equal(canDownload(report, new Set()), false)
  assert.equal(canDownload(report, new Set([itemKey(report[0])])), false)
  assert.equal(canDownload(report, new Set([itemKey(report[0]), itemKey(report[1])])), true)
})

test('canDownload allows a report with nothing to confirm', () => {
  assert.equal(canDownload([], new Set()), true)
  assert.equal(canDownload([item('green', 'done')], new Set()), true)
})

test('itemKey separates items by code, paragraph and detail', () => {
  assert.equal(itemKey(item('yellow', 'check', { paragraph: 0, detail: 'a' })), 'check:0:a')
  assert.equal(itemKey(item('yellow', 'check')), 'check::')
})

test('groupReport splits items by level and keeps their order', () => {
  const report = [item('green', 'a'), item('red', 'b'), item('yellow', 'c'), item('red', 'd')]
  assert.deepEqual(groupReport(report), {
    red: [report[1], report[3]],
    yellow: [report[2]],
    green: [report[0]],
  })
})

test('mergeBatchLabels takes the later batch where batches overlap', () => {
  assert.deepEqual(
    mergeBatchLabels([
      [{ index: 5, role: 'h1' }, { index: 6, role: 'h2' }],
      [{ index: 5, role: 'body' }, { index: 2, role: 'h1' }],
    ]),
    [{ index: 2, role: 'h1' }, { index: 5, role: 'body' }, { index: 6, role: 'h2' }],
  )
})

test('applyUserEdits overrides and adds roles without touching its input', () => {
  const labels = [{ index: 1, role: 'h1', reason: 'large' }, { index: 3, role: 'h2' }]
  assert.deepEqual(
    applyUserEdits(labels, new Map([[3, 'body'], [2, 'h3']])),
    [{ index: 1, role: 'h1', reason: 'large' }, { index: 2, role: 'h3' }, { index: 3, role: 'body' }],
  )
  assert.equal(labels[1].role, 'h2')
})

test('outlineFromLabels lists only h1 to h3, in document order', () => {
  const paragraphs = [para(0, 'One'), para(1, 'Text'), para(2, 'Two'), para(3, 'Three')]
  const labels = [
    { index: 3, role: 'h3' },
    { index: 1, role: 'body' },
    { index: 0, role: 'h1' },
    { index: 2, role: 'h2' },
    { index: 9, role: 'h1' },
  ]
  assert.deepEqual(outlineFromLabels(paragraphs, labels), [
    { index: 0, level: 1, text: 'One' },
    { index: 2, level: 2, text: 'Two' },
    { index: 3, level: 3, text: 'Three' },
  ])
})

test('outlineFromLabels keeps the Word level where no label overrides it', () => {
  const paragraphs = [
    para(0, 'Word heading', { headingLevel: 1 }),
    para(1, 'Demoted', { headingLevel: 2 }),
    para(2, ' ', { headingLevel: 1 }),
    para(3, 'Cell', { inTable: true }),
  ]
  const labels = [{ index: 1, role: 'body' }, { index: 3, role: 'h1' }]
  assert.deepEqual(outlineFromLabels(paragraphs, labels), [
    { index: 0, level: 1, text: 'Word heading' },
  ])
})
