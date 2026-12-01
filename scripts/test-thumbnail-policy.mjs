import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parseFragment } from 'parse5'

const root = fileURLToPath(new URL('../', import.meta.url))
const scratch = mkdtempSync(path.join(os.tmpdir(), 'hinode-thumbnail-policy-'))
const origin = 'https://example.org'
const cases = ['avif', 'heic', 'svg', 'sibling', 'implicit-avif', 'implicit-heic']

function hugo (args, env = process.env, status = 0) {
  const result = spawnSync('hugo', args, {
    cwd: root, encoding: 'utf8', env, shell: process.platform === 'win32'
  })
  if (result.error) throw result.error
  assert.equal(result.status, status, result.stdout + result.stderr)
  return result.stdout + result.stderr
}

const version = hugo(['version']).match(/^hugo v0\.(\d+)\./)
assert.ok(version, 'expected a Hugo version')
const avifSupported = Number(version[1]) >= 162

function parseMetadata (filename) {
  const metadata = new Map()
  let graph
  for (const tag of parseFragment(readFileSync(filename, 'utf8')).childNodes) {
    const attrs = Object.fromEntries((tag.attrs || []).map(({ name, value }) => [name, value]))
    if (tag.tagName === 'meta' && (attrs.property || attrs.name)) {
      metadata.set(attrs.property || attrs.name, attrs.content)
    }
    if (tag.tagName === 'script' && attrs.type === 'application/ld+json') {
      graph = JSON.parse(tag.childNodes.map(node => node.value).join(''))
    }
  }
  assert.ok(Array.isArray(graph?.['@graph']))
  return { metadata, graph }
}

function expectedImage (name, environment) {
  if (name === 'sibling') return { filename: 'blog/sibling/feature-1280x640.png', size: [1280, 640] }
  if (avifSupported && (name === 'avif' || name === 'implicit-avif')) {
    return { filename: 'blog/' + name + (name === 'avif' ? '/x-1280x640.png' : '/feature-1280x640.png'), size: [1280, 640] }
  }
  if (environment === 'schema') return { filename: 'img/fallback.png', size: [4, 2] }
  if (environment === 'opengraph') return { filename: 'img/fallback.png' }
  return null
}

for (const environment of ['production', 'schema', 'opengraph', 'invalid']) {
  for (const mount of ['', '/sub']) {
    describe(`${environment} at ${mount || '/'}`, () => {
      const directory = mkdtempSync(path.join(scratch, environment + '-'))
      const output = path.join(directory, 'public')
      let log
      before(() => {
        log = hugo([
          '--source', 'tests/thumbnail-policy', '--baseURL', origin + mount + '/',
          '--environment', environment, '--renderSegments', 'policy', '--noBuildLock'
        ], { ...process.env, HUGO_PUBLISHDIR: output, HUGO_RESOURCEDIR: path.join(directory, 'resources') })
      })

      for (const name of cases) {
        test(name, () => {
          assertPreview(output, mount, 'blog/' + name, expectedImage(name, environment))
        })
      }

      test('strict mode diagnoses only omitted previews', () => {
        const warning = /No compatible thumbnail fallback/g
        assert.equal((log.match(warning) || []).length, cases.filter(name => !expectedImage(name, environment)).length)
        assert.doesNotMatch(log, /Missing image/)
      })
    })
  }
}

function assertPreview (output, mount, page, expected) {
  const { metadata, graph } = parseMetadata(path.join(output, page, 'index.html'))
  const pageImageId = origin + mount + '/' + page + '/#/schema/image/2'
  if (!expected) {
    for (const key of metadata.keys()) {
      assert.doesNotMatch(key, /^(og|twitter):image(?::|$)/)
    }
    assert.ok(!JSON.stringify(graph).includes('#/schema/image/2'), 'page image was omitted')
    return
  }
  const url = origin + mount + '/' + expected.filename
  assert.equal(metadata.get('og:image'), url)
  assert.equal(metadata.get('twitter:image'), url)
  assert.equal(metadata.get('og:image:type'), 'image/png')
  assert.equal(metadata.get('og:image:width'), expected.size && String(expected.size[0]))
  assert.equal(metadata.get('og:image:height'), expected.size && String(expected.size[1]))
  const image = graph['@graph'].flatMap(node => node['@graph'] || []).find(node => node['@id'] === pageImageId)
  assert.equal(image?.url, url)
  assert.equal(image?.contentUrl, url)
  const png = readFileSync(path.join(output, expected.filename))
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
  if (expected.size) assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], expected.size)
}
const damagedCases = [
  ['bundle', 'x.png'], ['empty', 'img/empty.png'], ['jpeg', 'img/damaged.jpg'], ['lfs', 'img/pointer.jpg']
]

function damagedBuild (environment, mount, resources, output, strict) {
  const log = hugo([
    '--source', 'tests/thumbnail-policy', '--baseURL', origin + mount + '/',
    '--environment', environment, '--renderSegments', 'damaged', '--noBuildLock'
  ], {
    ...process.env, HUGO_PUBLISHDIR: output, HUGO_RESOURCEDIR: resources,
    HUGO_PARAMS_DEBUGGING_FAILONMISSINGIMAGE: String(strict)
  }, strict ? 1 : 0)
  return log.replaceAll('\\', '/')
}

for (const [environment, mount] of [['production', ''], ['schema', '/sub']]) {
  test(`damaged thumbnails in ${environment} across one cold and three warm builds`, () => {
    const directory = mkdtempSync(path.join(scratch, 'damaged-'))
    const resources = path.join(directory, 'resources')
    const expected = environment === 'schema' ? { filename: 'img/fallback.png', size: [4, 2] } : null
    for (let pass = 1; pass <= 4; pass++) {
      const output = path.join(directory, 'public-' + pass)
      const log = damagedBuild(environment, mount, resources, output, false)
      for (const [name, source] of damagedCases) {
        assert.ok(log.includes('Cannot process thumbnail: blog/damaged/' + name + '/index.md'), log)
        assert.ok(log.includes(source), log)
        assertPreview(output, mount, 'blog/damaged/' + name, expected)
      }
      assert.doesNotMatch(log, /No compatible thumbnail fallback|Missing image/)
    }
  })
}

test('strict mode names the damaged page and thumbnail and fails the build', () => {
  const directory = mkdtempSync(path.join(scratch, 'damaged-strict-'))
  const log = damagedBuild('schema', '', path.join(directory, 'resources'), path.join(directory, 'public'), true)
  for (const [name, source] of damagedCases) {
    assert.ok(log.includes('ERROR partial [head/seo.html] - Cannot process thumbnail: blog/damaged/' + name + '/index.md'), log)
    assert.ok(log.includes(source), log)
  }
})

after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
