// Lives outside app/ so Nuxt never auto-imports it into the bundle.
import test from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'

import { FetchError } from 'ofetch'

import {
  aiFailureOf,
  applyEditsToRows,
  blockingItems,
  applyUserEdits,
  canDownload,
  canDownloadPreview,
  chapterGaps,
  chosenCover,
  confirmItems,
  countAiHeadings,
  coverMediaType,
  coverProblem,
  createGeneration,
  cutToUtf16Length,
  groupByCode,
  detectStructure,
  acceptedManuscripts,
  fetchStructureLabels,
  articleSections,
  groupReport,
  headingCandidates,
  manuscriptKind,
  stillRejected,
  flaggedLevels,
  isSameChoices,
  latestByName,
  isTransientError,
  itemKey,
  labelChapterNumbers,
  mergeBatchLabels,
  moveItem,
  outlineFromLabels,
  paragraphOpening,
  contentsPageLines,
  paragraphsForAi,
  suggestSplitLevel,
  withoutHeading,
  toStructureRequest,
  withFourthLevel,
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

test('itemKey separates items by code, paragraph, chapter and detail', () => {
  assert.equal(
    itemKey(item('yellow', 'check', { paragraph: 0, chapter: 'One', detail: 'a' })),
    '["check",0,"One","a"]',
  )
  assert.equal(itemKey(item('yellow', 'check')), '["check",null,null,null]')
  assert.notEqual(
    itemKey(item('yellow', 'check', { detail: 'a:b' })),
    itemKey(item('yellow', 'check', { chapter: 'a', detail: 'b' })),
  )
})

test('items with the same detail in two chapters are confirmed separately', () => {
  const report = [
    item('yellow', 'check-opening-quote', { chapter: 'One', detail: '「' }),
    item('yellow', 'check-opening-quote', { chapter: 'Two', detail: '「' }),
  ]
  const confirmed = new Set([itemKey(report[0])])
  assert.notEqual(itemKey(report[0]), itemKey(report[1]))
  assert.equal(canDownload(report, confirmed), false)
  assert.deepEqual(blockingItems(report, confirmed), [report[1]])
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

const fullPara = (index, text) => ({
  index,
  text,
  styleId: 'Normal',
  styleName: 'Normal',
  headingLevel: 0,
  fontSizePt: 12,
  bold: false,
  centered: false,
  pageBreakBefore: false,
  inTable: false,
  hasImage: false,
})

const httpError = (status, data) => Object.assign(new FetchError(String(status)), { status, statusCode: status, data })

test('toStructureRequest drops styleId and cuts text to 80 code points', () => {
  const emoji = '😀'.repeat(100)
  const { paragraphs } = toStructureRequest([fullPara(3, emoji)])
  assert.equal('styleId' in paragraphs[0], false)
  assert.equal(paragraphs[0].index, 3)
  assert.equal(paragraphs[0].styleName, 'Normal')
  assert.equal(Array.from(paragraphs[0].text).length, 80)
  assert.equal(paragraphs[0].text, '😀'.repeat(80))
})

test('aiFailureOf tells quota and permission apart from other failures', () => {
  assert.equal(aiFailureOf(httpError(403, 'DAILY_QUOTA_EXCEEDED')), 'quota')
  assert.equal(aiFailureOf(httpError(403, { error: 'DAILY_QUOTA_EXCEEDED' })), 'quota')
  assert.equal(aiFailureOf(httpError(403, '{"error":"DAILY_QUOTA_EXCEEDED"}')), 'quota')
  assert.equal(aiFailureOf(httpError(403, 'INSUFFICIENT_PERMISSION')), 'permission')
  assert.equal(aiFailureOf(httpError(401, 'TOKEN_EXPIRED')), 'permission')
  assert.equal(aiFailureOf(httpError(403, 'WALLET_NOT_SET')), 'failed')
  assert.equal(aiFailureOf(httpError(403, 'LIKE_WALLET_NOT_SUPPORTED')), 'failed')
  assert.equal(aiFailureOf(httpError(502, 'DOCX_STRUCTURE_FAILED')), 'failed')
  assert.equal(aiFailureOf(httpError(429, 'Too many requests')), 'failed')
  assert.equal(aiFailureOf(new TypeError('Failed to fetch')), 'failed')
  assert.equal(aiFailureOf(undefined), 'failed')
})

test('fetchStructureLabels sends batches in order and merges them, later batch first', async () => {
  const sent = []
  const replies = [
    [{ index: 0, role: 'h1' }, { index: 1, role: 'h2' }],
    [{ index: 1, role: 'body' }, { index: 2, role: 'h1' }],
  ]
  const progress = []
  const labels = await fetchStructureLabels(
    [[fullPara(0, 'a'), fullPara(1, 'b')], [fullPara(1, 'b'), fullPara(2, 'c')]],
    async (body) => {
      sent.push(body.paragraphs.map(p => p.index))
      return { labels: replies[sent.length - 1] }
    },
    { onBatch: (current, total) => { progress.push(`${current}/${total}`) } },
  )
  assert.deepEqual(sent, [[0, 1], [1, 2]])
  assert.deepEqual(progress, ['1/2', '2/2'])
  assert.deepEqual(labels, [{ index: 0, role: 'h1' }, { index: 1, role: 'body' }, { index: 2, role: 'h1' }])
})

const rateLimited = (headers = {}) => Object.assign(httpError(429, 'Too many requests'), {
  response: { headers: new Headers(headers) },
})

test('fetchStructureLabels waits out a rate limit and retries the same batch', async () => {
  const sent = []
  const waits = []
  const notices = []
  const labels = await fetchStructureLabels(
    [[fullPara(0, 'a')]],
    async (body) => {
      sent.push(body.paragraphs[0].index)
      if (sent.length === 1) { throw rateLimited() }
      if (sent.length === 2) { throw rateLimited({ 'Retry-After': '5' }) }
      return { labels: [{ index: 0, role: 'h1' }] }
    },
    {
      wait: async (ms) => { waits.push(ms) },
      onRateLimit: (seconds) => { notices.push(seconds) },
    },
  )
  assert.deepEqual(sent, [0, 0, 0])
  assert.deepEqual(waits, [61_000, 6_000])
  assert.deepEqual(notices, [61, 6])
  assert.deepEqual(labels, [{ index: 0, role: 'h1' }])
})

test('fetchStructureLabels gives up after two rate-limit retries on one batch', async () => {
  let calls = 0
  await assert.rejects(
    fetchStructureLabels([[fullPara(0, 'a')]], async () => {
      calls += 1
      throw rateLimited()
    }, { wait: async () => {} }),
    error => error.status === 429,
  )
  assert.equal(calls, 3)
})

test('fetchStructureLabels sends nothing more once aborted, even mid-wait', async () => {
  const controller = new AbortController()
  let calls = 0
  const run = detectStructure(
    [[fullPara(0, 'a')], [fullPara(1, 'b')]],
    async () => {
      calls += 1
      throw rateLimited()
    },
    {
      signal: controller.signal,
      wait: (ms, signal) => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason))
        controller.abort()
      }),
    },
  )
  assert.equal(await run, null)
  assert.equal(calls, 1)
})

