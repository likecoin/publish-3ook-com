// Lives outside app/ so Nuxt never auto-imports it into the bundle.
import './helpers/app-loader.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { computed, effectScope, shallowRef } from 'vue'

const PAGE = `<Page Self="p" Name="1" GeometricBounds="0 0 600 400" ItemTransform="1 0 0 1 0 0"/>`
const SPREAD = `<idPkg:Spread xmlns:idPkg="http://ns.adobe.com/AdobeInDesign/idml/1.0/packaging"><Spread Self="s" ItemTransform="1 0 0 1 0 0">${PAGE}</Spread></idPkg:Spread>`
async function idmlOfOnePage() {
  const zip = new JSZip()
  zip.file('designmap.xml', `<Document xmlns:idPkg="http://ns.adobe.com/AdobeInDesign/idml/1.0/packaging"><idPkg:Spread src="Spreads/Spread_s.xml"/></Document>`)
  zip.file('Spreads/Spread_s.xml', SPREAD)
  for (const name of ['Styles', 'Graphic', 'Fonts', 'Preferences']) { zip.file(`Resources/${name}.xml`, `<${name}/>`) }
  return zip.generateAsync({ type: 'uint8array' })
}
const NO_PAGES = { numPages: 0 }

let look
// The composable leans on Nuxt auto-imports, so provide them before loading it.
Object.assign(globalThis, {
  computed,
  shallowRef,
  onScopeDispose: () => {},
  useWholePdf: () => {
    const whole = shallowRef(null)
    return {
      whole,
      answered: shallowRef(new Set()),
      reset: () => {},
      read: async () => { whole.value = { count: 9, refusal: null, withText: new Set() } },
      find: async () => ({ ranges: [{ from: 1, to: 1 }, { from: 2, to: 2 }], places: [[], []] }),
      look: (...given) => look(...given),
      textOf: () => NO_PAGES,
      takenBy: ({ range }) => ({ own: [range.from], added: [], unsure: [] }),
      questionsOf: () => [],
      sparesOf: () => [],
    }
  },
})
const { useInddFiles } = await import('../app/composables/useInddFiles.ts')

test('pages that fail to be read as they are changed leave the files as they were, to be tried again', async () => {
  const idml = await idmlOfOnePage()
  const document = { numPages: 9, cleanup: async () => {}, destroy: () => {} }
  const files = effectScope().run(() => useInddFiles({
    readIndd: async () => ({ idml, warnings: [] }),
    openPdf: async () => ({ document, trims: new Map() }),
    onCompare: () => {},
  }))
  const [indds, pdf] = [[new File(['a'], '01.indd'), new File(['b'], '02.indd')], new File(['c'], 'book.pdf')]
  files.keep([...indds, pdf])
  await files.check(indds, [pdf], { isCurrent: () => true, onStep: () => {} })
  const before = files.plan.value
  assert.deepEqual(before.map(({ range }) => range.from), [1, 2])

  look = async () => { throw new Error('page 5 is damaged') }
  await assert.rejects(files.setRange(1, { from: 5, to: 5 }), /page 5 is damaged/)
  assert.equal(files.plan.value, before)
  assert.equal(files.refusals.value.get(indds[1]), 1, 'the fields are to show it again')

  look = async () => {}
  await files.setRange(1, { from: 5, to: 5 })
  assert.deepEqual(files.plan.value.map(({ range }) => range.from), [1, 5])
  // Past the end of the PDF.
  await files.setRange(1, { from: 9, to: 10 })
  assert.deepEqual(files.plan.value.map(({ range }) => range.from), [1, 5])
})
