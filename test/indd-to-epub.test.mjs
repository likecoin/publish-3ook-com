import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { FetchError, ofetch } from 'ofetch'

import { applyUserEdits, cleanMeta, confirmedTitles, detectStructure, isPdfRefused, keptEdits, outlineFromLabels } from '../app/utils/docxToEpub.ts'
import { addedRows, alikeGroups, isCredit, isPdfFileName, isSpoken, judgePages, isNeverListed, isNumberAlone, isUnlisted, levelToStart, linesWith, possibleGroups, possibleRows, reviewTitles, searchLines, stageShown, suggestSplitLevels } from '../app/utils/inddToEpub.ts'

test('isPdfFileName goes by the extension, whatever its case', () => {
  assert.equal(isPdfFileName('book.PDF'), true)
  assert.equal(isPdfFileName('book.pdf.zip'), false)
})

test('stageShown goes on to the next stage once all of one are done', () => {
  assert.deepEqual(stageShown({ stage: 'cut-plates', done: 85, total: 86 }), { stage: 'cut-plates', count: { done: 85, total: 86 } })
  assert.deepEqual(stageShown({ stage: 'cut-plates', done: 86, total: 86 }), { stage: 'write', count: null })
  assert.deepEqual(stageShown({ stage: 'read-texts', done: 3, total: 3 }), { stage: 'read-signs', count: null })
  assert.deepEqual(stageShown({ stage: 'write' }), { stage: 'write', count: null })
})

const lines = n => Array.from({ length: n }, (_, index) => ({ index, text: `第${index}行` }))

test('possibleRows lists what may be titles unticked, less what is listed already', () => {
  const rows = possibleRows([{ id: 1, own: [1, 3] }, { id: 2, own: [2] }, { id: 9, own: [9] }], lines(5), [{ index: 3 }])
  assert.deepEqual(rows.map(({ index, level, isHeading, possible }) => [index, level, isHeading, possible]), [[1, 2, false, 1], [2, 1, false, 2]])
})

test('possibleRows goes by the indexes of lines, some of which are left out', () => {
  const rows = possibleRows([{ id: 3, own: [3, 4] }], lines(5).filter(({ index }) => index !== 1 && index !== 4).map(one => ({ ...one, text: `第${one.index}行` })), [])
  assert.deepEqual(rows.map(({ index, text }) => [index, text]), [[3, '第3行']])
})

test('possibleGroups parts them by group only where there are too many to go through', () => {
  const rowsOf = n => possibleRows([{ id: 0, own: lines(n).map(({ index }) => index).slice(0, -1) }, { id: n - 1, own: [n - 1] }], lines(n), [])
  assert.deepEqual(possibleGroups(rowsOf(30)), [])
  assert.deepEqual(possibleGroups([...rowsOf(31), { index: 50 }]).map(({ id, rows }) => [id, rows.length]), [[0, 30], [30, 1]])
})

test('addedRows lists what was picked by hand, less what is listed or joined to another since', () => {
  const rows = addedRows(new Map([[1, 2], [2, 1], [9, 1]]), lines(5), [{ index: 2 }])
  assert.deepEqual(rows, [{ index: 1, text: '第1行', level: 2, source: 'number', isHeading: true, isAdded: true }])
})

test('linesWith finds lines whatever their spaces and signs, the short ones first', () => {
  const text = searchLines(['他說起山谷的燈火，'.repeat(9), '山谷　的燈', '山谷的燈', '山谷的燈', 'The Lamp'].map((one, index) => ({ index, text: one, inTable: index === 3 })))
  assert.deepEqual(linesWith('「山谷的燈」', text, []).map(({ index }) => index), [1, 2, 0])
  assert.deepEqual(linesWith('山谷的燈', text, [{ index: 1 }]).map(({ index }) => index), [2, 0])
  assert.deepEqual(linesWith('the lamp', text, []).map(({ index }) => index), [4])
  assert.equal(linesWith('台上', searchLines([{ index: 0, text: '臺上' }]), []).length, 1)
  assert.deepEqual(linesWith(' 、', text, []), [])
})