test('fetchStructureLabels sends no request when aborted before it starts', async () => {
  const controller = new AbortController()
  controller.abort()
  let calls = 0
  const outcome = await detectStructure([[fullPara(0, 'a')]], async () => {
    calls += 1
    return { labels: [] }
  }, { signal: controller.signal })
  assert.equal(outcome, null)
  assert.equal(calls, 0)
})

test('fetchStructureLabels rejects as a whole when a later batch fails', async () => {
  let calls = 0
  await assert.rejects(
    fetchStructureLabels([[fullPara(0, 'a')], [fullPara(1, 'b')]], async () => {
      calls += 1
      if (calls >= 2) { throw httpError(502, 'DOCX_STRUCTURE_FAILED') }
      return { labels: [{ index: 0, role: 'h1' }] }
    }, { wait: async () => {} }),
    error => aiFailureOf(error) === 'failed',
  )
  assert.equal(calls, 4)
})

test('headingCandidates marks AI headings, and applyEditsToRows keeps unticked rows listed', () => {
  const paragraphs = [
    para(0, 'Styled', { headingLevel: 1 }),
    para(1, 'Guessed'),
    para(2, 'Body'),
    para(3, 'Agreed', { headingLevel: 2 }),
  ]
  const labels = [{ index: 1, role: 'h2' }, { index: 3, role: 'h2' }]
  const candidates = headingCandidates(paragraphs, labels)
  assert.deepEqual(candidates, [
    { index: 0, text: 'Styled', level: 1, source: 'word', isHeading: true },
    { index: 1, text: 'Guessed', level: 2, source: 'ai', isHeading: true },
    { index: 3, text: 'Agreed', level: 2, source: 'word', isHeading: true },
  ])
  assert.deepEqual(applyEditsToRows(candidates, new Map([[0, 'body'], [1, 'h3']])), [
    { index: 0, text: 'Styled', level: 1, checked: false, source: 'word', isHeading: true },
    { index: 1, text: 'Guessed', level: 3, checked: true, source: 'ai', isHeading: true },
    { index: 3, text: 'Agreed', level: 2, checked: true, source: 'word', isHeading: true },
  ])
})

test('blockingItems lists red items and unconfirmed yellow ones', () => {
  const report = [
    item('red', 'broken'),
    item('yellow', 'check', { paragraph: 1 }),
    item('yellow', 'check', { paragraph: 2 }),
    item('green', 'done'),
  ]
  assert.deepEqual(blockingItems(report, new Set([itemKey(report[1])])), [report[0], report[2]])
  assert.deepEqual(blockingItems(report.slice(1), new Set(report.map(itemKey))), [])
})

test('moveItem moves one item up or down and leaves the list it was given', () => {
  const items = ['a', 'b', 'c', 'd']
  assert.deepEqual(moveItem(items, 3, 0), ['d', 'a', 'b', 'c'])
  assert.deepEqual(moveItem(items, 0, 2), ['b', 'c', 'a', 'd'])
  assert.deepEqual(items, ['a', 'b', 'c', 'd'])
})

