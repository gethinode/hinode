import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parseFragment } from 'parse5'

const root = fileURLToPath(new URL('../', import.meta.url))
const origin = 'https://example.org'
const scratch = mkdtempSync(path.join(os.tmpdir(), 'hinode-image-publication-'))

function build (name, mount) {
  const destination = path.join(scratch, name, 'public')
  const resources = path.join(scratch, name, 'resources')
  const result = spawnSync('hugo', [
    '-s', 'tests/image-publication', '-b', origin + mount + '/', '--noBuildLock'
  ], {
    cwd: root,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    env: { ...process.env, HUGO_PUBLISHDIR: destination, HUGO_RESOURCEDIR: resources }
  })
  if (result.error) throw result.error
  assert.equal(result.status, 0, result.stdout + result.stderr)
  const html = readFileSync(path.join(destination, 'bundle', 'index.html'), 'utf8')
  const tags = new Map()
  for (const { attrs } of parseFragment(html).childNodes) {
    const values = Object.fromEntries((attrs || []).map(({ name, value }) => [name, value]))
    if (values.id) tags.set(values.id, values.src)
    if (values.property === 'og:image') tags.set('og:image', values.content)
  }
  return { destination, resources, tags }
}

function dimensions (filename) {
  const png = readFileSync(filename)
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', filename)
  return [png.readUInt32BE(16), png.readUInt32BE(20)]
}

function publishedFile (output, mount, tag) {
  const url = new URL(output.tags.get(tag), origin)
  const filename = decodeURIComponent(url.pathname.slice(mount.length + 1))
  return path.join(output.destination, filename)
}

for (const [name, mount] of [['root', ''], ['subpath', '/sub']]) {
  describe(name, () => {
    let output
    before(() => { output = build(name, mount) })
    for (const [tag, escapedPath, absolute, size] of [
      ['relative', '/bundle/x%201-21x11.png', false, [21, 11]],
      ['anchored', '/bundle/caf%C3%A9-4x4-topleft.png', true, [4, 4]],
      ['fit', '/images/sub/plain-2x1.png', false, [2, 1]],
      ['og:image', '/bundle/x%201-1280x640.png', true, [1280, 640]]
    ]) {
      test(`${name}: ${tag} uses the published PNG`, () => {
        const url = output.tags.get(tag)
        assert.equal(url, (absolute ? origin : '') + mount + escapedPath)
        assert.deepEqual(dimensions(publishedFile(output, mount, tag)), size)
      })
    }
    test(`${name}: explicit anchor matches the native Fill crop`, () => {
      const adapter = readFileSync(publishedFile(output, mount, 'anchored'))
      const native = readFileSync(publishedFile(output, mount, 'native-anchored'))
      assert.deepEqual(adapter, native)
    })
    test(`${name}: adapter reuses the native unanchored Fill cache entry`, () => {
      const directory = path.join(output.resources, '_gen', 'images', 'bundle')
      const files = readdirSync(directory)
        .filter(file => /^x 1_hu_.*\.png$/.test(file))
        .filter(file => dimensions(path.join(directory, file)).join('x') === '21x11')
      const nativeFill = output.tags.get('native-fill')
      assert.deepEqual(files, [decodeURIComponent(path.posix.basename(nativeFill))])
    })
  })
}

after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