test('levelToStart follows a title set alike, or the one before', () => {
  const text = [['a', 20], ['b', 14], ['c', 14], ['d', 10], ['b', 14]].map(([styleName, fontSizePt], index) => ({ index, text: '', styleName, fontSizePt, bold: false, centered: false }))
  const rows = [{ index: 0, level: 1, checked: true }, { index: 1, level: 3, checked: true }, { index: 2, level: 2, checked: false }]
  assert.deepEqual([4, 3].map(index => levelToStart(index, rows, text)), [3, 3])
  assert.equal(levelToStart(0, [], text), 1)
})

test('confirmedTitles keeps what was ticked by hand and AI names no longer', () => {
  const row = (index, checked) => ({ index, text: `第${index}行`, level: 2, source: 'ai', isHeading: true, checked })
  const rows = [row(0, true), row(1, true), row(2, false), row(3, true)]
  assert.deepEqual(confirmedTitles(rows, new Set([0, 1, 2]), [{ index: 0 }]), [{ index: 1, text: '第1行', level: 2, source: 'ai', isHeading: true }])
})

// A reply as AI has been seen to give it, taking a line of dialogue for a title.
const SAID = '「殺人是一門藝術。」'
const review = async (lines, isTrusted, reply) => {
  const paragraphs = lines.map(([text, headingLevel = 0], index) => ({ index, text, headingLevel, inTable: false, fontSizePt: 10, bold: false, centered: false, pageBreakBefore: headingLevel > 0, styleName: '' }))
  const { labels } = await detectStructure([paragraphs], async () => ({ labels: reply }))
  const { candidates, labels: settled } = reviewTitles(paragraphs, labels, isTrusted)
  const outline = edits => outlineFromLabels(paragraphs, applyUserEdits(settled, edits)).map(({ text }) => text)
  return { ticked: candidates.filter(row => row.isHeading).map(({ text }) => text), listed: candidates.map(({ text }) => text), outline }
}

test('what AI adds to a full run of chapters is only suggested, a line of dialogue among it', async () => {
  const lines = [['一', 1], ['正文。'], ['二', 1], [SAID], ['木橋'], ['三', 1]]
  const got = await review(lines, true, [{ index: 0, role: 'h1' }, { index: 2, role: 'body' }, { index: 3, role: 'h2' }, { index: 4, role: 'h2' }])
  assert.deepEqual(got.ticked, ['一', '二', '三'])
  assert.deepEqual(got.outline(new Map()), ['一', '二', '三'])
  assert.deepEqual(got.listed, ['一', '二', SAID, '木橋', '三'])
  // Whoever makes the book may still have it.
  assert.deepEqual(got.outline(new Map([[4, 'h2']])), ['一', '二', '木橋', '三'])
})

test('in a book without numbered chapters AI titles start ticked, but never a sentence', async () => {
  const lines = [['山谷'], ['正文。'], [SAID], ['誰在敲鐘？'], ['第一章　誰在敲鐘？'], ['鐘聲'], ['為甚麼？', 1]]
  const got = await review(lines, false, [0, 2, 3, 4, 5].map(index => ({ index, role: 'h1' })))
  assert.deepEqual(got.ticked, ['山谷', '第一章　誰在敲鐘？', '鐘聲', '為甚麼？'])
  assert.deepEqual(got.outline(new Map()), got.ticked)
  assert.equal(got.listed.length, 6)
  assert.ok(got.outline(new Map([[3, 'h1']])).includes('誰在敲鐘？'))
})

