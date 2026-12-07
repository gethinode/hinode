// Exercise the advertised floor with fresh CSS resources, alongside the pinned current CI build.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { stripVTControlCharacters } from 'node:util'

const sourceFile = realpathSync(fileURLToPath(import.meta.url))
// Use the actual CLI's declared PostCSS peer, without changing this repository's peer graph.
const require = createRequire(sourceFile)
const cliRequire = createRequire(require.resolve('postcss-cli/package.json'))
const postcss = cliRequire('postcss')
const stockIcon = 'icons/accordion-button-active-icon.svg'

export function floorAsset (platform = process.platform, arch = process.arch) {
  // Official v0.158.0 release SHA-256 digests; update only with a reviewed floor change.
  const assets = {
    darwin: ['darwin-universal.pkg', '99a9e8360c787d5aa9bb717f58a1394aeba1a33e905466caaeb116cfad683dba'],
    linux: ['linux-amd64.tar.gz', 'c2a724ac3c8e949fca56dd438b868b2128837754420c20a6e7ae345616c4e625'],
    win32: ['windows-amd64.zip', '1a18975b0bd9ac913ba7f30e9872f6045d82534faf2075f7964ba0b445a77698']
  }
  assert.ok(assets[platform] && (platform === 'darwin' ? ['arm64', 'x64'].includes(arch) : arch === 'x64'),
    `unsupported floor platform: ${platform}/${arch}; provide HUGO_FLOOR_BIN`)
  const [suffix, sha256] = assets[platform]
  return { filename: `hugo_extended_0.158.0_${suffix}`, sha256 }
}

export function verifyFloorArchive (bytes, sha256) {
  assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256, 'Hugo floor archive SHA-256 mismatch')
}

export function tarCommand (platform = process.platform, env = process.env) {
  if (platform !== 'win32') return 'tar'
  // Git Bash can put GNU tar first; it treats a C: archive prefix as a remote host.
  const systemRoot = env.SystemRoot || env.SYSTEMROOT
  assert.ok(systemRoot && path.win32.isAbsolute(systemRoot), 'Windows SystemRoot is required for native ZIP extraction')
  return path.win32.join(systemRoot, 'System32', 'tar.exe')
}

export function assertFloorVersion (version) {
  assert.ok(/^hugo v0\.158\.0[-+ ]/.test(version) && /\+extended(?:[ +]|$)/.test(version),
    `expected Hugo extended 0.158.0, got: ${version}`)
}

export function assertFloorBuild (output, status) {
  assert.equal(status, 0, 'Hugo floor build failed')
  const log = stripVTControlCharacters(output)
  assert.ok(/exec:\s+resolve "postcss" using node_modules\/\.bin/.test(log), 'local PostCSS was not executed')
  assert.ok(!log.includes('No files found from the passed PurgeCSS option'), 'PostCSS could not read site stats')
  assert.doesNotMatch(log, /Duplicate target paths:[^\r\n]*[ \t][\\/]icons[\\/]/, 'duplicate SVG target paths')
  const duplicateRootHeaders = /Duplicate target paths:[^\r\n]*[ \t][\\/](?:netlify|server)\.toml[ \t]+\(\d+\)/
  assert.doesNotMatch(log, duplicateRootHeaders, 'duplicate root header target paths')
}

