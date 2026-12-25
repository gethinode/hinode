// Preserve the template environment matrix, then validate the emitted sharing metadata with
// HTML parsing rules (including raw text, inert templates, comments and foreign namespaces).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseFragment } from 'parse5'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const homepage = path.join(root, 'tests/templates/public/index.html')
const want = 'https://example.org/share/post/'
const htmlNamespace = 'http://www.w3.org/1999/xhtml'
const environments = [null, 'theme-icons', 'menu-case', 'quiet-caption', 'external-link-defaults',
  'bookshop-live', 'og-schema', 'og-schema-partial', 'og-schema-height', 'og-schema-units', 'og-fallback',
  'article-sections', 'article-sections-off', 'article-sections-string', 'article-options']
// Expected Article count per share-metadata fixture: the blog fixture is in the default
// schema.sections list, the insights fixture is not. Environments not listed use the default.
const articleCounts = {
  default: { page: 0, article: 1, insights: 0 },
  'article-sections': { page: 0, article: 0, insights: 1 },
  'article-sections-off': { page: 0, article: 0, insights: 0 },
  'article-sections-string': { page: 0, article: 0, insights: 0 },
  'og-schema': { page: 0, article: 1, insights: 0, 'article-fallback': 1 },
  'article-options': { page: 0, article: 1, insights: 0, 'article-off': 0, 'article-on': 1, collection: 0, 'regular-page': 0, 'blog-posting': 1 }
}
const attributes = node => Object.fromEntries((node.attrs || []).map(({ name, value }) => [name, value]))
const element = (node, name) => node.namespaceURI === htmlNamespace && node.tagName === name

function * descendants (node) {
  // Nested template contents are inert: deliberately do not traverse node.content here.
  yield node
  for (const child of node.childNodes || []) yield * descendants(child)
}