test('manuscriptKind knows an old .doc behind either name, and a .docx with a password', async () => {
  const ole = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]
  const stream = name => [...name].flatMap(char => [char.charCodeAt(0), 0])
  const kind = (name, bytes) => manuscriptKind(new File([new Uint8Array(bytes)], name))
  assert.equal(await kind('book.doc', [...ole, ...stream('WordDocument')]), 'doc')
  assert.equal(await kind('renamed.docx', [...ole, ...stream('WordDocument')]), 'doc')
  assert.equal(await kind('rich-text.doc', [0x7B, 0x5C]), 'doc')
  assert.equal(await kind('secret.docx', [...ole, ...stream('EncryptedPackage')]), 'locked')
  assert.equal(await kind('book.pages', [0x50, 0x4B, 3, 4]), 'other')
})

test('manuscriptKind opens a .docx to tell a damaged one', async () => {
  const kind = bytes => manuscriptKind(new File([bytes], 'Book.DOCX'))
  const zipOf = (files) => {
    const zip = new JSZip()
    for (const [name, text] of Object.entries(files)) { zip.file(name, text) }
    return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
  }
  const body = `<w:document>${Array.from({ length: 2000 }, (_, i) => i * 7919 % 1009).join()}</w:document>`
  const whole = await zipOf({ 'word/document.xml': body })
  const main = '<Relationship Target="/word/document2.xml" Type="http://x/officeDocument" Id="rId1"/>'
  assert.equal(await kind(whole), 'docx')
  assert.equal(await kind(await zipOf({ '_rels/.rels': main, 'word/document2.xml': body })), 'docx')
  for (const [relationship, path] of [
    [`<Relationship Id='r1' Type='http://x/officeDocument' Target='word/document2.xml'/>`, 'word/document2.xml'],
    ['<Relationship Id="r1" Type="http://x/officeDocument" Target="word/document%202.xml"/>', 'word/document 2.xml'],
    ['<Relationship Type="http://x/thumbnail" Target="a.jpg"/><Relationship Type = "http://x/officeDocument" Target = "./word/a&amp;b.xml"/>', 'word/a&b.xml'],
  ]) {
    assert.equal(await kind(await zipOf({ '_rels/.rels': relationship, [path]: body })), 'docx', relationship)
    assert.equal(await kind(await zipOf({ '_rels/.rels': relationship, 'word/other.xml': body })), 'damaged', relationship)
  }
  assert.equal(await kind(new Uint8Array()), 'damaged')
  assert.equal(await kind(new TextEncoder().encode('not a zip')), 'damaged')
  assert.equal(await kind(whole.slice(0, whole.length / 2)), 'damaged')
  assert.equal(await kind(await zipOf({ 'xl/workbook.xml': body })), 'damaged')
  assert.equal(await kind(whole.map((byte, i) => (i > 200 && i < 1200 ? 0xFF : byte))), 'damaged')
})

test('stillRejected holds a refused file until a .docx of its name replaces it', () => {
  const file = (name, kind = 'docx') => ({ name, kind })
  const first = stillRejected([], [file('一.docx'), file('二.doc', 'doc'), file('三.docx', 'doc')])
  assert.deepEqual(first, [file('二.doc', 'doc'), file('三.docx', 'doc')])
  const second = stillRejected(first, [file('一.docx'), file('二.docx')])
  assert.deepEqual(second, [file('三.docx', 'doc')])
  assert.deepEqual(stillRejected(second, [file('一.docx'), file('二.docx'), file('三.docx', 'doc')]), second)
  assert.deepEqual(stillRejected(second, [file('一.docx'), file('二.docx'), file('三.docx')]), [])
})

test('coverMediaType goes by extension and refuses other formats', () => {
  const file = name => ({ name })
  assert.equal(coverMediaType(file('a.JPG')), 'image/jpeg')
  assert.equal(coverMediaType(file('a.jpeg')), 'image/jpeg')
  assert.equal(coverMediaType(file('a.png')), 'image/png')
  assert.equal(coverMediaType(file('a.heic')), null)
  assert.equal(coverMediaType(file('a.webp')), null)
})

test('coverProblem refuses an empty file, and names the format first', () => {
  assert.equal(coverProblem({ name: 'a.jpg', size: 1 }), null)
  assert.equal(coverProblem({ name: 'a.jpg', size: 0 }), 'empty')
  assert.equal(coverProblem({ name: 'a.heic', size: 0 }), 'rejected')
})

test('chosenCover gives the file, or what to say of one that cannot be used', () => {
  const say = (key, { file }) => `${key} ${file}`
  const good = { name: 'a.jpg', size: 1 }
  assert.deepEqual(chosenCover(good, say), { file: good, error: '' })
  assert.deepEqual(chosenCover({ name: 'a.jpg', size: 0 }, say), { file: null, error: 'docx_to_epub.cover_empty a.jpg' })
  assert.deepEqual(chosenCover(null, say), { file: null, error: '' })
})

test('detectStructure discards all labels when any batch fails', async () => {
  let calls = 0
  const outcome = await detectStructure([[fullPara(0, 'a')], [fullPara(1, 'b')]], async () => {
    calls += 1
    if (calls === 2) { throw httpError(403, 'DAILY_QUOTA_EXCEEDED') }
    return { labels: [{ index: 0, role: 'h1' }] }
  })
  assert.deepEqual(outcome, { labels: [], failure: 'quota' })
})

test('detectStructure returns merged labels and no failure on success', async () => {
  const outcome = await detectStructure([[fullPara(0, 'a')]], async () => ({ labels: [{ index: 0, role: 'h2' }] }))
  assert.deepEqual(outcome, { labels: [{ index: 0, role: 'h2' }], failure: null })
})

