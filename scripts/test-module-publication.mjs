import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const scratch = mkdtempSync(path.join(os.tmpdir(), 'hinode-module-publication-'))

function build (contentDir) {
  const directory = mkdtempSync(path.join(scratch, contentDir + '-'))
  const destination = path.join(directory, 'public')
  const result = spawnSync('hugo', [
    '--source', 'tests/module-publication', '--contentDir', path.join(root, 'tests/module-publication', contentDir), '--noBuildLock'
  ], {
    cwd: root,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    env: {
      ...process.env,
      HUGO_PUBLISHDIR: destination,
      HUGO_RESOURCEDIR: path.join(directory, 'resources')
    }
  })
  if (result.error) throw result.error
  const log = result.stdout + result.stderr
  assert.equal(result.status, 0, log)
  return { destination, log }
}

const unused = build('content-unused')
assert.equal(existsSync(path.join(unused.destination, 'probe', 'probe.txt')), false)

const active = build('content')
assert.equal(readFileSync(path.join(active.destination, 'probe', 'probe.txt'), 'utf8'), 'optional module probe\n')
for (const page of ['frontmatter', 'shortcode', 'repeated-a', 'repeated-b']) {
  assert.equal(existsSync(path.join(active.destination, page, 'index.html')), true, page)
}
assert.doesNotMatch(active.log, /Duplicate target paths:[^\n]*probe[\\/]probe\.txt/)

const shortcode = build('content-shortcode')
assert.equal(readFileSync(path.join(shortcode.destination, 'probe', 'probe.txt'), 'utf8'), 'optional module probe\n')

after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