function checkMetadata (document, environment) {
  const fixtures = [...descendants(document)].filter(node =>
    element(node, 'template') && Object.hasOwn(attributes(node), 'data-share-metadata'))
  const expected = Object.entries(articleCounts[environment] || articleCounts.default)
  assert.equal(fixtures.length, expected.length, 'share metadata: expected all configured fixtures')
  for (const [name, articleCount] of expected) {
    const matches = fixtures.filter(node => attributes(node)['data-share-metadata'] === name)
    assert.equal(matches.length, 1, `share metadata: expected one ${name} fixture`)
    // These are the direct children of the head fragment, not tag-like text or inert descendants.
    const nodes = matches[0].content.childNodes
    if (name === 'page') {
      const canonical = nodes.filter(node => element(node, 'link') &&
        (attributes(node).rel || '').toLowerCase().split(/[\t\n\f\r ]+/).includes('canonical'))
      assert.equal(canonical.length, 1, 'share metadata canonical: expected one carrier')
      assert.equal(attributes(canonical[0]).href, want, 'share metadata canonical: expected clean page URL')
      const og = nodes.filter(node => element(node, 'meta') && attributes(node).property === 'og:url')
      assert.equal(og.length, 1, 'share metadata og:url: expected one carrier')
      assert.equal(attributes(og[0]).content, want, 'share metadata og:url: expected clean page URL')
    }
    const scripts = nodes.filter(node => element(node, 'script') &&
      (attributes(node).type || '').split(';')[0].replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '').toLowerCase() === 'application/ld+json')
    assert.equal(scripts.length, 1, 'share metadata JSON-LD: expected one carrier')
    const json = scripts[0].childNodes.map(node => node.value || '').join('')
    const data = JSON.parse(json)
    assert.ok(!JSON.stringify(data).includes('utm_'), 'share metadata JSON-LD: UTM tags leaked into graph')
    const graph = []
    const containers = [data]
    for (const container of containers) {
      assert.ok(['https://schema.org', 'http://schema.org'].includes(container['@context']),
        'share metadata JSON-LD: expected schema context')
      assert.ok(Array.isArray(container['@graph']) && container['@graph'].length,
        'share metadata JSON-LD: expected nonempty graph')
      for (const node of container['@graph']) {
        assert.ok(node && typeof node === 'object' && !Array.isArray(node), 'share metadata JSON-LD: invalid node')
        if (Object.hasOwn(node, '@context')) {
          assert.ok(['https://schema.org', 'http://schema.org'].includes(node['@context']),
            'share metadata JSON-LD: unexpected node-local context')
        }
        if (Object.hasOwn(node, '@graph')) containers.push(node)
        else graph.push(node)
      }
    }
    const pageUrl = name === 'article-fallback' ? 'https://example.org/seo/plain/' : want
    const pageTitle = name === 'article-fallback' ? 'Plain' : 'Tips & tricks: "C++" for café owners'
    const pages = graph.filter(node => ['WebPage', 'CollectionPage'].includes(node['@type']))
    assert.equal(pages.length, 1, 'share metadata JSON-LD: expected one page node')
    assert.equal(pages[0]['@type'], name === 'collection' ? 'CollectionPage' : 'WebPage', `share metadata JSON-LD: page type for ${name}`)
    assert.equal(pages[0]['@id'], pageUrl, 'share metadata JSON-LD: expected clean WebPage id')
    assert.equal(pages[0].url, pageUrl, 'share metadata JSON-LD: expected clean WebPage URL')
    const breadcrumb = graph.find(node => node['@type'] === 'BreadcrumbList')
    assert.equal(breadcrumb?.itemListElement.at(-1)?.item.name, pageTitle,
      `share metadata JSON-LD: expected the current page title in the final breadcrumb for ${name}`)
    const articles = graph.filter(node => ['Article', 'BlogPosting', 'NewsArticle'].includes(node['@type']))
    assert.equal(articles.length, articleCount, `share metadata JSON-LD: unexpected Article count for ${name}`)
    const articleType = { 'blog-posting': 'BlogPosting', 'article-fallback': 'NewsArticle' }[name] || 'Article'
    for (const article of articles) {
      assert.equal(article['@type'], articleType, `share metadata JSON-LD: article type for ${name}`)
      assert.equal(article['@id'], `${pageUrl}#/schema/article/1`, 'share metadata JSON-LD: expected per-page Article id')
      assert.equal(article.mainEntityOfPage?.['@id'], pageUrl, 'share metadata JSON-LD: expected clean Article page')
      assert.equal(article.isPartOf?.['@id'], pageUrl, 'share metadata JSON-LD: expected clean Article parent')
      if (name === 'article-fallback') {
        assert.equal(article.image, undefined, 'a site fallback is not the article image')
        assert.equal(pages[0].primaryImageOfPage?.['@id'], `${pageUrl}#/schema/image/2`)
        const ogImage = nodes.find(node => element(node, 'meta') && attributes(node).property === 'og:image')
        assert.ok(attributes(ogImage).content, 'sharing still uses the site fallback')
      } else {
        assert.equal(article.image?.['@id'], `${pageUrl}#/schema/image/2`, 'share metadata JSON-LD: article keeps its own image')
      }
      if (name === 'article-on') assert.equal(article.author, undefined, 'an empty byline suppresses the default author')
      if (name === 'article' && environment === 'article-options') {
        const author = graph.find(node => node['@id'] === article.author?.['@id'])
        assert.equal(author?.name, 'Default Author')
        assert.equal(author?.['@id'], 'https://example.org/#/schema/person/2')
      }
      if (name === 'blog-posting') {
        const authors = article.author.map(ref => graph.find(node => node['@id'] === ref['@id']))
        assert.deepEqual(authors.map(author => [author['@type'], author.name]), [
          ['Person', 'Taylor Avery'], ['Organization', 'Editorial team']
        ])
        assert.equal(authors[1].url, 'https://example.org/team/')
        assert.deepEqual(authors[1].sameAs, ['https://example.net/editorial'])
      }
    }
  }
  console.log(`PASS sharing metadata DOM: ${environment}`)
}

function buttonAttributes (document, fixture, marker) {
  const fixtures = [...descendants(document)].filter(node =>
    element(node, 'div') && attributes(node)['data-button-attributes'] === fixture)
  assert.equal(fixtures.length, 1, `button attributes: expected one ${fixture} fixture`)
  const buttons = [...descendants(fixtures[0])].filter(node =>
    element(node, 'a') && Object.hasOwn(attributes(node), marker))
  assert.equal(buttons.length, 1, `button attributes: expected one ${fixture} button`)
  return attributes(buttons[0])
}