test('canDownloadPreview refuses red items but allows unconfirmed yellow ones', () => {
  assert.equal(canDownloadPreview([item('yellow', 'check'), item('green', 'done')]), true)
  assert.equal(canDownloadPreview([item('red', 'broken'), item('green', 'done')]), false)
  assert.equal(canDownloadPreview([]), true)
})

test('createGeneration marks a run stale once its inputs change, and only that run', () => {
  const generation = createGeneration()
  const first = generation.start()
  assert.equal(first(), true)
  generation.bump()
  assert.equal(first(), false)
  const second = generation.start()
  assert.equal(second(), true)
  assert.equal(first(), false)
})

test('headingCandidates lists a Word heading the AI demoted as an unticked AI row that can be ticked back', () => {
  const paragraphs = [
    para(0, 'Kept', { headingLevel: 1 }),
    para(1, 'Demoted', { headingLevel: 2 }),
    para(2, 'Plain body'),
    para(3, 'Cell heading', { headingLevel: 1, inTable: true }),
  ]
  const labels = [{ index: 1, role: 'body' }, { index: 2, role: 'body' }, { index: 3, role: 'body' }]
  const candidates = headingCandidates(paragraphs, labels)
  assert.deepEqual(candidates, [
    { index: 0, text: 'Kept', level: 1, source: 'word', isHeading: true },
    { index: 1, text: 'Demoted', level: 2, source: 'ai', isHeading: false },
  ])
  assert.deepEqual(applyEditsToRows(candidates, new Map()).map(row => row.checked), [true, false])
  assert.deepEqual(applyEditsToRows(candidates, new Map([[1, 'h2']])).map(row => row.checked), [true, true])
})

test('groupByCode keeps first-appearance order, and confirmItems adds a whole group', () => {
  const report = [
    item('yellow', 'gap', { paragraph: 1 }),
    item('yellow', 'colour'),
    item('yellow', 'gap', { paragraph: 2 }),
  ]
  const groups = groupByCode(report)
  assert.deepEqual(groups, [
    { code: 'gap', items: [report[0], report[2]] },
    { code: 'colour', items: [report[1]] },
  ])
  const before = new Set([itemKey(report[1])])
  const after = confirmItems(before, groups[0].items)
  assert.deepEqual([...after].sort(), report.map(itemKey).sort())
  assert.equal(before.size, 1)
  assert.equal(canDownload(report, after), true)
})

test('cutToUtf16Length keeps within the UTF-16 limit without splitting a pair', () => {
  assert.equal(cutToUtf16Length('Heading 1', 100), 'Heading 1')
  assert.equal(cutToUtf16Length('a' + '😀'.repeat(60), 100), 'a' + '😀'.repeat(49))
  assert.equal(cutToUtf16Length('😀'.repeat(60), 100).length, 100)
  const { paragraphs } = toStructureRequest([{ ...fullPara(0, 'x'), styleName: '標'.repeat(150) }])
  assert.equal(paragraphs[0].styleName.length, 100)
})

test('isTransientError covers a hidden gateway timeout but no refusal', () => {
  assert.equal(isTransientError(new FetchError('Failed to fetch')), true)
  assert.equal(isTransientError(httpError(504)), true)
  assert.equal(isTransientError(httpError(408)), true)
  assert.equal(isTransientError(httpError(400)), false)
  assert.equal(isTransientError(httpError(403, 'DAILY_QUOTA_EXCEEDED')), false)
})

test('fetchStructureLabels retries only the batch that failed', async () => {
  const sent = []
  const waits = []
  const retries = []
  const labels = await fetchStructureLabels(
    [[fullPara(0, 'a')], [fullPara(1, 'b')]],
    async (body) => {
      const { index } = body.paragraphs[0]
      sent.push(index)
      if (sent.length === 2) { throw new FetchError('Failed to fetch') }
      return { labels: [{ index, role: 'h1' }] }
    },
    { wait: async (ms) => { waits.push(ms) }, onRetry: (current, total) => { retries.push(`${current}/${total}`) } },
  )
  assert.deepEqual(sent, [0, 1, 1])
  assert.deepEqual(waits, [2000])
  assert.deepEqual(retries, ['2/2'])
  assert.deepEqual(labels, [{ index: 0, role: 'h1' }, { index: 1, role: 'h1' }])
})

test('detectStructure resumes at the failed batch, keeping the ones before it', async () => {
  const batches = [[fullPara(0, 'a')], [fullPara(1, 'b')], [fullPara(2, 'c')]]
  const completed = []
  const sent = []
  let isDown = true
  const post = async (body) => {
    const { index } = body.paragraphs[0]
    sent.push(index)
    if (index === 1 && isDown) { throw httpError(403, 'DAILY_QUOTA_EXCEEDED') }
    return { labels: [{ index, role: 'h1' }] }
  }
  assert.deepEqual(await detectStructure(batches, post, { completed }), { labels: [], failure: 'quota' })
  assert.equal(completed.length, 1)
  isDown = false
  const outcome = await detectStructure(batches, post, { completed })
  assert.deepEqual(sent, [0, 1, 1, 2])
  assert.deepEqual(outcome.labels.map(label => label.index), [0, 1, 2])
  assert.equal(outcome.failure, null)
})