test('what AI takes for a title starts unticked where the book ends with it, save for the imprint', () => {
  const paragraphs = ['楔子', '晨霧裏，牧人想起一個名字——', '《木橋》', '出版：測試出版社'].map((text, index) => ({ index, text, headingLevel: 0, inTable: false, hasImage: false, fontSizePt: 10, bold: false, centered: false, pageBreakBefore: false, styleName: '' }))
  const labels = [0, 2].map(index => ({ index, role: 'h1' }))
  const ticked = (imprint, own = paragraphs) => reviewTitles(own, labels, false, imprint).candidates.map(row => row.isHeading)
  assert.deepEqual(ticked(new Set([3])), [true, false])
  assert.deepEqual(ticked(new Set()), [true, true])
  assert.deepEqual(ticked(new Set(), paragraphs.slice(0, 3)), [true, false])
  // Those of the file itself stand.
  assert.deepEqual(ticked(new Set([3]), paragraphs.map(one => (one.index === 2 ? { ...one, headingLevel: 1 } : one))), [true, true])
})

test('a numbered chapter starts ticked however its name reads, whether the numbers or AI told of it', async () => {
  const lines = [['山谷：第一章：晨霧'], ['正文。'], ['山谷：第二章：誰在敲鐘？'], ['正文。'], ['山谷：第三章：細雨']]
  for (const reply of [[], [0, 2, 4].map(index => ({ index, role: 'h1' }))]) {
    assert.deepEqual((await review(lines, false, reply)).ticked, [0, 2, 4].map(index => lines[index][0]))
  }
})

test('a number before a name tells a title, and not a sentence that happens to open with one', async () => {
  const lines = [['一、山谷'], ['二、誰在敲鐘？'], ['四、細雨'], ['第一回見面是甚麼時候？']]
  assert.deepEqual((await review(lines, false, lines.map((_, index) => ({ index, role: 'h1' })))).ticked, ['一、山谷', '二、誰在敲鐘？', '四、細雨'])
})

test('isSpoken tells sentences and quotations from titles', () => {
  for (const text of [SAID, '殺人是一門藝術。', '「走吧！」', '真的嗎?', '「山谷」', '“The valley”', '‘Come in’', '「走吧」「好」', '「他說「好」」', 'He never came back.']) { assert.equal(isSpoken(text), true, text) }
  for (const text of ['山谷', '「山谷」與「鐘聲」', '《山谷》', '如果⋯⋯', '一', 'Martin Luther King Jr.', 'The End.', 'Chapter 1']) { assert.equal(isSpoken(text), false, text) }
})

test('isCredit tells the names of authors from titles', async () => {
  for (const text of ['文／牧人甲（某刊總編）', '牧人甲 著', '牧人甲　著　牧人乙　譯', '作者：牧人甲、牧人乙', 'John Shepherd／著', '譯者：約翰．牧人']) { assert.equal(isCredit(text), true, text) }
  for (const text of ['牧人甲', '山谷名著', '文學與山谷', '原著', '作者的話', '山谷／鐘聲', '攝影：光與影的藝術', '文字：漢字的起源', '香港 攝影', '第一章 翻譯', '第三章　主編', '第一　編', '第12 編', `文／${'山谷'.repeat(20)}`]) { assert.equal(isCredit(text), false, text) }
  assert.equal(isCredit('／牧人甲', '山谷的早晨'), true)
  // The name of a chapter in two languages.
  assert.equal(isCredit('／德國', 'Germany'), false)
  const { ticked } = await review([['山谷'], ['文／牧人甲'], ['晨光照着山谷。']], false, [{ index: 0, role: 'h1' }, { index: 1, role: 'h2' }])
  assert.deepEqual(ticked, ['山谷'])
  // Set as large as a title, the file itself seems to say it is one.
  for (const isTrusted of [false, true]) {
    const book = await review([['牧人甲 著', 3], ['第一章　山谷', 1], ['晨光照着山谷。']], isTrusted, [])
    assert.deepEqual([book.ticked, book.outline(new Map())], [['第一章　山谷'], ['第一章　山谷']])
    assert.deepEqual(book.outline(new Map([[0, 'h3']])), ['牧人甲 著', '第一章　山谷'])
    // Past the title page, what the file says is a title stands.
    const later = await review([['山谷', 1], ['晨光照着山谷。'.repeat(10)], ['攝影：光與影', 1], ['晨光照着山谷。']], isTrusted, [])
    assert.deepEqual(later.ticked, ['山谷', '攝影：光與影'])
    const short = await review([['山谷', 1], ['晨光照着山谷，牧人趕着羊群走過了村口的木橋。'], ['攝影：光與影', 1], ['晨光照着山谷。']], isTrusted, [])
    assert.deepEqual(short.ticked, ['山谷', '攝影：光與影'])
    const praised = await review([['山谷', 1], ['一本好書。'], ['攝影：光與影', 1], ['晨光照着山谷。']], isTrusted, [])
    assert.deepEqual(praised.ticked, ['山谷'])
  }
})

