import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parseFragment } from 'parse5'

const root = fileURLToPath(new URL('../', import.meta.url))
const scratch = mkdtempSync(path.join(os.tmpdir(), 'hinode-http-schemes-'))
const external = 'HTTPS://example.net/Path%20Name?q=Case#Fragment'
const requests = []
const server = createServer((request, response) => {
  requests.push(request.url)
  response.writeHead(404).end()
})
let remoteOrigin

before(async () => {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  remoteOrigin = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  await new Promise(resolve => server.close(resolve))
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

async function build (mode, mount = '', { strict = false, status = 0 } = {}) {
  const output = mkdtempSync(path.join(scratch, mode + '-'))
  const child = spawn('hugo', [
    '-s', 'tests/templates', '-b', 'https://example.org' + mount + '/',
    '-e', 'http-schemes', '--renderSegments', 'http-schemes', '--noBuildLock'
  ], {
    cwd: root,
    shell: process.platform === 'win32',
    env: {
      ...process.env,
      HUGO_PARAMS_TESTS_HTTPMODE: mode,
      HUGO_PARAMS_TESTS_REMOTEORIGIN: remoteOrigin,
      ...(strict ? { HUGO_PARAMS_DEBUGGING_FAILONMISSINGIMAGE: 'true' } : {}),
      HUGO_PUBLISHDIR: path.join(output, 'public'),
      HUGO_RESOURCEDIR: path.join(output, 'resources')
    }
  })
  let log = ''
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8').on('data', chunk => { log += chunk })
  }
  const [code] = await once(child, 'close')
  assert.equal(code, status, log)
  if (status !== 0) return { log }
  const html = readFileSync(path.join(output, 'public/http-schemes/index.html'), 'utf8')
  return { log, document: parseFragment(html) }
}

const attributes = node => Object.fromEntries((node.attrs || []).map(({ name, value }) => [name, value]))

function * descendants (node) {
  yield node
  for (const child of node.childNodes || []) yield * descendants(child)
}

function hrefs (document, id) {
  const wrapper = [...descendants(document)].find(node => attributes(node).id === id)
  assert.ok(wrapper, id)
  return [...descendants(wrapper)].filter(node => node.tagName === 'a').map(node => attributes(node).href)
}

for (const mount of ['', '/sub']) {
  test(`navigation preserves HTTP(S) addresses at ${mount || '/'}`, async () => {
    const { document } = await build('navigation', mount)
    assert.deepEqual(hrefs(document, 'navbar-upper'), [external])
    const timeline = hrefs(document, 'timeline')
    assert.deepEqual(timeline, [external, 'https://example.net/releases/http-handbook',
      external, 'https://example.net/releases/http-handbook'])
    for (const id of ['rail', 'plain-group']) {
      const links = hrefs(document, id)
      if (id === 'rail') assert.ok(links.includes(mount + '/internal-page/'), links.join('\n'))
      assert.ok(links.filter(href => href === external).length >= 3, links.join('\n'))
      assert.ok(links.includes(external.replace('HTTPS', 'https')), links.join('\n'))
      assert.ok(links.every(href => !href.includes('Fragment/')), links.join('\n'))
    }
    assert.deepEqual(hrefs(document, 'static-download'), ['/img/order.svg'])
  })

  test(`local link validation respects the origin and base at ${mount || '/'}`, async () => {
    const { document } = await build('links', mount)
    assert.deepEqual(hrefs(document, 'local'), [mount + '/internal-page/?q=Case%2f+Value&force=true#Some%20Anchor'])
    assert.deepEqual(hrefs(document, 'static'), [mount + '/img/order.svg'])
    assert.deepEqual(hrefs(document, 'static-escaped'), [mount + '/img/order%20sample.svg?q=Case%2f+Value#Icon'])
    assert.deepEqual(hrefs(document, 'static-space'), [mount + '/img/order%20sample.svg'])
    assert.deepEqual(hrefs(document, 'foreign'), [external])
    assert.deepEqual(hrefs(document, 'port'), ['https://example.org:8443/path'])
    assert.deepEqual(hrefs(document, 'double-slash'), ['https://example.org' + mount + '//other.example/path?q=Case#Fragment'])
    if (mount) assert.deepEqual(hrefs(document, 'outside'), ['https://example.org/sub-other/path'])
  })
}

test('failed remote SVG fetches retain both URLs and local SVGs still resolve', async () => {
  const count = requests.length
  const { document, log } = await build('images', '/sub')
  const fetched = requests.slice(count)
  assert.ok(fetched.includes('/missing.svg'), 'missing lowercase SVG request')
  assert.ok(fetched.includes('/missing.svg?size=Case%2fValue'), 'missing uppercase SVG request with query')
  assert.equal((log.match(/WARN +partial .*Cannot find vector image resource/g) || []).length, 2)
  const images = [...descendants(document)].map(attributes).filter(attrs => attrs.class === 'scheme-image')
  assert.deepEqual(images.map(attrs => attrs['data-target']), [
    remoteOrigin + '/missing.svg', remoteOrigin.replace('http:', 'HTTP:') + '/missing.svg?size=Case%2fValue', '/sub/img/order.svg', '/sub/bundle.svg'
  ])
  assert.equal(images[3]['data-bundle'], 'true')
})

test('strict SVG validation retains the page-specific diagnostic', async () => {
  const { log } = await build('images', '', { strict: true, status: 1 })
  assert.equal((log.match(/ERROR +partial .*Cannot find vector image resource: http-schemes[\\/]index.md/g) || []).length, 2)
})

test('both download renderers reject remote URLs explicitly', async () => {
  const { log } = await build('downloads', '', { status: 1 })
  assert.match(log, /Download must reference a local static file for page 'http-schemes[\\/]index.md'/)
  assert.match(log, /Download must reference a local static file for page 'http-schemes-share.md'/)
  assert.doesNotMatch(log, /fileExists|Cannot find download file/)
})