test('headingCandidates only suggests when the Word headings are trusted', () => {
  const paragraphs = [
    para(0, '第一章 渡船', { headingLevel: 1 }),
    para(1, '她真的走了。'),
    para(2, '砰！'),
    para(3, '第二章 舊燈塔', { headingLevel: 1 }),
    para(4, '尾聲', { headingLevel: 1 }),
  ]
  const labels = [
    { index: 1, role: 'h1' }, { index: 2, role: 'h1' }, { index: 3, role: 'body' }, { index: 4, role: 'h2' },
  ]
  const candidates = headingCandidates(paragraphs, labels, true)
  assert.deepEqual(applyEditsToRows(candidates, new Map()).map(row => [row.index, row.level, row.checked, row.source]), [
    [0, 1, true, 'word'],
    [1, 1, false, 'ai'],
    [2, 1, false, 'ai'],
    [3, 1, true, 'word'],
    [4, 1, true, 'word'],
  ])
  assert.deepEqual(candidates.map(row => row.suggestion), [undefined, undefined, undefined, 'body', 'h2'])
  assert.equal(applyEditsToRows(candidates, new Map([[1, 'h1']]))[1].checked, true)
})

test('toStructureRequest sends the Word headings with every batch, within the API limits', () => {
  assert.equal('headings' in toStructureRequest([fullPara(0, 'a')]), false)
  const outline = Array.from({ length: 250 }, (_, index) => ({ index, level: 1, text: '章'.repeat(100) }))
  const { headings } = toStructureRequest([fullPara(0, 'a')], outline)
  assert.equal(headings.length, 200)
  assert.deepEqual(headings[0], { index: 0, level: 1, text: '章'.repeat(80) })
})

test('suggestSplitLevel splits at H2 only when no H1 is ticked', () => {
  const row = (level, checked = true) => ({ level, checked })
  assert.equal(suggestSplitLevel([row(2), row(2), row(3)]), 2)
  assert.equal(suggestSplitLevel([row(1, false), row(2)]), 2)
  assert.equal(suggestSplitLevel([row(1), row(2)]), 1)
  assert.equal(suggestSplitLevel([row(2, false)]), 1)
  assert.equal(suggestSplitLevel([row(3)]), 1)
  assert.equal(suggestSplitLevel([]), 1)
})

const TEXT = '雨下了整夜，屋簷的水一直滴到天亮才停。'
const numberedBook = () => ['第一章', TEXT, '第二章', TEXT, '第三章', TEXT, '第五章', TEXT]
  .map((text, index) => fullPara(index, text))

test('labelChapterNumbers adds a chapter the AI missed and evens out a level', () => {
  const labels = [{ index: 0, role: 'h1' }, { index: 4, role: 'h2' }, { index: 6, role: 'h1' }]
  const reviewed = labelChapterNumbers(numberedBook(), labels, false)
  assert.deepEqual(reviewed.labels.map(({ index, role }) => [index, role]), [[0, 'h1'], [2, 'h1'], [4, 'h1'], [6, 'h1']])
  assert.deepEqual([...reviewed.numbered].sort(), [2, 4])
})

test('labelChapterNumbers only suggests when the Word headings are trusted', () => {
  const paragraphs = numberedBook().map(p => (p.index === 0 || p.index === 4 ? { ...p, headingLevel: 1 } : p))
  const { labels } = labelChapterNumbers(paragraphs, [], true)
  const rows = applyEditsToRows(headingCandidates(paragraphs, labels, true), new Map())
  assert.deepEqual(rows.map(row => [row.index, row.checked]), [[0, true], [2, false], [4, true]])
})

test('labelChapterNumbers lists an afterword nothing marks as a heading, unticked', () => {
  const texts = ['第一章', TEXT, '第二章', TEXT, '第三章', TEXT, '後記', TEXT, '後記裏他寫道，雨停了。', TEXT]
  const paragraphs = texts.map((text, index) => ({ ...fullPara(index, text), headingLevel: index < 6 && index % 2 === 0 ? 1 : 0 }))
  for (const isWordTrusted of [true, false]) {
    const { labels, numbered, doubtful } = labelChapterNumbers(paragraphs, [], isWordTrusted)
    assert.deepEqual(labels, [{ index: 6, role: 'h1' }])
    assert.deepEqual([[...numbered], [...doubtful]], [[6], [6]])
  }
  const found = labelChapterNumbers(paragraphs, [{ index: 6, role: 'h1' }], false)
  assert.deepEqual([...found.doubtful], [])
})

test('labelChapterNumbers leaves a line that only ends a part unticked, unless Word made it a heading', () => {
  const texts = ['第一章', TEXT, '第二章', TEXT, '***第一部完***', '第三章', TEXT, '（全書完）']
  const book = styled => texts.map((text, index) => ({ ...fullPara(index, text), headingLevel: styled.includes(index) ? 1 : 0 }))
  const ticked = (paragraphs, aiLabels) => {
    const { labels, doubtful } = labelChapterNumbers(paragraphs, aiLabels, false)
    return headingCandidates(paragraphs, labels).map(({ index, isHeading }) => [index, isHeading && !doubtful.has(index)])
  }
  const labels = [0, 2, 4, 5, 7].map(index => ({ index, role: 'h1' }))
  assert.deepEqual(ticked(book([]), labels), [[0, true], [2, true], [4, false], [5, true], [7, false]])
  assert.deepEqual(ticked(book([4]), labels), [[0, true], [2, true], [4, true], [5, true], [7, false]])
})

