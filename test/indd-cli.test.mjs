// Lives outside app/ so Nuxt never auto-imports it into the bundle.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const CLI = path.join(fileURLToPath(import.meta.url), '../../wasm/indd/indd.mjs')
const run = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' })

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'indd-cli-'))
  t.after(() => fs.rmSync(dir, { recursive: true }))
  return dir
}

test('a file that cannot be converted exits with 1 and writes nothing', (t) => {
  const dir = tempDir(t)
  const input = path.join(dir, 'a.indd')
  const output = path.join(dir, 'a.idml')
  fs.writeFileSync(input, Buffer.alloc(8192))
  const { status, stdout, stderr } = run('convert', input, output)
  assert.equal(status, 1)
  assert.equal(stdout, '')
  assert.equal(stderr, 'error: not an INDD file\n')
  assert.equal(fs.existsSync(output), false)
})

test('a path that cannot be read gives one line, not a stack trace', (t) => {
  const loop = path.join(tempDir(t), 'loop.indd')
  fs.symlinkSync(loop, loop)
  const { status, stderr } = run('convert', loop, `${loop}.idml`)
  assert.equal(status, 1)
  assert.match(stderr, /^error: ELOOP.*\n$/)
})

test('wrong arguments exit with 2, and the input is never overwritten', (t) => {
  const dir = tempDir(t)
  const input = path.join(dir, 'a.indd')
  fs.writeFileSync(input, 'x')
  fs.symlinkSync(input, path.join(dir, 'symlink.idml'))
  fs.linkSync(input, path.join(dir, 'hardlink.idml'))
  assert.equal(run().status, 2)
  assert.equal(run('convert', input).status, 2)
  for (const output of ['a.indd', 'symlink.idml', 'hardlink.idml']) {
    assert.equal(run('convert', input, path.join(dir, output)).status, 2, output)
  }
  assert.equal(fs.readFileSync(input, 'utf8'), 'x')
})

// Set INDD_FIXTURE to a real .indd to check a full conversion locally.
test('converts a real INDD', (t) => {
  const fixture = process.env.INDD_FIXTURE
  if (!fixture) return t.skip('INDD_FIXTURE not set')
  const output = path.join(tempDir(t), 'out.idml')
  assert.equal(run('convert', fixture, output).status, 0)
  assert.equal(fs.readFileSync(output).toString('latin1', 0, 2), 'PK')
})