test('keptEdits keeps what was turned down by hand for when AI names it again', () => {
  const edits = new Map([[0, 'h1'], [1, 'h1'], [2, 'body'], [3, 'body']])
  assert.deepEqual([...keptEdits(edits, new Set([0, 1, 2]), [{ index: 0 }])], [[0, 'h1'], [2, 'body']])
})

test('isPdfRefused tells a bad PDF from what else can fail on the way', () => {
  const named = name => Object.assign(new Error('x'), { name })
  assert.deepEqual(['PasswordException', 'InvalidPDFException', 'UnknownErrorException'].map(name => isPdfRefused(named(name))), [true, true, true])
  assert.deepEqual([new TypeError('Failed to fetch'), new RangeError('allocation failed'), undefined].map(isPdfRefused), [false, false, false])
})

test('cleanMeta drops the fields left empty', () => {
  assert.deepEqual(cleanMeta({ title: ' 書 ', author: '甲', publisher: ' ', tags: ['a'] }), { title: '書', author: '甲', tags: ['a'] })
  assert.deepEqual(cleanMeta({ title: '書', author: '甲', producer: '  ' }), { title: '書', author: '甲' })
})

// Shows each page to a made-up AI, which answers or throws as `ask` says.
async function judge(numbers, ask, { prepare, signal = new AbortController().signal, onAnswer, wait } = {}) {
  const answers = []
  const waits = []
  const failure = await judgePages(numbers, {
    prepare: prepare ?? (async number => ({ page: number, items: [], image: new Uint8Array() })),
    ask,
    signal,
    onAnswer: (number, answer) => {
      answers.push([number, answer?.reply])
      onAnswer?.(number)
    },
    wait: wait ?? (async (ms) => { waits.push(ms) }),
  })
  return { answers: answers.sort((a, b) => a[0] - b[0]), waits, failure }
}
const refused = (status, data) => Object.assign(new FetchError('refused'), { status, statusCode: status, data })

test('judgePages asks up to three times more for a page that fails, ever later, then goes on without it', async () => {
  const asked = []
  const { answers, waits, failure } = await judge([1, 2, 3, 4], async ({ page }) => {
    asked.push(page)
    if (page === 2 || (page === 3 && asked.filter(one => one === 3).length < 4)) { throw refused(page === 2 ? 502 : 504) }
    return `第${page}頁`
  })
  assert.deepEqual(answers, [[1, '第1頁'], [2, null], [3, '第3頁'], [4, '第4頁']])
  assert.deepEqual([1, 2, 3, 4].map(page => asked.filter(one => one === page).length), [1, 4, 4, 1])
  assert.deepEqual(waits.sort((a, b) => a - b), [2000, 2000, 5000, 5000, 10000, 10000])
  assert.equal(failure, null)
})

