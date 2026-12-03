import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const temp = mkdtempSync(join(tmpdir(), 'panelize-pack-'))
const host = join(temp, 'host')
const read = (file) => readFileSync(file, 'utf8')
const npm = (cwd, ...args) =>
  execFileSync(
    'npm',
    [...args, '--offline', '--ignore-scripts', '--cache', join(temp, 'npm-cache')],
    { cwd, encoding: 'utf8' },
  )

try {
  npm(root, 'pack', '--silent', '--pack-destination', temp)
  const tarballs = readdirSync(temp).filter((file) => file.endsWith('.tgz'))
  assert.equal(tarballs.length, 1, 'Expected npm pack to produce one tarball')
  mkdirSync(host)
  writeFileSync(join(host, 'package.json'), '{"private":true}\n')
  npm(host, 'install', join(temp, tarballs[0]), '--legacy-peer-deps', '--no-audit', '--no-fund')

  const start = '<!-- panelize:start -->'
  const end = '<!-- panelize:end -->'
  const agents = read(join(root, 'examples/AGENTS.md')).trim()
  const cursor = read(join(root, 'examples/cursor-rule.mdc'))
  const instructions = new Map()
  for (const [file, body] of [
    ['AGENTS.md', agents],
    ['CLAUDE.md', '@AGENTS.md'],
    ['.github/copilot-instructions.md', agents],
  ]) {
    const before = `# Host instructions for ${file}\n\nKeep this instruction.\n\n`
    const after = '\n## Local conventions\n\nKeep this instruction too.\n'
    const path = join(host, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, `${before}${start}\nStale Panelize instructions.\n${end}\n${after}`)
    instructions.set(file, `${before}${start}\n${body}\n${end}\n${after}`)
  }
  instructions.set('.cursor/rules/panelize.mdc', cursor)

  const run = () =>
    execFileSync(join(host, 'node_modules/.bin/panelize'), ['init-agents', '--all'], { cwd: host })

  run()
  const docPaths = new Set()
  for (const [file, expected] of instructions) {
    const actual = read(join(host, file))
    assert.equal(actual, expected, `Unexpected generated instructions in ${file}`)
    for (const [, path] of actual.matchAll(/`(node_modules\/panelize\/[^`]+)`/g)) {
      docPaths.add(path)
    }
  }
  assert.ok(docPaths.size > 0, 'Generated instructions must reference packaged docs')
  for (const path of docPaths) {
    assert.ok(read(join(host, path)).trim(), `Packaged doc is empty: ${path}`)
  }

  run()
  for (const [file, expected] of instructions) {
    assert.equal(read(join(host, file)), expected, `Rerunning changed ${file}`)
  }
  console.log(
    `Packed init-agents verified ${instructions.size} instruction files and ${docPaths.size} docs`,
  )
} finally {
  rmSync(temp, { recursive: true, force: true })
}
