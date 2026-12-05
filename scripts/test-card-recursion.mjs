import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { getHugoBinary } from 'hugo-extended'
import { parseFragment } from 'parse5'

const root = fileURLToPath(new URL('../', import.meta.url))
const hugo = await getHugoBinary()

function build (segment, check) {
  const output = mkdtempSync(path.join(os.tmpdir(), 'hinode-card-recursion-'))
  try {
    const result = spawnSync(hugo, [
      '-s', 'tests/templates', '-e', 'card-recursion', '-D', '--renderSegments', segment, '--noBuildLock'
    ], {
      cwd: root,
      encoding: 'utf8',
      timeout: 10000,
      env: {
        ...process.env,
        HUGO_PUBLISHDIR: path.join(output, 'public'),
        HUGO_RESOURCEDIR: path.join(output, 'resources')
      }
    })
    const log = result.stdout + result.stderr
    assert.ifError(result.error)
    check(result.status, log, path.join(output, 'public/card-recursion/control/index.html'))
  } finally {
    rmSync(output, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}

function * descendants (node) {
  yield node
  for (const child of node.childNodes || []) yield * descendants(child)
}

test('self-links with explicit text, foreign pages, translations and direct partial calls render', () => {
  build('card-controls', (status, log, html) => {
    assert.equal(status, 0, log)
    const document = parseFragment(readFileSync(html, 'utf8'))
    const cardLinks = [...descendants(document)].filter(node => node.tagName === 'a' &&
      node.attrs.some(attribute => attribute.name === 'class' && attribute.value.split(/\s+/).includes('stretched-link')))
    const links = cardLinks.map(node => [
      node.attrs.find(attribute => attribute.name === 'href').value,
      [...descendants(node)].map(child => child.value || '').join(' ').replace(/\s+/g, ' ')
    ])
    assert.equal(links.length, 4)
    for (const [index, href, text] of [
      [0, '/card-recursion/control/', 'Explicit self-link body.'],
      [1, '/card-recursion/foreign/', 'Foreign target summary.'],
      [2, '/fr/card-recursion/control/', 'Translated target summary.'],
      [3, '/card-recursion/control/', 'Direct partial description.']
    ]) {
      assert.equal(links[index][0], href)
      assert.ok(links[index][1].includes(text), links[index][1])
    }
  })
})

for (const [fixture, field, target, remedy] of [
  ['description', 'description', 'description', /cannot inherit description.*explicit card body/],
  ['header', 'header-style', '/card-recursion/header/', /header-style value "full" requires reading time.*Choose a caption/],
  ['footer', 'footer-style', '/card-recursion/footer', /footer-style value "publication" requires reading time.*Choose a caption/]
]) {
  test(`self-targeting card reports the ${field} before Hugo times out`, () => {
    build('card-' + fixture, (status, log) => {
      assert.equal(status, 1, log)
      assert.doesNotMatch(log, /timed out|timeout after/i)
      assert.match(log, new RegExp(`card-recursion[/\\\\\\\\]${fixture}\\.md:\\d+:\\d+`))
      assert.ok(log.includes(`Card target "${target}" is the current page`), log)
      assert.match(log, remedy)
    })
  })
}
