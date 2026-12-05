import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { getHugoBinary } from 'hugo-extended'
import { parseFragment } from 'parse5'

const root = fileURLToPath(new URL('../', import.meta.url))
const hugo = await getHugoBinary()

function build (segment, options, check) {
  const output = mkdtempSync(path.join(os.tmpdir(), 'hinode-link-references-'))
  try {
    const result = spawnSync(hugo, [
      '-s', 'tests/languages', '--buildDrafts', '--renderSegments', segment,
      '--logLevel', 'error', '--noBuildLock', '-d', output, ...options
    ], {
      cwd: root,
      encoding: 'utf8',
      timeout: 15000,
      env: {
        ...process.env,
        HUGO_PARAMS_MAIN_INTERNALLINKS_PRETTY: 'true',
        HUGO_RESOURCEDIR: path.join(output, 'resources')
      }
    })
    assert.ifError(result.error)
    check(result.status, result.stdout + result.stderr, output)
  } finally {
    rmSync(output, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}

function * descendants (node) {
  yield node
  for (const child of node.childNodes || []) yield * descendants(child)
}

for (const [mode, prefix, options, englishMount, frenchURLPath] of [
  ['root', '', [], '', '/fr'],
  ['subtree', '/stage', ['-b', 'https://example.org/stage/'], '', '/stage/fr'],
  ['separate hosts', '/stage', ['-e', 'link-references-hosts'], 'en', '/stage']
]) {
  test(`links and buttons resolve the requested language in HTML and Markdown at ${mode}`, () => {
    build('link-references', options, (status, log, output) => {
      assert.equal(status, 0, log)
      const englishPath = prefix + '/link-references/published-english/'
      const origin = mode === 'separate hosts' ? 'https://english.example.org' : 'https://example.org'
      const absolute = origin + englishPath
      const sharedEnglish = prefix + '/link-references/shared/'
      const markdownOnly = prefix + '/link-references/format-only/index.md'
      const originDir = path.join(output, 'fr/link-references/origin')
      const html = parseFragment(readFileSync(path.join(originDir, 'index.html'), 'utf8'))
      const links = new Map([...descendants(html)].filter(node => node.tagName === 'a').map(node => [
        [...descendants(node)].map(child => child.value || '').join('').trim(),
        node.attrs.find(attribute => attribute.name === 'href')?.value
      ]))
      for (const [label, expected] of [
        ['English link', (mode === 'separate hosts' ? absolute : englishPath) + '#depth'],
        ['English button', absolute],
        ['Shared English link', (mode === 'separate hosts' ? origin : '') + sharedEnglish],
        ['Markdown-only English link', (mode === 'separate hosts' ? origin : '') + markdownOnly],
        ['Existing reference button', frenchURLPath + '/link-references/local-fr/'],
        ['Literal language link', frenchURLPath + '/link-references/local-fr/'],
        ['Literal button', '/different/']
      ]) {
        assert.equal(links.get(label), expected, label)
      }
      const englishHTML = path.join(output, englishMount, 'link-references/published-english/index.html')
      assert.match(readFileSync(englishHTML, 'utf8'), /id="depth"/)
      assert.ok(existsSync(path.join(output, englishMount, 'link-references/format-only/index.md')))
      assert.ok(!existsSync(path.join(output, 'fr/link-references/published-english/index.html')))

      const markdown = readFileSync(path.join(originDir, 'index.md'), 'utf8')
      for (const [label, expected] of [
        ['English link', absolute + '#depth'],
        ['English button', absolute],
        ['Shared English link', origin + sharedEnglish],
        ['Markdown-only English link', origin + markdownOnly],
        ['Existing reference button', frenchURLPath + '/link-references/local-fr/'],
        ['Literal language link', 'local-fr.md'],
        ['Literal button', '/different/']
      ]) {
        assert.ok(markdown.includes(`[${label}](${expected})`), markdown)
      }
    })
  })
}

for (const [segment, error] of [
  ['missing', /\[nl\].*REF_NOT_FOUND.*only-en\.md.*page not found/],
  ['ambiguous', /\[en\].*REF_NOT_FOUND.*duplicate\.md.*is ambiguous/],
  ['without-ref', /lang requires relref/]
]) {
  test(`invalid shortcode reference reports ${segment}`, () => {
    build('link-reference-' + segment, [], (status, log) => {
      assert.equal(status, 1, log)
      assert.match(log, error)
      assert.match(log, /\.fr\.md:\d+:\d+/)
    })
  })
}