test('judgePages asks again 40 times at most for one book', async () => {
  const asked = []
  const numbers = Array.from({ length: 80 }, (_, i) => i + 1)
  const { answers, failure } = await judge(numbers, async ({ page }) => {
    asked.push(page)
    if (page % 3 === 0) { throw refused(502) }
    return 'ok'
  })
  assert.equal(failure, null)
  assert.equal(asked.length, 80 + 40)
  assert.deepEqual(answers.filter(([, reply]) => reply === null).map(([page]) => page), numbers.filter(page => page % 3 === 0))
})

test('judgePages takes five pages in a row without an answer for a service that is down', async () => {
  const asked = new Set()
  const { answers, failure } = await judge(Array.from({ length: 20 }, (_, i) => i + 1), async ({ page }) => {
    asked.add(page)
    if (page > 2) { throw refused(503) }
    return 'ok'
  })
  assert.equal(failure, 'unavailable')
  assert.deepEqual(answers.slice(0, 2), [[1, 'ok'], [2, 'ok']])
  // Those not sent have no answer either, which the report then says.
  assert.deepEqual(answers.slice(2), Array.from({ length: 18 }, (_, i) => [i + 3, null]))
  assert.ok(asked.size <= 2 + 5 + 2)
})

test('judgePages does not take a page that is refused as it is for a service that is down', async () => {
  const { failure } = await judge(Array.from({ length: 12 }, (_, i) => i + 1), async ({ page }) => {
    throw refused(page % 2 === 0 ? 400 : 502)
  }, { wait: async () => {} })
  assert.equal(failure, null)
})

test('judgePages gives up on a reply that never comes, asks three times more, then goes on without the page', async (t) => {
  const limits = []
  const timeout = AbortSignal.timeout.bind(AbortSignal)
  t.mock.method(AbortSignal, 'timeout', (ms) => {
    limits.push(ms)
    // Long enough for the page that is answered, on a busy computer too.
    return timeout(1000)
  })
  const asked = []
  const server = createServer((request, response) => {
    asked.push(request.url)
    if (request.url === '/2') { response.end('ok') }
  })
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve) })
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const { answers, waits, failure } = await judge([1, 2], ({ page }, signal) => ofetch(`http://127.0.0.1:${server.address().port}/${page}`, { method: 'POST', signal }))
  assert.deepEqual([answers, failure], [[[1, null], [2, 'ok']], null])
  assert.deepEqual(asked.sort(), ['/1', '/1', '/1', '/1', '/2'])
  assert.deepEqual([limits, waits], [[65000, 65000, 65000, 65000, 65000], [2000, 5000, 10000]])
})

test('judgePages does not ask again for a page that is refused as it is', async () => {
  let asked = 0
  const { answers } = await judge([1], async () => {
    asked += 1
    throw refused(400)
  })
  assert.deepEqual([asked, answers], [1, [[1, null]]])
  // As by a proxy, for what is on the page.
  const { answers: others, failure } = await judge([1, 2], async ({ page }) => {
    if (page === 1) { throw refused(403, '<html>') }
    return 'ok'
  })
  assert.deepEqual([others, failure], [[[1, null], [2, 'ok']], null])
})

test('judgePages tells a page that is refused for good from one that had no answer', async () => {
  const told = new Map()
  await judgePages([1, 2, 3, 4], {
    prepare: async number => ({ page: number, items: [], image: new Uint8Array() }),
    ask: async ({ page }) => { throw refused({ 1: 400, 2: 429, 3: 502, 4: 403 }[page]) },
    signal: new AbortController().signal,
    onAnswer: (number, answer) => { told.set(number, answer) },
    wait: async () => {},
  })
  assert.deepEqual(told.get(1), { page: 1, reply: null, isRefused: true })
  assert.deepEqual([2, 3, 4].map(number => told.get(number)), [2, 3, 4].map(page => ({ page, reply: null })))
})

test('judgePages does not send a page with nothing in question', async () => {
  const { answers } = await judge([1], async () => assert.fail('sent'), { prepare: async () => null })
  assert.deepEqual(answers, [[1, undefined]])
})