function checkButtonAttributes (document, environment) {
  const sharing = buttonAttributes(document, 'sharing', 'data-sharing-description')
  assert.equal(sharing['data-sharing-title'], 'Tips & tricks: "C++" for café owners', 'button attributes: full share title')
  assert.equal(sharing['data-sharing-description'], 'Read "C++" with <samples> & literal &amp; text.', 'button attributes: full share description')
  assert.equal(sharing['data-sharing-url'], 'https://example.org/share/post/?utm_source=native&utm_medium=social',
    'button attributes: tagged share URL')

  const download = buttonAttributes(document, 'download', 'download')
  assert.equal(download.download, String.raw`notes &amp; "café" \ draft.txt`, 'button attributes: literal download value')
  assert.equal(download['data-empty'], '', 'button attributes: empty string stays present')
  console.log(`PASS button attributes DOM: ${environment}`)
}

function checkReleaseBadges (document) {
  const fixture = [...descendants(document)].find(node =>
    element(node, 'div') && Object.hasOwn(attributes(node), 'data-release-badges'))
  assert.ok(fixture, 'release badges: missing fixture')
  const anchors = [...descendants(fixture)].filter(node => element(node, 'a')).map(attributes)
  assert.equal(anchors.length, 4, 'release badges: expected four links')

  for (const [version, color, customClasses] of [
    ['v1.0.0', 'primary', []],
    ['v1.0.1', 'primary', []],
    ['v1.0.2', 'secondary', ['probe-release-class', 'another-probe-class']],
    ['v1.0.3', null, []]
  ]) {
    const anchor = anchors.find(item => item.href === `https://github.com/gethinode/hinode/releases/tag/${version}`)
    assert.ok(anchor, `release ${version}: missing release link`)
    const expectedClasses = color
      ? ['btn', `btn-outline-${color}`, 'position-relative', 'rounded-2', 'fw-semibold', ...customClasses]
      : []
    const classNames = (anchor.class ?? '').match(/\S+/g) ?? []
    assert.deepEqual(classNames.sort(), expectedClasses.sort(), `release ${version}: class tokens`)
    assert.equal(anchor.role, color ? 'button' : undefined, `release ${version}: link role`)
  }
}

function checkInlineCardMarkdown (document) {
  const fixture = [...descendants(document)].find(node =>
    element(node, 'div') && attributes(node)['data-card-markdown'] === 'inline')
  assert.ok(fixture, 'card Markdown: missing inline fixture')
  const field = name => [...descendants(fixture)].find(node =>
    element(node, 'p') && attributes(node).class?.split(/\s+/).includes(`card-text-${name}`))
  const subtitle = field('subtitle')
  const highlight = field('highlight')
  assert.ok(subtitle && highlight, 'card Markdown: expected both paragraph wrappers')
  assert.ok([...descendants(subtitle)].some(node => element(node, 'em')), 'card Markdown: soft break lost emphasis')
  assert.ok([...descendants(subtitle)].some(node =>
    element(node, 'code') && node.childNodes[0]?.value === '<p>'), 'card Markdown: escaped code was rejected')
  assert.ok([...descendants(highlight)].some(node => element(node, 'strong')), 'card Markdown: highlight lost strong text')
}

