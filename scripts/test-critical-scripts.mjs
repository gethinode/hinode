import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { parseFragment } from 'parse5'

const root = fileURLToPath(new URL('../', import.meta.url))
const fixture = path.join(root, 'tests', 'critical-scripts')

function build (environment, check, config = []) {
  const output = mkdtempSync(path.join(os.tmpdir(), 'hinode-critical-scripts-'))
  try {
    const result = spawnSync('hugo', ['-e', environment, '--printPathWarnings', '--noBuildLock', ...config], {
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
        assert.equal(core.length, 2)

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
          assert.deepEqual(core.map(({ src }) => src), ['/stage/js/core.bundle.js', '/stage/js/core.bundle.mjs'])
          for (const { src } of core) {
            const name = path.posix.basename(src)
            const bytes = readFileSync(path.join(assetRoot, 'js', name), 'utf8')
            assert.equal(bytes.trimEnd().split('\n').at(-1), `//# sourceMappingURL=${name}.map`)
            const map = JSON.parse(readFileSync(path.join(assetRoot, 'js', `${name}.map`), 'utf8'))
            assert.ok(map.sources.some(source => source.endsWith(`/core-probe${path.extname(name)}`)))
          }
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

test('a development alias and its target publish one configured critical bundle', () => {
  build('development', (output, log) => {
    assert.doesNotMatch(log, /Duplicate target paths:[^\n]*[\\/]js[\\/]critical\.bundle/)

    const expected = '/stage/js/critical.bundle.en.js'
    assert.ok(publishedScripts(output, path.join('en', 'previous')).some(({ src }) => src === expected))
    assert.ok(publishedScripts(output, 'en').some(({ src }) => src === expected))

    const filename = path.posix.basename(expected)
    const bytes = readFileSync(path.join(output, 'js', filename), 'utf8')
    assert.match(bytes, /hinodeAliasCriticalProbe = "configured"/)
    assert.equal(bytes.trimEnd().split('\n').at(-1), `//# sourceMappingURL=${filename}.map`)
    const map = JSON.parse(readFileSync(path.join(output, 'js', `${filename}.map`), 'utf8'))
    assert.ok(map.sources.some(source => source.endsWith('/languageSelector.js')))
  }, ['--config', 'hugo.toml,development-alias.toml'])
})

test('colliding development aliases render without deferred placeholders', () => {
  build('development', (output, log) => {
    assert.match(log, /Duplicate target paths:[^\n]*shared[\\/]index\.html \(2\)/)

    const scripts = publishedScripts(output, 'shared')
      .filter(({ src }) => src.includes('/js/critical.bundle'))
    assert.equal(scripts.length, 1)
    assert.match(scripts[0].src, /^\/stage\/js\/critical\.bundle\.(?:en|fr)\.js$/)
    assert.doesNotMatch(readFileSync(path.join(output, 'shared', 'index.html'), 'utf8'), /__hdeferred\//)
  }, ['--config', 'hugo.toml,development-alias.toml,duplicate-alias.toml'])
})

test('multihost production publishes one copy of each critical bundle per host', () => {
  let sharedHostFilename
  build('production', output => {
    const script = publishedScripts(output, 'en').find(({ src }) => src.includes('/js/critical.bundle.'))
    assert.ok(script)
    sharedHostFilename = path.posix.basename(script.src)
  })

  build('production', (output, log) => {
    const expectedFiles = new Set()
    const defaultBundles = new Map()
    for (const [language, prefix] of [
      ['en', 'https://english.example.org/stage'],
      ['fr', '/francais'],
      ['nl', 'https://dutch.example.org/stage']
    ]) {
      const scripts = publishedScripts(output, language)
        .filter(({ src }) => src.includes('/js/critical.bundle'))
      assert.equal(scripts.length, 3, language)
      for (const [pattern, extension, marker] of [
        [/\/critical\.bundle\.[a-f0-9]{64}\.js$/, 'js', ''],
        [/\/critical\.bundle-functional\.[a-f0-9]{64}\.js$/, 'js', 'hinodeFunctionalProbe'],
        [/\/critical\.bundle-functional\.[a-f0-9]{64}\.mjs$/, 'mjs', 'hinodeFunctionalModuleProbe']
      ]) {
        const script = scripts.find(({ src }) => pattern.test(src))
        assert.ok(script, language + ' ' + pattern)
        const filename = path.posix.basename(script.src)
        assert.equal(script.src, prefix + '/js/' + filename)
        const bytes = readFileSync(path.join(output, language, 'js', filename))
        const digest = createHash('sha256').update(bytes).digest()
        assert.equal(script.integrity, 'sha256-' + digest.toString('base64'))
        assert.ok(filename.endsWith('.' + digest.toString('hex') + '.' + extension), filename)
        expectedFiles.add(filename)

        if (marker) {
          assert.ok(bytes.includes(marker), filename)
          assert.equal(script['data-category'], 'functional')
          assert.equal(script.type, extension === 'mjs' ? 'module' : undefined)
        } else {
          assert.equal(registersLanguageSelector(bytes.toString()), language !== 'fr', language)
          defaultBundles.set(language, filename)
        }
      }
    }

    assert.equal(defaultBundles.get('en'), sharedHostFilename)
    assert.equal(defaultBundles.get('en'), defaultBundles.get('nl'))
    assert.notEqual(defaultBundles.get('en'), defaultBundles.get('fr'))
    assert.equal(expectedFiles.size, 4)
    for (const language of defaultBundles.keys()) {
      const published = readdirSync(path.join(output, language, 'js'))
        .filter(filename => filename.startsWith('critical.bundle'))
      assert.deepEqual(published.sort(), [...expectedFiles].sort(), language)
    }
    assert.doesNotMatch(log, /Duplicate target paths:[^\n]*[\\/]js[\\/]critical\.bundle/)
  }, ['--config', 'hugo.toml,multihost-production.toml'])
})

test('multihost production publishes one copy of each core bundle per host', () => {
  build('production', (output, log) => {
    const expectedFiles = new Set()
    const classicBundles = new Map()
    const moduleBundles = new Map()
    for (const [language, prefix] of [
      ['en', 'https://english.example.org/stage'],
      ['fr', '/francais'],
      ['nl', 'https://dutch.example.org/stage']
    ]) {
      const scripts = publishedScripts(output, language)
        .filter(({ src }) => src.includes('/js/core.bundle.'))
      assert.equal(scripts.length, 2, language)
      for (const [extension, type, bundles] of [
        ['.js', undefined, classicBundles],
        ['.mjs', 'module', moduleBundles]
      ]) {
        const script = scripts.find(({ src }) => src.endsWith(extension))
        assert.ok(script, language + ' ' + extension)
        const filename = path.posix.basename(script.src)
        const bytes = readFileSync(path.join(output, language, 'js', filename))
        const digest = createHash('sha256').update(bytes).digest()
        assert.equal(filename, `core.bundle.${digest.toString('hex')}${extension}`)
        assert.equal(script.src, prefix + '/js/' + filename)
        assert.equal(script.integrity, 'sha256-' + digest.toString('base64'))
        assert.equal(script.crossorigin, 'anonymous')
        assert.equal(script.type, type)
        assert.equal(script.defer, '')

        const window = {}
        runInNewContext(bytes.toString(), { window }, { timeout: 1000 })
        if (type === 'module') {
          assert.equal(window.hinodeCoreModuleProbe, language === 'fr', language)
        } else {
          assert.equal(window.hinodeCoreProbe, true, language)
        }
        bundles.set(language, filename)
        expectedFiles.add(filename)
      }
    }

    assert.equal(new Set(classicBundles.values()).size, 1)
    assert.equal(moduleBundles.get('en'), moduleBundles.get('nl'))
    assert.notEqual(moduleBundles.get('en'), moduleBundles.get('fr'))
    assert.equal(expectedFiles.size, 3)
    for (const language of classicBundles.keys()) {
      const published = readdirSync(path.join(output, language, 'js'))
        .filter(filename => filename.startsWith('core.bundle'))
      assert.deepEqual(published.sort(), [...expectedFiles].sort(), language)
    }
    assert.doesNotMatch(log, /Duplicate target paths:[^\n]*[\\/]js[\\/]core\.bundle/)
  }, ['--config', 'hugo.toml,multihost-production.toml'])
})
