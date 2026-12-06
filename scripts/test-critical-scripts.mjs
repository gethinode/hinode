import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { parseFragment } from 'parse5'

const root = fileURLToPath(new URL('../', import.meta.url))
const fixture = path.join(root, 'tests', 'critical-scripts')

function build (environment, check) {
  const output = mkdtempSync(path.join(os.tmpdir(), 'hinode-critical-scripts-'))
  try {
    const result = spawnSync('hugo', ['-e', environment, '--printPathWarnings', '--noBuildLock'], {
      cwd: fixture,
      encoding: 'utf8',
      shell: process.platform === 'win32',
      timeout: 20000,
      env: {
        ...process.env,
        HUGO_PUBLISHDIR: path.join(output, 'public'),
        HUGO_RESOURCEDIR: path.join(output, 'resources')
      }
    })
    assert.ifError(result.error)
    const log = result.stdout + result.stderr
    assert.equal(result.status, 0, log)
    check(path.join(output, 'public'), log)
  } finally {
    rmSync(output, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}

function publishedScripts (output, language) {
  const html = readFileSync(path.join(output, language, 'index.html'), 'utf8')
  return parseFragment(html).childNodes
    .filter(node => node.tagName === 'script')
    .map(node => Object.fromEntries(node.attrs.map(({ name, value }) => [name, value])))
}

function registersLanguageSelector (script) {
  const events = []
  runInNewContext(script, {
    document: { addEventListener: event => events.push(event) },
    window: {}
  }, { timeout: 1000 })
  return events.includes('DOMContentLoaded')
}

for (const environment of ['development', 'multihost', 'monolingual', 'production']) {
  test(`critical scripts use the page language settings in ${environment} builds`, () => {
    build(environment, (output, log) => {
      const languages = environment === 'monolingual' ? ['en'] : ['en', 'fr']
      for (const language of languages) {
        const scripts = publishedScripts(output, language)
        const critical = scripts.filter(({ src }) => src.includes('/js/critical.bundle'))
        const core = scripts.filter(({ src }) => src.includes('/js/core.bundle'))
        assert.equal(critical.length, 1)
        assert.equal(core.length, 1)

        const assetRoot = environment === 'multihost' ? path.join(output, language) : output
        const url = critical[0].src
        const filename = path.posix.basename(url)
        const script = readFileSync(path.join(assetRoot, 'js', filename), 'utf8')
        assert.equal(registersLanguageSelector(script), language === 'en', `settings in ${url} for ${language}`)

        if (environment === 'production') {
          const sha256 = createHash('sha256').update(script)
          assert.equal(critical[0].integrity, 'sha256-' + sha256.copy().digest('base64'))
          assert.equal(url, `/stage/js/critical.bundle.${sha256.digest('hex')}.js`)
        } else {
          const suffix = environment === 'monolingual' ? '' : `.${language}`
          assert.equal(url, `/stage/js/critical.bundle${suffix}.js`)
          assert.equal(core[0].src, '/stage/js/core.bundle.js')
          const map = `${filename}.map`
          assert.equal(script.trimEnd().split('\n').at(-1), `//# sourceMappingURL=${map}`)
          const sourceMap = JSON.parse(readFileSync(path.join(assetRoot, 'js', map), 'utf8'))
          assert.ok(sourceMap.sources.some(source => source.endsWith('/languageSelector.js')))
        }
      }
      assert.doesNotMatch(log, /Duplicate target paths:[^\n]*[\\/]js[\\/]critical\.bundle/)
    })
  })
}
