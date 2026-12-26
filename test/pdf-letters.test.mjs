import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { throughLetters } from '@likecoin/docx-to-epub'
import './helpers/app-loader.mjs'

const { withoutLetters } = await import('../app/utils/pdf.ts')

const require = createRequire(import.meta.url)

/** A page with a red square, a letter drawn as print flattens one over a picture, by an image that shows through it, and a blue square. */
function makePdf() {
  const square = (x, colour) => `q 40 0 0 40 ${x} 20 cm BI /W 1 /H 1 /CS /RGB /BPC 8 /F /AHx ID ${colour}> EI Q\n`
  const content = `${square(10, 'FF0000')}q BT /F 60 Tf 7 Tr 60 20 Td (H) Tj ET ${square(60, '000000')}Q ${square(110, '0000FF')}`
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 160 80]/Contents 4 0 R/Resources<</Font<</F 5 0 R>>>>>>',
    `<</Length ${content.length}>>stream\n${content}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
  ]
  let pdf = '%PDF-1.4\n'
  const places = objects.map((object, i) => {
    const place = pdf.length
    pdf += `${i + 1} 0 obj${object}endobj\n`
    return place
  })
  const end = pdf.length
  pdf += `xref\n0 6\n0000000000 65535 f \n${places.map(place => `${String(place).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${end}\n%%EOF`
  return new TextEncoder().encode(pdf)
}

test('leaves out what shows through letters alone, by the steps pdf.js draws', async () => {
  const { getDocument, OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const { createCanvas } = createRequire(require.resolve('pdfjs-dist/package.json'))('@napi-rs/canvas')
  const task = getDocument({ data: makePdf(), verbosity: 0, standardFontDataUrl: `${require.resolve('pdfjs-dist/package.json').replace('package.json', '')}standard_fonts/` })
  const page = await (await task.promise).getPage(1)
  const draw = async (isWithout) => {
    const canvas = createCanvas(160, 80)
    const operationsFilter = isWithout ? withoutLetters(page, steps => throughLetters(steps, OPS)) : undefined
    await page.render({ canvas, viewport: page.getViewport({ scale: 1 }), intent: 'print', annotationMode: 0, operationsFilter }).promise
    const { data } = canvas.getContext('2d').getImageData(0, 0, 160, 80)
    const count = isOf => Array.from({ length: 160 * 80 }, (_, i) => data.subarray(4 * i, 4 * i + 3)).filter(isOf).length
    return { red: count(([r, g, b]) => r > 200 && g < 50 && b < 50), blue: count(([r, g, b]) => b > 200 && r < 50 && g < 50), black: count(([r, g, b]) => r + g + b < 100) }
  }
  const [whole, without] = [await draw(false), await draw(true)]
  assert.ok(whole.black > 100, 'the letter is drawn')
  assert.deepEqual(without, { ...whole, black: 0 })
  assert.ok(whole.red > 1000 && whole.blue > 1000)
  await task.destroy()
})