test('judgePages ends at a quota used up, keeping the answers there are', async () => {
  const asked = []
  const { answers, failure } = await judge([1, 2, 3, 4, 5, 6, 7, 8], async ({ page }) => {
    asked.push(page)
    if (page > 1) { throw refused(403, 'DAILY_QUOTA_EXCEEDED') }
    return 'ok'
  })
  assert.equal(failure, 'quota')
  assert.deepEqual(answers, [[1, 'ok']])
  assert.ok(asked.length < 8)
})

test('judgePages ends at a login too old or a wallet that is refused, which no page would get past', async () => {
  for (const [status, data, expected] of [[401, 'TOKEN_EXPIRED', 'permission'], [403, 'LIKE_WALLET_NOT_SUPPORTED', 'wallet']]) {
    let asked = 0
    const { answers, failure } = await judge([1, 2, 3, 4, 5, 6, 7, 8], async () => {
      asked += 1
      throw refused(status, data)
    })
    assert.deepEqual([answers, failure], [[], expected])
    assert.ok(asked <= 3)
  }
})

test('judgePages goes on past pages that cannot be drawn, more than are judged at once', async () => {
  const answers = []
  const prepare = async (number) => {
    if (number <= 4) { throw new Error('no memory') }
    return { page: number, items: [], image: new Uint8Array() }
  }
  await assert.rejects(judge([1, 2, 3, 4, 5, 6], async () => 'ok', { prepare, onAnswer: number => answers.push(number) }), /no memory/)
  assert.deepEqual(answers.sort(), [5, 6])
})

test('judgePages does not ask again for a page once another has ended the run', async () => {
  const asked = []
  const { failure } = await judge([1, 2], async ({ page }) => {
    asked.push(page)
    if (page === 1) { throw refused(502) }
    throw refused(403, 'DAILY_QUOTA_EXCEEDED')
  }, { wait: () => new Promise((resolve) => { setTimeout(resolve, 10) }) })
  assert.deepEqual([asked, failure], [[1, 2], 'quota'])
})

test('judgePages stops when told to, keeping the answers there are', async () => {
  const controller = new AbortController()
  const { answers, failure } = await judge([1, 2, 3, 4, 5, 6], (shown, signal) => (shown.page === 1
    ? Promise.resolve('ok')
    : new Promise((_, reject) => { signal.addEventListener('abort', () => reject(signal.reason)) })
  ), { signal: controller.signal, onAnswer: () => controller.abort() })
  assert.deepEqual([answers, failure], [[[1, 'ok']], null])
})

test('judgePages draws one page at a time and tells of one that cannot be drawn', async () => {
  let drawing = 0
  const prepare = async (number) => {
    drawing += 1
    assert.equal(drawing, 1)
    await new Promise((resolve) => { setTimeout(resolve, 1) })
    drawing -= 1
    if (number === 5) { throw new Error('no memory') }
    return { page: number, items: [], image: new Uint8Array() }
  }
  await judge([1, 2, 3, 4], async () => 'ok', { prepare })
  await assert.rejects(judge([4, 5], async () => 'ok', { prepare }), /no memory/)
})

/** Time that passes only while everything waits, so that minutes take no time. */
function createTime() {
  let now = 0
  const timers = []
  const sleep = ms => new Promise((resolve) => { timers.push({ at: now + ms, resolve }) })
  async function runUntil(done) {
    let isDone = false
    done.finally(() => { isDone = true }).catch(() => {})
    for (;;) {
      await new Promise((resolve) => { setImmediate(resolve) })
      if (isDone) { return done }
      const next = timers.reduce((first, one) => (one.at < first.at ? one : first))
      timers.splice(timers.indexOf(next), 1)
      now = next.at
      next.resolve()
    }
  }
  return { now: () => now, sleep, runUntil }
}

