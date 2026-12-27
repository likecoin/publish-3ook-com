import { registerHooks } from 'node:module'
import * as vue from 'vue'
import './app-loader.mjs'

/** Lets composables and components run without Nuxt: Vue and `globals` by name, and `mocks` in place of modules. */
export function setUpNuxt({ mocks = {}, globals = {} } = {}) {
  Object.assign(globalThis, vue, globals, { __mocks: mocks })
  registerHooks({
    resolve: (specifier, context, next) => (specifier in mocks
      ? { url: `mock:${specifier}`, shortCircuit: true }
      : next(specifier, context)),
    load(url, context, next) {
      if (!url.startsWith('mock:')) { return next(url, context) }
      const name = JSON.stringify(url.slice('mock:'.length))
      const values = Object.keys(mocks[JSON.parse(name)]).map(key => `export const ${key} = globalThis.__mocks[${name}].${key}`)
      return { format: 'module', shortCircuit: true, source: values.join('\n') }
    },
  })
}

/** Runs a component's script, and gives what its template would have, with refs unwrapped. */
export async function setupOf(path, props) {
  const { default: component } = await import(`~/${path}`)
  const scope = vue.effectScope()
  const state = scope.run(() => vue.proxyRefs(component.setup(vue.reactive(props), { expose() {}, emit() {}, slots: {}, attrs: {} })))
  return { state, stop: () => scope.stop() }
}