function checkInvalidCardMarkdown () {
  for (const [fixture, field] of [
    ['paragraphs', 'subtitle'], ['heading', 'subtitle'], ['list', 'highlight'],
    ['fence', 'highlight'], ['mixed', 'subtitle']
  ]) {
    const result = spawnSync('hugo', ['-s', 'tests/templates', '--logLevel', 'error'], {
      cwd: root,
      encoding: 'utf8',
      shell: process.platform === 'win32',
      env: { ...process.env, HUGO_PARAMS_TESTS_CARDMARKDOWN: fixture }
    })
    if (result.error) throw result.error
    const log = result.stdout + result.stderr
    assert.equal(result.status, 1, `card Markdown: ${fixture} must fail the build\n${log}`)
    assert.ok(log.includes(`Card ${field} supports only inline Markdown`), log)
    assert.ok(log.includes('Move block content to the card body.'), log)
    assert.doesNotMatch(log, /%!s\(/)
  }
  console.log('PASS card subtitle and highlight reject block Markdown')
}

function run (command, args) {
  // Windows needs a shell for Hugo's .cmd shim, never for an absolute Node executable.
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' && command === 'hugo' })
  if (result.error) throw result.error
  assert.equal(result.status, 0, `${command} ${args.join(' ')} failed`)
}

function checkSassTranspilers () {
  const options = { cwd: root, encoding: 'utf8', shell: process.platform === 'win32' }
  const version = spawnSync('hugo', ['version'], options)
  if (version.error) throw version.error
  assert.equal(version.status, 0, version.stderr)
  const [, major, minor] = version.stdout.match(/^hugo v(\d+)\.(\d+)\./)
  const supportsLibSass = Number(major) === 0 && Number(minor) < 170
  // Bootstrap 5 needs Dart Sass 1.x. On a later version, expect the explicit Hinode error instead.
  const sass = spawnSync('sass', ['--version'], options)
  if (sass.error) throw sass.error
  assert.equal(sass.status, 0, sass.stderr)
  const supportsDartSass = Number.parseInt(sass.stdout, 10) < 2

  const directory = mkdtempSync(path.join(os.tmpdir(), 'hinode-sass-'))
  try {
    for (const [transpiler, expected] of [
      ['libsass', supportsLibSass ? 'libsass' : null],
      ['dartsass', 'dartsass'],
      ['', supportsLibSass ? 'libsass' : 'dartsass']
    ]) {
      const destination = path.join(directory, transpiler || 'default')
      const result = spawnSync('hugo', ['-s', 'tests/sass', '-d', destination, '-e', 'development'], {
        ...options,
        env: {
          ...process.env,
          HUGO_PARAMS_MAIN_BUILD_TRANSPILER: transpiler,
          HUGO_RESOURCEDIR: path.join(directory, 'resources')
        }
      })
      if (result.error) throw result.error
      const log = result.stdout + result.stderr
      if (expected === 'dartsass' && !supportsDartSass) {
        assert.notEqual(result.status, 0, log)
        assert.match(log, /partial \[head\/stylesheet\.html\].*Dart Sass 2.*Install Dart Sass 1\.x/)
        assert.doesNotMatch(log, /error calling|TOCSS-DART/)
      } else if (expected) {
        assert.equal(result.status, 0, log)
        const css = readFileSync(path.join(destination, 'css', 'main.css'), 'utf8')
        assert.ok(css.includes(`.${expected}-fixture`), `expected ${expected} stylesheet for setting '${transpiler}'`)
      } else {
        assert.notEqual(result.status, 0, log)
        assert.match(log, /partial \[head\/stylesheet\.html\].*main\.build\.transpiler.*libsass.*Hugo 0\.170\.0.*dartsass/)
        assert.doesNotMatch(log, /error calling toCSS/)
      }
    }
    console.log('PASS Sass transpiler selection')
  } finally {
    rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}

checkInvalidCardMarkdown()
checkSassTranspilers()

if (process.platform === 'win32') {
  // Hosted Node paths may omit spaces; qualify the supported default installation case too.
  const directory = mkdtempSync(path.join(os.tmpdir(), 'hinode node '))
  try {
    const executable = path.join(directory, 'node.exe')
    copyFileSync(process.execPath, executable)
    run(executable, ['-e', 'process.exit(0)'])
  } finally {
    rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}

for (const environment of environments) {
  // Absence or disabled homepage must fail, not reuse an earlier environment's output.
  rmSync(homepage, { force: true })
  run('hugo', ['-s', 'tests/templates', '--logLevel', 'error',
    ...(environment ? ['--environment', environment] : [])])
  // bookshop-live intentionally disables home to exercise its separate link-rendering fixture.
  if (environment !== 'bookshop-live') {
    const document = parseFragment(readFileSync(homepage, 'utf8'))
    checkMetadata(document, environment || 'production')
    checkButtonAttributes(document, environment || 'production')
    checkReleaseBadges(document)
    checkInlineCardMarkdown(document)
  }
}
// This separate fixture intentionally disables home; retain its existing strict-image checks.
run(process.execPath, ['scripts/test-strict-images.cjs'])

run(process.execPath, ['--test', 'scripts/test-image-publication.mjs'])

run(process.execPath, ['--test', 'scripts/test-thumbnail-policy.mjs'])

run(process.execPath, ['--test', 'scripts/test-http-schemes.mjs'])