for (const status of [429, 502]) {
  test(`judgePages asks for six pages at once, and from the first ${status} on for no more than three`, async () => {
    const { now, sleep, runUntil } = createTime()
    const numbers = Array.from({ length: 40 }, (_, i) => i + 1)
    const seen = []
    let atOnce = 0
    let refusedAt = null
    const { answers, failure } = await runUntil(judge(numbers, async ({ page }) => {
      atOnce += 1
      seen.push({ at: now(), atOnce })
      await sleep(8000 + page)
      atOnce -= 1
      if (page === 9 && refusedAt === null) {
        refusedAt = now()
        throw refused(status)
      }
      return 'ok'
    }, { wait: sleep }))
    assert.deepEqual([answers, failure], [numbers.map(page => [page, 'ok']), null])
    assert.equal(Math.max(...seen.filter(({ at }) => at < refusedAt).map(one => one.atOnce)), 6)
    // Those asked before are waited for, and it does not go up again, however long it goes well.
    const after = seen.filter(({ at }) => at > refusedAt)
    assert.ok(after.length > 20)
    assert.equal(Math.max(...after.map(one => one.atOnce)), 3)
  })
}

test('judgePages gets over a break of the network that all the pages at hand fall into', async () => {
  const { now, sleep, runUntil } = createTime()
  const numbers = Array.from({ length: 20 }, (_, i) => i + 1)
  const { answers, failure } = await runUntil(judge(numbers, async () => {
    if (now() < 20000) { throw new FetchError('no response') }
    await sleep(8000)
    return 'ok'
  }, { wait: sleep }))
  assert.equal(failure, null)
  assert.equal(answers.filter(([, reply]) => reply === null).length, 3)
})

test('two books judged at once by one account get past the 60 requests a minute of the server', async () => {
  const { now, sleep, runUntil } = createTime()
  let window = { from: 0, count: 0 }
  let turnedDown = 0
  const ask = async () => {
    if (now() - window.from >= 60000) { window = { from: now(), count: 0 } }
    window.count += 1
    if (window.count > 60) {
      turnedDown += 1
      throw refused(429)
    }
    // Faster than AI is, so that they do go over it.
    await sleep(4000)
    return 'ok'
  }
  const numbers = Array.from({ length: 80 }, (_, i) => i + 1)
  const books = await runUntil(Promise.all([judge(numbers, ask, { wait: sleep }), judge(numbers, ask, { wait: sleep })]))
  assert.ok(turnedDown > 0)
  for (const { answers, failure } of books) { assert.deepEqual([answers, failure], [numbers.map(page => [page, 'ok']), null]) }
})

const TEXT = '晨霧籠罩山谷，牧人趕着羊群走過木橋。'.repeat(20)
// "1" for a title of that level, "/2" for one that opens a page, "-" for text, "~" for a line or two.
const splitLevels = (spec) => {
  const paragraphs = spec.split(' ').map((one, index) => ({ index, level: Number(one.replace('/', '')) || 0, text: one === '-' ? TEXT : one === '~' ? '牧人的山谷' : '木橋', pageBreakBefore: one.startsWith('/') }))
  return suggestSplitLevels(paragraphs.filter(({ level }) => level).map(({ index, level }) => ({ index, level, checked: true })), paragraphs)
}

