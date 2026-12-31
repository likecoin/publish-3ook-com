import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createPdfQueue, guardedPdf } from '../app/utils/pdfQueue.ts'
import { createPace } from '../app/utils/workPace.ts'

test('pages are drawn one at a time, the urgent first, and one that fails holds up none', async () => {
  const queue = createPdfQueue()
  const order = []
  let drawing = 0
  const draw = name => async () => {
    drawing += 1
    assert.equal(drawing, 1)
    await new Promise(resolve => setImmediate(resolve))
    drawing -= 1
    order.push(name)
    if (name === 'b') { throw new Error('b') }
  }
  let isAwaited = false
  const all = [queue(draw('a'), () => false), queue(draw('b'), () => false), queue(draw('c'), () => false), queue(draw('d')), queue(draw('e'), () => isAwaited)]
  // What was begun behind the page is waited for from now on.
  isAwaited = true
  const ends = await Promise.allSettled(all)
  assert.deepEqual(order, ['a', 'd', 'e', 'b', 'c'])
  assert.deepEqual(ends.map(({ status }) => status === 'fulfilled'), [true, false, true, true, true])
})

test('a PDF that is stopped reads and draws no more, and keeps what it can do', async () => {
  const stopping = new AbortController()
  let read = 0
  const source = { numPages: 9, page: async () => { read += 1 }, render: async (number, scale) => [number, scale] }
  const pdf = guardedPdf(source, { queue: createPdfQueue(), signal: stopping.signal })
  assert.deepEqual(await pdf.render(2, 1.5), [2, 1.5])
  assert.equal(pdf.numPages, 9)
  assert.equal('renderWithout' in pdf || 'pictures' in pdf, false)
  const waiting = [pdf.page(1), pdf.page(2)]
  stopping.abort()
  const ends = await Promise.allSettled(waiting)
  assert.equal(ends[1].reason.name, 'AbortError')
  assert.ok(read <= 1)
})

test('the time left is told once there is enough to go by, and rather too long', () => {
  let at = 0
  const pace = createPace(() => at)
  const go = (done, ms) => { at += ms; pace.tell(done) }
  pace.tell(0)
  for (let done = 1; done <= 4; done += 1) { go(done, 3000) }
  assert.equal(pace.left(20), null)
  go(5, 3000)
  assert.equal(pace.left(20), 45000)
  for (let done = 6; done <= 10; done += 1) { go(done, 6000) }
  // The last ones were slower than all.
  assert.equal(pace.left(20), 60000)
  // One that takes far longer makes it anybody's guess.
  at += 60000
  assert.equal(pace.left(20), null)
  pace.reset()
  assert.equal(pace.left(20), null)
  // What was cut out behind the page is told of at once, and says nothing of the rest.
  for (let done = 0; done <= 12; done += 1) { go(done, 1) }
  for (let done = 13; done <= 17; done += 1) { go(done, 3000) }
  assert.equal(pace.left(20), 9000)
  // With nothing left there is no time to tell of.
  assert.equal(pace.left(17), null)
})