test('latestByName lets a PDF saved again take the place of the first', () => {
  const files = [{ name: 'a.pdf', size: 1 }, { name: 'b.pdf', size: 2 }, { name: 'a.pdf', size: 3 }]
  assert.deepEqual(latestByName(files), [{ name: 'a.pdf', size: 3 }, { name: 'b.pdf', size: 2 }])
})

test('flaggedLevels follows each report, so confirming never hides behind a level that emptied', () => {
  const report = levels => levels.map(level => item(level, level))
  assert.deepEqual(flaggedLevels(report(['green', 'yellow', 'red'])), ['red', 'yellow'])
  assert.deepEqual(flaggedLevels(report(['yellow', 'green'])), ['yellow'])
  assert.deepEqual(flaggedLevels(report(['green'])), [])
})

test('isSameChoices tells an answer of none from no answer, whatever the order of ticking', () => {
  const choices = { hasSpacing: true, sceneBreaks: [3, 12] }
  assert.equal(isSameChoices(choices, { sceneBreaks: [12, 3], hasSpacing: true }), true)
  assert.equal(isSameChoices({ hasSpacing: true }, { hasSpacing: true, sceneBreaks: [] }), false)
  assert.equal(isSameChoices({ hasSpacing: true }, { hasSpacing: true, stripTitleMarks: false }), false)
  assert.equal(isSameChoices({ hasSpacing: true }, { hasSpacing: false }), false)
  assert.equal(isSameChoices({ hasSpacing: true, captions: [4, 9] }, { hasSpacing: true, captions: [9, 4] }), true)
  assert.equal(isSameChoices({ hasSpacing: true }, { hasSpacing: true, captions: [4] }), false)
  assert.equal(isSameChoices({ hasSpacing: true }, { hasSpacing: true, dropContentsPages: false }), false)
  assert.equal(isSameChoices({ hasSpacing: true }, { hasSpacing: true, dropTabName: false }), false)
  assert.equal(isSameChoices({ hasSpacing: true }, { hasSpacing: true, notCaptions: [4] }), false)
  assert.equal(isSameChoices({ hasSpacing: true }, { hasSpacing: true, pageBreaks: 'keep' }), false)
  assert.equal(isSameChoices({ hasSpacing: true }, { hasSpacing: true, typedNotes: [] }), false)
  assert.equal(isSameChoices({ hasSpacing: true }, { hasSpacing: true, tablesAsRows: [4] }), false)
  assert.equal(isSameChoices({ hasSpacing: true }, { hasSpacing: true, hasTextOpeners: true }), false)
  assert.equal(isSameChoices({ hasSpacing: true }, { hasSpacing: true, hasTextOpeners: false }), true)
})

test('articleSections counts the H2 of a book whose sections are mostly long, under its H1', () => {
  const book = lengths => lengths.flatMap((length, i) => [
    ...(i % 2 ? [] : [{ text: '部', level: 1 }]), { text: '篇', level: 2 }, { text: '字'.repeat(length) },
  ]).map((para, index) => ({ ...para, index }))
  const count = (paragraphs) => {
    const rows = paragraphs.filter(({ level }) => level).map(({ index, level }) => ({ index, level, checked: true }))
    return articleSections(paragraphs, rows)
  }
  assert.equal(count(book([2000, 3000, 1800, 200])), 4)
  assert.equal(count(book([2000, 3000, 200, 200, 200, 1800])), 0)
  assert.equal(count(book([2000, 3000])), 0)
  assert.equal(count(book([2000, 3000, 1800]).filter(({ level }) => level !== 1)), 0)
})

test('chapterGaps names the headings around a missing chapter, by what is ticked', () => {
  const paragraphs = numberedBook()
  const labels = [0, 2, 4, 6].map(index => ({ index, role: 'h1' }))
  const candidates = headingCandidates(paragraphs, labels)
  assert.deepEqual(chapterGaps(paragraphs, applyEditsToRows(candidates, new Map())), [{ after: '第三章', before: '第五章' }])
  assert.deepEqual(chapterGaps(paragraphs, applyEditsToRows(candidates, new Map([[6, 'body']]))), [])
})

test('labelChapterNumbers finds a whole sequence behind a repeated book name without the AI', () => {
  const paragraphs = Array.from({ length: 4 }, (_, i) => [`渡口紀事──第${i + 1}章──題`, TEXT]).flat()
    .map((text, index) => fullPara(index, text))
  const { labels } = labelChapterNumbers(paragraphs, [], false)
  assert.deepEqual(labels.map(({ index, role }) => [index, role]), [[0, 'h1'], [2, 'h1'], [4, 'h1'], [6, 'h1']])
  assert.deepEqual(chapterGaps(paragraphs, []), [])
})

test('labelChapterNumbers doubts a sentence the AI took for a heading in a numbered book', () => {
  const paragraphs = [...Array.from({ length: 10 }, (_, i) => [`第${i + 1}章`, TEXT]).flat(), '你終於來了。', TEXT]
    .map((text, index) => fullPara(index, text))
  const { doubtful } = labelChapterNumbers(paragraphs, [{ index: 0, role: 'h1' }, { index: 20, role: 'h1' }], false)
  assert.deepEqual([...doubtful], [20])
})