test('suggestSplitLevels takes the level of the chapters, and what stands over them', () => {
  // The title page is no chapter.
  assert.deepEqual(splitLevels('1 ~ /2 - /2 - /2 -'), [2])
  assert.deepEqual(splitLevels('1 ~ /2 - 3 - 3 - /2 - 3 -'), [2])
  assert.deepEqual(splitLevels('2 - 2 - 2 -'), [2])
  assert.deepEqual(splitLevels('3 - 3 -'), [3])
  // The first chapter of a part may begin on the page of the part.
  assert.deepEqual(splitLevels('1 ~ /2 3 - /3 - /3 - /2 3 - /3 - /3 -'), [2])
  // Parts with nothing in them but their pieces, and pieces that each open a page.
  assert.deepEqual(splitLevels('/1 ~ 2 - 2 - /1 ~ 2 - 2 -'), [1, 2])
  assert.deepEqual(splitLevels('/1 - /2 - /2 - /1 - /2 -'), [1, 2])
  assert.deepEqual(splitLevels('/1 - 2 - 2 - /1 - 2 -'), [1])
  assert.deepEqual(splitLevels('/1 - /1 - /1 -'), [1])
  // Chapters that begin with a small title at once are whole, unless each of those has a page too.
  assert.deepEqual(splitLevels('/1 /2 3 - 3 - /2 3 - 3 - /1 /2 3 - 3 -'), [1, 2])
  assert.deepEqual(splitLevels('/1 /2 /3 - /3 - /1 /2 /3 - /3 -'), [1, 2])
  assert.deepEqual(splitLevels('-'), [1])
})

test('suggestSplitLevels leaves out what is not ticked', () => {
  const paragraphs = [0, 1, 2, 3].map(index => ({ index, text: index % 2 ? TEXT : '木橋', pageBreakBefore: true }))
  assert.deepEqual(suggestSplitLevels([{ index: 0, level: 1, checked: false }, { index: 2, level: 2, checked: true }], paragraphs), [2])
})

test('isNeverListed keeps the numbers of sections out of the contents unless they are put at the top', () => {
  assert.deepEqual([{ isSection: true, level: 2 }, { isSection: true, level: 1 }, { isSection: true, isSigned: true, level: 2 }, { level: 2 }].map(isNeverListed), [true, false, false, false])
})

test('isUnlisted has the title of a signed piece only in contents that are to have them', () => {
  const signed = { isSection: true, isSigned: true, level: 2 }
  assert.deepEqual([[2, true], [2, false], [1, true]].map(([depth, isSignedIn]) => isUnlisted(signed, depth, isSignedIn)), [false, true, true])
  assert.deepEqual([[2, false], [1, false]].map(([depth, isSignedIn]) => isUnlisted({ level: 2 }, depth, isSignedIn)), [false, true])
  assert.equal(isUnlisted({ isSection: true, level: 2 }, 4, true), true)
})

test('a number alone is told from a title with a number in it', () => {
  for (const text of ['21', ' ２１ ', '— 7 —', '3.']) { assert.equal(isNumberAlone(text), true, text) }
  for (const text of ['1994年', '第3章', '3 木橋', '1984 1985', '', '——']) { assert.equal(isNumberAlone(text), false, text) }
})

test('titles set alike are ticked as a whole, but not one alone, nor lines of which few are titles', () => {
  const rows = [[1, 1, true], [2, undefined, true], [3, 1, true], [4, 4, true], [5, 5, true], [6, 5, false], [7, 1, false]]
    .map(([index, alike, isHeading]) => ({ index, text: '山谷', level: 2, source: 'word', isHeading, ...(alike && { alike }) }))
  assert.deepEqual(alikeGroups(rows).map(({ id, rows }) => [id, rows.map(({ index }) => index)]), [[1, [1, 3, 7]]])
})

test('a number alone that only AI calls a title is listed unticked, and stays out of the book', () => {
  const paragraphs = [['山谷', 1], ['21', 0], ['細雨落在屋簷，久久不停。', 0], ['木橋', 0], ['22', 2], ['樹影在水上。', 0]].map(([text, headingLevel], index) => ({ index, text, headingLevel, inTable: false, styleName: '' }))
  const { candidates, labels } = reviewTitles(paragraphs, [{ index: 1, role: 'h1' }, { index: 3, role: 'h2' }], false)
  assert.deepEqual(candidates.map(({ index, isHeading }) => [index, isHeading]), [[0, true], [1, false], [3, true], [4, true]])
  assert.equal(labels.find(({ index }) => index === 1).role, 'body')
})
