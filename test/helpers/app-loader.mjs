// Lets node --test import modules under app/ that plain Node cannot:
// `~/` and extensionless specifiers, TypeScript enums, and SFC script blocks.
import fs from 'node:fs'
import { registerHooks } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import ts from 'typescript'
import { compileScript, parse } from 'vue/compiler-sfc'

const APP_DIR = path.join(import.meta.dirname, '../../app')
const APP_URL = pathToFileURL(`${APP_DIR}/`).href

function findSourceFile(basePath) {
  return [basePath, `${basePath}.ts`, path.join(basePath, 'index.ts')]
    .find(candidate => fs.statSync(candidate, { throwIfNoEntry: false })?.isFile())
}

function resolveAppPath(specifier, parentURL) {
  if (specifier.startsWith('~/')) { return path.join(APP_DIR, specifier.slice(2)) }
  if (specifier.startsWith('.') && parentURL?.startsWith(APP_URL)) {
    return fileURLToPath(new URL(specifier, parentURL))
  }
  return undefined
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    const appPath = resolveAppPath(specifier, context.parentURL)
    const file = appPath && findSourceFile(appPath)
    return nextResolve(file ? pathToFileURL(file).href : specifier, context)
  },
  load(url, context, nextLoad) {
    if (!url.startsWith(APP_URL) || !/\.(ts|vue)$/.test(url)) { return nextLoad(url, context) }
    const filename = fileURLToPath(url)
    let code = fs.readFileSync(filename, 'utf8')
    if (filename.endsWith('.vue')) {
      code = compileScript(parse(code, { filename }).descriptor, { id: filename }).content
    }
    const { outputText } = ts.transpileModule(code, {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext },
    })
    return { format: 'module', source: outputText, shortCircuit: true }
  },
})