test('contentsPageLines marks a line without a page only where most others have one', () => {
  const odd = lines => contentsPageLines(lines).filter(({ isOdd }) => isOdd).map(({ text }) => text)
  assert.deepEqual(odd(['目錄', '渡口\t3', '本書按年份排列', '燈塔\t12', '後記２０']), ['本書按年份排列'])
  assert.deepEqual(odd(['目錄', '渡口', '燈塔', '後記']), [])
})

test('paragraphOpening shows how a paragraph starts, on one line', () => {
  const paragraphs = [fullPara(0, ' 雨下了\n整夜 '), fullPara(1, '字'.repeat(16)), fullPara(2, '')]
  assert.equal(paragraphOpening(paragraphs, 0), '雨下了 整夜')
  assert.equal(paragraphOpening(paragraphs, 1), `${'字'.repeat(15)}⋯⋯`)
  assert.equal(paragraphOpening(paragraphs, 2), '')
  assert.equal(paragraphOpening(paragraphs, 9), '')
})

test('labelChapterNumbers doubts a lone series label Word styles as a chapter', () => {
  const texts = ['第一集', ...Array.from({ length: 4 }, (_, i) => [`第${i + 1}章`, TEXT]).flat()]
  const paragraphs = texts.map((text, index) => ({ ...fullPara(index, text), headingLevel: index ? 0 : 1 }))
  const { labels, doubtful } = labelChapterNumbers(paragraphs, [], false)
  assert.deepEqual([...doubtful], [0])
  assert.deepEqual(labels.map(({ index }) => index), [1, 3, 5, 7])
})

test('paragraphsForAi leaves out blanks and tables but keeps a page break', () => {
  const paragraphs = [
    fullPara(0, '甲'), fullPara(1, ' '), { ...fullPara(2, ''), pageBreakBefore: true }, { ...fullPara(3, '格'), inTable: true },
  ]
  assert.deepEqual(paragraphsForAi(paragraphs).map(p => p.index), [0, 2])
})

test('fetchStructureLabels runs several batches at once and keeps their order', async () => {
  const batches = ['a', 'b', 'c', 'd'].map((text, index) => [fullPara(index, text)])
  const pending = []
  const run = fetchStructureLabels(batches, body => new Promise((resolve) => {
    pending.push(() => resolve({ labels: [{ index: body.paragraphs[0].index, role: 'h1' }] }))
  }), { concurrency: 3 })
  await new Promise(resolve => setTimeout(resolve))
  assert.equal(pending.length, 3)
  pending[2](); pending[1](); pending[0]()
  await new Promise(resolve => setTimeout(resolve))
  assert.equal(pending.length, 4)
  pending[3]()
  assert.deepEqual((await run).map(label => label.index), [0, 1, 2, 3])
})

test('fetchStructureLabels keeps batches that finish beside a failed one, and resumes only the rest', async () => {
  const batches = ['a', 'b', 'c', 'd'].map((text, index) => [fullPara(index, text)])
  const completed = []
  const sent = []
  let isDown = true
  const post = async (body) => {
    const { index } = body.paragraphs[0]
    sent.push(index)
    if (isDown && index === 0) { throw Object.assign(new Error('quota'), { statusCode: 400 }) }
    return { labels: [{ index, role: 'h1' }] }
  }
  await assert.rejects(fetchStructureLabels(batches, post, { completed, concurrency: 2 }))
  assert.ok(!completed[0] && completed[1])
  isDown = false
  sent.length = 0
  const labels = await fetchStructureLabels(batches, post, { completed, concurrency: 2 })
  assert.ok(!sent.includes(1))
  assert.deepEqual(labels.map(label => label.index), [0, 1, 2, 3])
})

test('paragraphsForAi sends only likely titles once the numbering accounts for the chapters', () => {
  const body = '雨下了整夜，屋簷的水一直滴到天亮才停。'
  const chapters = Array.from({ length: 12 }, (_, i) => [`第${i + 1}章 渡口`, body, body, body]).flat()
  const texts = ['楔子', body, body, ...chapters, '「走吧」', body, '番外 燈塔', body, body]
  const paragraphs = texts.map((text, index) => fullPara(index, text))
  const sent = paragraphsForAi(paragraphs, { isFull: false }).map(p => p.text)
  assert.ok(sent.includes('楔子') && sent.includes('番外 燈塔'))
  assert.ok(!sent.includes('「走吧」'))
  assert.equal(sent.length, 14 * 2)
  assert.equal(paragraphsForAi(paragraphs).length, texts.length)
  // A chapter missing from the count may be worded some other way, so AI reads everything.
  const holed = paragraphs.filter(p => !p.text.startsWith('第5章'))
  assert.equal(paragraphsForAi(holed, { isFull: false }).length, holed.length)
})

test('countAiHeadings counts as worked out only what starts out ticked', () => {
  const row = (source, isHeading, extra = {}) => ({ index: 0, text: '渡口', level: 1, source, isHeading, ...extra })
  const rows = [row('ai', true), row('number', true), row('ai', false), row('word', true)]
  assert.deepEqual(countAiHeadings(rows), { all: 3, ticked: 2 })
  // Word's own headings stay ticked whatever AI makes of them.
  assert.deepEqual(countAiHeadings([row('word', true, { suggestion: 'h2' }), row('ai', false)]), { all: 2, ticked: 0 })
})