export function assertFloorCSS (css, { kept, unused }) {
  const selectors = new Set()
  const stylesheet = postcss.parse(css)
  const darkSubtleLink = new Map()
  const lightSubtleLink = new Map()
  const subtleLink = new Map()
  const linkScopes = new Map([
    ['[data-bs-theme=dark]', darkSubtleLink],
    ['[data-bs-theme=light]', lightSubtleLink],
    ['.fill-primary-subtle:not([data-bs-theme=light])', subtleLink]
  ])
  stylesheet.walkRules(rule => {
    for (const selector of rule.selector.split(',')) {
      const normalized = selector.trim().replace(/=(["'])([\w-]+)\1\]/g, '=$2]')
      selectors.add(normalized)
      const linkScope = linkScopes.get(normalized)
      if (linkScope) {
        rule.walkDecls(/^--bs-(?:fill-primary-subtle-)?link-/, declaration => {
          linkScope.set(declaration.prop, declaration.value.replace(/\s/g, ''))
        })
      }
    }
  })
  assert.ok(selectors.has(`.${kept}`), 'retained probe rule missing from production CSS')
  assert.ok(!selectors.has(`.${unused}`), 'unused probe rule survived production purge')
  assert.ok(!selectors.has(`.${unused}[type=checkbox]`), 'unused attribute probe rule survived production purge')
  for (const selector of [
    '.form-check-input[type=checkbox]',
    '.form-check-input[type=radio]',
    '.form-check-input:checked[type=checkbox]',
    '.form-check-input:checked[type=radio]',
    'h1[class*=display-]',
    '[class*=display-].h1'
  ]) {
    assert.ok(selectors.has(selector), `required attribute selector missing from production CSS: ${selector}`)
  }

  const cssWideKeywords = new Set(['inherit', 'initial', 'revert', 'revert-layer', 'unset'])
  const caretBorders = new Set()
  stylesheet.walkRules(/\.dropdown-toggle(?:-split)?:{1,2}(?:before|after)\b/, rule => {
    const caretSelectors = rule.selectors.map(selector => selector.replace(/::/g, ':'))
    rule.walkDecls(/^border(?:-|$)/, declaration => {
      const values = declaration.value.toLowerCase().split(/\s+/)
      assert.ok(values.length === 1 || !values.some(value => cssWideKeywords.has(value)),
        `invalid dropdown caret border in production CSS: ${rule.selector}{${declaration.prop}:${declaration.value}}`)
      for (const selector of caretSelectors) caretBorders.add(selector)
    })
  })
  for (const selector of [
    '.dropdown-toggle:after',
    '.dropup .dropdown-toggle:after',
    '.dropend .dropdown-toggle:after',
    '.dropstart .dropdown-toggle:before'
  ]) {
    assert.ok(caretBorders.has(selector), `dropdown caret border missing from production CSS: ${selector}`)
  }
  for (const property of ['--bs-link-color', '--bs-link-color-rgb', '--bs-link-hover-color', '--bs-link-hover-color-rgb']) {
    const fallback = property.replace('--bs-', '--bs-fill-primary-subtle-')
    assert.ok(darkSubtleLink.has(fallback), `dark primary subtle link fallback missing from production CSS: ${property}`)
    assert.equal(lightSubtleLink.get(fallback), 'initial', `light mode must reset ${fallback}`)
    assert.equal(subtleLink.get(property), `var(${fallback},inherit)`, `subtle fill must use or inherit ${property}`)
  }
}

function assertFloorIcons (css, publicDir, baseURL, nestedIcon) {
  const urls = new Set()
  postcss.parse(css).walkDecls(declaration => {
    for (const match of declaration.value.matchAll(/\burl\((["']?)([^"')]+)\1\)/g)) urls.add(match[2])
  })
  const [stockSVG, nestedSVG] = [stockIcon, nestedIcon].map(icon => {
    const url = new URL(icon, baseURL).pathname
    assert.ok(urls.has(url), `production CSS icon URL missing: ${url}`)
    return readFileSync(path.join(publicDir, icon), 'utf8')
  })
  assert.equal(nestedSVG, stockSVG, 'nested icon differs from the rendered stock SVG')
  assert.doesNotMatch(stockSVG, /\{\{/, 'published SVG contains unrendered template markup')
  assert.match(stockSVG, /<svg\b[^>]*\sfill=["'](?:#[\da-f]{3,8}|rgba?\([^"']+\))["']/i,
    'published SVG is missing its rendered fill')
}

function run (command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...options })
  if (result.error) throw result.error
  return result
}

function assertFloorHeaders (binary, publicDir, scratch) {
  for (const filename of ['netlify.toml', 'server.toml']) {
    const headerPath = path.join(publicDir, filename)
    const contents = readFileSync(headerPath, 'utf8')
    assert.match(contents, /^[ \t]*\[headers\.values\][ \t]*\r?$/m, `${filename}: generated header values missing`)
    const parsed = run(binary, ['config', '--source', scratch, '--config', headerPath], { cwd: scratch })
    assert.equal(parsed.status, 0, `${filename}: invalid generated TOML: ${parsed.stderr}`)
  }
}

async function downloadFloor (scratch) {
  const asset = floorAsset()
  const url = `https://github.com/gohugoio/hugo/releases/download/v0.158.0/${asset.filename}`
  const response = await fetch(url, { signal: AbortSignal.timeout(120000) })
  assert.ok(response.ok, `floor download failed: ${response.status} ${url}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  verifyFloorArchive(bytes, asset.sha256)
  const archive = path.join(scratch, asset.filename)
  writeFileSync(archive, bytes)
  const expanded = path.join(scratch, 'expanded')
  if (process.platform === 'darwin') {
    const result = run('pkgutil', ['--expand-full', archive, expanded])
    assert.equal(result.status, 0, `floor pkg extraction failed: ${result.stderr}`)
    return path.join(expanded, 'Payload', 'hugo')
  }
  mkdirSync(expanded)
  const result = run(tarCommand(), ['-xf', archive, '-C', expanded])
  assert.equal(result.status, 0, `floor archive extraction failed: ${result.stderr}`)
  return path.join(expanded, process.platform === 'win32' ? 'hugo.exe' : 'hugo')
}

function createCSSProbe (root, scratch, resolved) {
  const token = randomBytes(8).toString('hex')
  const markers = { kept: `hinode-floor-kept-${token}`, unused: `hinode-floor-unused-${token}` }
  const assets = path.join(scratch, 'probe-assets')
  const content = path.join(scratch, 'probe-content')
  const layouts = path.join(scratch, 'probe-layouts')
  mkdirSync(path.join(assets, 'scss/theme'), { recursive: true })
  const nestedIcon = `icons/${markers.kept}/accordion.svg`
  mkdirSync(path.dirname(path.join(assets, nestedIcon)), { recursive: true })
  writeFileSync(path.join(assets, nestedIcon), readFileSync(path.join(root, 'assets', stockIcon)))
  const nestedIconURL = new URL(nestedIcon, resolved.baseurl).pathname
  const slug = `floor-postcss-probe-${token}`
  const pageDir = path.join(content, slug)
  mkdirSync(pageDir, { recursive: true })
  const layoutDir = path.join(layouts, 'floor-css-probe')
  mkdirSync(layoutDir, { recursive: true })
  // Colons are valid in Unix asset paths. These two source/target pairs must stay distinct.
  const checkOptionalTargets = process.platform !== 'win32'
  const optionalStyles = checkOptionalTargets ? `
{{ partial "head/stylesheet.html" (dict "source" "scss/one.scss" "target" "css/two.scss:css/collision.css" "core" false) }}
{{ partial "head/stylesheet.html" (dict "source" "scss/one.scss:css/two.scss" "target" "css/collision.css" "core" false) }}
` : ''
  if (checkOptionalTargets) {
    mkdirSync(path.join(assets, 'scss/one.scss:css'), { recursive: true })
    writeFileSync(path.join(assets, 'scss/one.scss'), 'head link{--hinode-floor-target:first}')
    writeFileSync(path.join(assets, 'scss/one.scss:css/two.scss'), 'head link{--hinode-floor-target:second}')
  }
  writeFileSync(path.join(layoutDir, 'single.html'), `<!doctype html>
<html><head>
{{ .Scratch.Set "modules" (partialCached "utilities/InitModules.html" .) }}
{{ partial "head/stylesheet-core.html" . }}
${optionalStyles}
{{ with (templates.Defer (dict "key" "floor-css-probe")) }}
<meta name="hinode-floor-phase" content="hinode-deferred-probe-ready">
{{ end }}
</head><body>{{ .Content }}</body></html>
`)
  const localStyle = path.join(root, 'exampleSite/assets/scss/theme/theme.scss')
  const style = readFileSync(existsSync(localStyle) ? localStyle : path.join(root, 'assets/scss/theme/theme.scss'), 'utf8')
  writeFileSync(path.join(assets, 'scss/theme/theme.scss'), [
    style,
    `.${markers.kept}{color:rgb(1,2,3);background-image:url("${nestedIconURL}")}`,
    `.${markers.unused}{color:rgb(4,5,6)}`,
    `.${markers.unused}[type=checkbox]{color:rgb(7,8,9)}`,
    'head link{--hinode-floor-probe-link:kept}',
    ''
  ].join('\n'))
  writeFileSync(path.join(pageDir, 'index.md'),
    `+++
title = "PostCSS floor probe"
type = "floor-css-probe"
+++

## Retained rule {.${markers.kept}}

{{< floor-css-probe.inline >}}
<div class="form-check">
  <input class="form-check-input" id="probe-checkbox" type="checkbox" checked>
  <label class="form-check-label" for="probe-checkbox">Checked checkbox</label>
</div>
<div class="form-check">
  <input class="form-check-input" id="probe-radio" type="radio" checked>
  <label class="form-check-label" for="probe-radio">Selected radio button</label>
</div>
<h1 class="display-4">Display heading</h1>
<p class="h1 display-4">Display heading style</p>
<button class="btn btn-primary dropdown-toggle" type="button" data-bs-toggle="dropdown">Dropdown</button>
<div class="dropup"><button class="btn btn-primary dropdown-toggle" type="button" data-bs-toggle="dropdown">Dropup</button></div>
<div class="dropend"><button class="btn btn-primary dropdown-toggle" type="button" data-bs-toggle="dropdown">Dropend</button></div>
<div class="dropstart"><button class="btn btn-primary dropdown-toggle" type="button" data-bs-toggle="dropdown">Dropstart</button></div>
<div class="bg-primary-subtle fill-primary-subtle"><a href="#contrast">Dark subtle link</a></div>
{{< /floor-css-probe.inline >}}
`)
  const mounts = resolved.module?.mounts
  assert.ok(Array.isArray(mounts), 'floor source mounts missing')
  const language = mounts.find(mount => mount.target === 'content')
  assert.ok(language, 'floor language content mount missing')
  const config = path.join(scratch, 'probe.json')
  // Retain the resolved multilingual/default mounts rather than flattening content languages.
  writeFileSync(config, JSON.stringify({
    module: { mounts: [
      { source: assets, target: 'assets' }, { ...language, source: content },
      { source: layouts, target: 'layouts' }, ...mounts
    ] },
    segments: { 'floor-css-link': { includes: [{ path: `/${slug}`, output: 'html' }] } }
  }))
  return { config, markers, nestedIcon, slug, checkOptionalTargets }
}

const entryFile = process.argv[1]
const evalMode = process.execArgv.some(arg => /^(?:-e|-p|--eval(?:=|$)|--print(?:=|$))/.test(arg))
const runAsMain = import.meta.main ?? Boolean(entryFile && entryFile !== '-' && !evalMode && realpathSync(path.resolve(entryFile)) === sourceFile)
if (runAsMain) {
  const root = path.resolve(path.dirname(sourceFile), '..')
  const scratch = mkdtempSync(path.join(os.tmpdir(), 'hinode-hugo-floor-'))
  try {
    const binary = process.env.HUGO_FLOOR_BIN ? path.resolve(process.env.HUGO_FLOOR_BIN) : await downloadFloor(scratch)
    const version = run(binary, ['version'])
    assert.equal(version.status, 0, 'floor version command failed')
    assertFloorVersion(version.stdout.trim())
    console.log(version.stdout.trim())
    const site = path.join(root, 'exampleSite')
    const configDir = path.join(site, 'config')
    const config = run(binary, ['config', '--source', site, '--configDir', configDir,
      '--environment', 'production', '--format', 'json'], { cwd: scratch })
    assert.equal(config.status, 0, `floor config command failed: ${config.stderr}`)
    process.stderr.write(config.stderr)
    const resolved = JSON.parse(config.stdout)
    const probe = createCSSProbe(root, scratch, resolved)
    const publicDir = path.join(scratch, 'public')
    const args = ['--gc', '--minify', '--printPathWarnings', '--logLevel', 'info', '--environment', 'production',
      '--source', site, '--configDir', configDir, '--config', probe.config]
    const options = {
      // An empty parent cwd prevents root-site stats from masking an incorrect adapter cwd.
      cwd: scratch,
      env: {
        ...process.env,
        // Both accent link colors need fallback ink on this palette's dark fill.
        HUGO_PARAMS_STYLE_PRIMARY: '#15122a',
        HUGO_RESOURCEDIR: path.join(scratch, 'resources')
      }
    }
    // This layout emits no other link tags, so the stylesheet tag must reach Hugo's stats itself.
    const linkDir = path.join(scratch, 'link-only')
    const linkBuild = run(binary, [...args, '--renderSegments', 'floor-css-link', '--destination', linkDir], options)
    assertFloorBuild(`${linkBuild.stdout}\n${linkBuild.stderr}`, linkBuild.status)
    const linkCSS = path.join(linkDir, 'css')
    const mainCSS = readdirSync(linkCSS).find(name => /^main\.min\.[0-9a-f]+\.css$/.test(name))
    assert.ok(mainCSS, 'link-only probe did not publish its main stylesheet')
    assert.match(readFileSync(path.join(linkCSS, mainCSS), 'utf8'), /--hinode-floor-probe-link:kept/,
      'purge removed a rule for the only link element in the rendered page')
    console.log('PASS production CSS retains selectors for the stylesheet link element')
    if (probe.checkOptionalTargets) {
      const linkHTML = readFileSync(path.join(linkDir, resolved.defaultcontentlanguage, probe.slug, 'index.html'), 'utf8')
      const hrefs = [...linkHTML.matchAll(/href="?(\/css\/(?:two\.scss:css\/)?collision\.min\.[0-9a-f]+\.css)/g)]
        .map(match => match[1])
      assert.equal(new Set(hrefs).size, 2, 'distinct optional stylesheet requests must emit distinct URLs')
      for (const [prefix, marker] of [['/css/two.scss:css/', 'first'], ['/css/', 'second']]) {
        const href = hrefs.find(url => url.startsWith(`${prefix}collision.min.`))
        assert.ok(href, `missing optional CSS target for ${marker}`)
        const asset = readFileSync(path.join(linkDir, href.slice(1)), 'utf8')
        assert.ok(asset.includes(`--hinode-floor-target:${marker}`), `wrong optional stylesheet for ${href}`)
      }
      console.log('PASS distinct optional stylesheet source and target pairs')
    }

    const build = run(binary, [...args, '--destination', publicDir], options)
    process.stdout.write(build.stdout)
    process.stderr.write(build.stderr)
    assertFloorBuild(`${build.stdout}\n${build.stderr}`, build.status)
    assertFloorHeaders(binary, publicDir, scratch)
    console.log('PASS production root header targets are unique and valid TOML')
    const cssDir = path.join(publicDir, 'css')
    const stylesheets = readdirSync(cssDir).filter(name => name.endsWith('.css'))
    assert.ok(stylesheets.length, 'production CSS output missing')
    const css = stylesheets.map(filename => readFileSync(path.join(cssDir, filename), 'utf8')).join('\n')
    assertFloorCSS(css, probe.markers)
    assertFloorIcons(css, publicDir, resolved.baseurl, probe.nestedIcon)
    const probeHTML = readFileSync(path.join(publicDir, resolved.defaultcontentlanguage, probe.slug, 'index.html'), 'utf8')
    assert.match(probeHTML, /hinode-deferred-probe-ready/, 'an independent deferred block did not run alongside the production CSS')
    assert.doesNotMatch(probeHTML, /__hdeferred\//, 'unresolved deferred output in the production page')
    console.log('PASS production SVG targets are unique, rendered and linked from CSS')
    console.log('PASS production CSS retains required type and class attribute selectors')
    console.log('PASS production dropdown caret border declarations')
    console.log('PASS production dark subtle link fallback')
    const classes = JSON.parse(readFileSync(path.join(site, 'hugo_stats.json'), 'utf8')).htmlElements.classes
    assert.ok(classes.includes(probe.markers.kept) && !classes.includes(probe.markers.unused), 'fresh probe stats missing')
    console.log('PASS Hugo extended 0.158.0 production PostCSS build')
    if (process.argv.includes('--card-layout')) {
      const { verifyCardLayout } = await import('./test-card-layout.mjs')
      await verifyCardLayout(publicDir)
    }
    if (process.argv.includes('--table-footer')) {
      const { verifyTableFooter } = await import('./test-table-footer.mjs')
      await verifyTableFooter(publicDir)
    }
    if (process.argv.includes('--table-sticky-header')) {
      const { verifyTableStickyHeader } = await import('./test-table-sticky-header.mjs')
      await verifyTableStickyHeader(publicDir)
    }
  } catch (error) {
    console.error(`Hugo floor check failed: ${error.message}`)
    process.exitCode = 1
  } finally {
    rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}
