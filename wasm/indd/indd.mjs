#!/usr/bin/env node
// Converts INDD to IDML with the same module as the website:
//   node wasm/indd/indd.mjs convert <in.indd> <out.idml>
import fs from 'node:fs'
import path from 'node:path'

const [command, input, output, ...rest] = process.argv.slice(2)

function fail(message, code) {
  process.stderr.write(`${message}\n`)
  process.exit(code)
}

if (command !== 'convert' || !input || !output || rest.length) {
  fail('usage: indd.mjs convert <in.indd> <out.idml>', 2)
}
// By identity, not by path: links and letter case can name the same file.
function isSameFile(a, b) {
  const [first, second] = [a, b].map(file => fs.statSync(file, { bigint: true, throwIfNoEntry: false }))
  return !!first && !!second && first.dev === second.dev && first.ino === second.ino
}

if (isSameFile(input, output)) {
  fail('error: the output would overwrite the input', 2)
}

// Node warns that the generated module has no "type"; stderr is for the converter.
process.removeAllListeners('warning')

try {
  const { initSync, convert } = await import('../../app/wasm/indd/indd_wasm.js')
  initSync({ module: fs.readFileSync(new URL('../../app/wasm/indd/indd_wasm_bg.wasm', import.meta.url)) })
  const { idml, warnings } = convert(fs.readFileSync(input), path.basename(input))
  fs.writeFileSync(output, idml)
  for (const warning of warnings) process.stderr.write(`warning: ${warning}\n`)
}
catch (error) {
  fail(`error: ${error instanceof Error ? error.message : error}`, 1)
}