test('the API is sent no fourth level, which it refuses', () => {
  const para = (index, headingLevel) => ({ index, headingLevel, text: `題${index}`, styleId: '', styleName: '', fontSizePt: 10, bold: false, centered: false, pageBreakBefore: false, inTable: false, hasImage: false })
  const body = toStructureRequest([para(0, 4), para(1, 0)], [{ index: 0, level: 4, text: '甲' }, { index: 1, level: 3, text: '乙' }])
  assert.deepEqual(body.paragraphs.map(({ headingLevel }) => headingLevel), [3, 0])
  assert.deepEqual(body.headings.map(({ index }) => index), [1])
  const labels = [{ index: 0, role: 'h3' }, { index: 1, role: 'h3' }]
  assert.deepEqual(withFourthLevel(labels, [para(0, 4), para(1, 0)]).map(({ role }) => role), ['h4', 'h3'])
})

test('a numbered title missed among those of the fourth level is one of them', () => {
  const texts = ['第一節 山', '晨霧籠罩山谷，牧人趕着羊群走過。', '第二節 水', '晨霧籠罩山谷，牧人趕着羊群走過。', '第三節 木', '晨霧籠罩山谷，牧人趕着羊群走過。', '第四節 石', '晨霧籠罩山谷，牧人趕着羊群走過。']
  const paragraphs = texts.map((text, index) => ({ index, text, headingLevel: index % 2 || index === 4 ? 0 : 4, styleId: '', styleName: '', fontSizePt: 10, bold: false, centered: false, pageBreakBefore: false, inTable: false, hasImage: false }))
  assert.deepEqual(labelChapterNumbers(paragraphs, [], false).labels, [{ index: 4, role: 'h4' }])
})

test('withoutHeading leaves out a tab name to be dropped, so that the chapters under it are the top level', () => {
  const chapters = [para(1, '第一章 山', { headingLevel: 2 }), para(2, '第二章 水', { headingLevel: 2 }), para(3, '分頁 1')]
  const analysisOf = paragraphs => ({
    paragraphs,
    outline: paragraphs.filter(p => p.headingLevel).map(({ index, text, headingLevel }) => ({ index, text, level: headingLevel })),
    headingsConsistent: true,
  })
  // Of any style, a title's too, which has no level; and with whatever space Word has in it.
  for (const tab of [para(0, '分頁 1', { headingLevel: 1 }), para(0, '分頁 1'), para(0, ' 分頁\u00A0 1', { headingLevel: 1 })]) {
    const left = withoutHeading(analysisOf([tab, ...chapters]), '分頁 1')
    assert.deepEqual(left.paragraphs.map(p => [p.index, p.text, p.headingLevel]), [[0, '', 0], [1, '第一章 山', 2], [2, '第二章 水', 2], [3, '分頁 1', 0]])
    assert.deepEqual(left.outline.map(({ index }) => index), [1, 2])
    assert.equal(left.headingsConsistent, true)
    // One lone section is no set of chapters, once the tab name no longer passes for one.
    assert.equal(withoutHeading(analysisOf([tab, chapters[0]]), '分頁 1').headingsConsistent, false)
  }
  const analysis = analysisOf(chapters)
  assert.equal(withoutHeading(analysis, '分頁 2'), analysis)
})

test('fetchStructureLabels does not wait out a rate limit once another batch has failed for good', async () => {
  let calls = 0
  await assert.rejects(
    fetchStructureLabels([[fullPara(0, 'a')], [fullPara(1, 'b')]], async ({ paragraphs }) => {
      calls += 1
      if (!paragraphs[0].index) { throw rateLimited() }
      await new Promise(resolve => setTimeout(resolve, 5))
      throw httpError(403, 'DAILY_QUOTA_EXCEEDED')
    }, { concurrency: 2 }),
    error => error.statusCode === 403 || error.status === 403,
  )
  assert.equal(calls, 2)
})

test('acceptedManuscripts takes the last of a name, and none that was refused', () => {
  const file = (name, text) => new File([text], name, { lastModified: 1 })
  const [old, next, other] = [file('01.docx', 'a'), file('01.docx', 'bb'), file('02.docx', 'c')]
  const docx = one => ({ file: one, kind: 'docx' })
  assert.deepEqual(acceptedManuscripts([docx(old), docx(other), docx(next)]), { files: [next, other], replaced: ['01.docx'] })
  assert.deepEqual(acceptedManuscripts([docx(old), { file: next, kind: 'locked' }]), { files: [old], replaced: [] })
  assert.deepEqual(acceptedManuscripts([docx(old), docx(file('01.docx', 'a'))]).replaced, [])
})

test('fetchStructureLabels needs no AbortSignal.any, which older browsers lack', async (t) => {
  t.mock.method(AbortSignal, 'any', () => { throw new TypeError('AbortSignal.any is not a function') })
  const labels = await fetchStructureLabels([[fullPara(0, 'a')]], async () => ({ labels: [{ index: 0, role: 'h1' }] }), { signal: new AbortController().signal })
  assert.deepEqual(labels, [{ index: 0, role: 'h1' }])
})
