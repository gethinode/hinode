# On-demand Optional-module Asset Publication Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Publish Mermaid, KaTeX, and Leaflet distributable files only on pages that activate each optional module while preserving their current URLs.

**Architecture:** Hinode dispatches an optional `_partials/footer/publish/<module>.html` hook after resolving active page modules. Module hooks delegate glob validation and publication to a shared `mod-utils` helper, with heavy files mounted under `assets/` at their existing public paths.

**Tech Stack:** Hugo 0.170.1 templates and modules, Go workspaces, Node.js test runner, pnpm/npm, Markdown.

**Spec:** `docs/superpowers/specs/2026-12-20-optional-module-asset-publication-design.md`

## Global Constraints

- Existing public asset URLs are compatibility requirements.
- Both front-matter activation and shortcode-registered dependencies must trigger publication.
- A missing publish hook is valid; a declared asset pattern with no matches fails with the module, page, and pattern in the diagnostic.
- Core-module mounts and the later proposal to change Hinode's imports remain unchanged.
- Mermaid 12.4 includes ELK in its main bundle; do not recreate a separate ELK mount or gate.
- Leave unrelated working-tree changes in `gethinode.com` and `mod-utils` untouched.
- Run coordinated module verification through a temporary Go workspace until new module versions are released.

## Review Focus

- An unused module must emit no distributable files; Task 1's unused-site build pins this.
- A dependency registered while rendering `.Content` must publish before the footer finishes; Task 1's shortcode page pins this.
- Absolute imports and runtime chunk paths must retain their exact URLs and bytes; Tasks 3 and 7 pin this for Mermaid.
- Multiple active pages must not produce duplicate-target warnings or duplicate files; Task 1's repeated pages pin this.
- Missing hooks must be harmless while missing declared assets must fail clearly; Tasks 1 and 2 pin both behaviors.

---

### Task 1: Hinode Optional-module Publish Dispatcher

**Files:**
- Modify: `hinode/layouts/_partials/footer/scripts.html:192-195`
- Create: `hinode/tests/module-publication/hugo.toml`
- Create: `hinode/tests/module-publication/layouts/home.html`
- Create: `hinode/tests/module-publication/layouts/page.html`
- Create: `hinode/tests/module-publication/layouts/_shortcodes/probe.html`
- Create: `hinode/tests/module-publication/layouts/_partials/footer/publish/probe.html`
- Create: `hinode/tests/module-publication/assets/probe/probe.txt`
- Create: `hinode/tests/module-publication/content-unused/_index.md`
- Create: `hinode/tests/module-publication/content/frontmatter.md`
- Create: `hinode/tests/module-publication/content/shortcode.md`
- Create: `hinode/tests/module-publication/content/repeated-a.md`
- Create: `hinode/tests/module-publication/content/repeated-b.md`
- Create: `hinode/scripts/test-module-publication.mjs`
- Modify: `hinode/package.json:61,70-79`

**Interfaces:**
- Consumes: the existing optional `$modules` set in `footer/scripts.html` and `templates.Exists`.
- Produces: `_partials/footer/publish/<module>.html`, invoked as `partial $publisher (dict "page" $args.page)` for every active optional module.

- [ ] **Step 1: Write the failing dispatcher test and fixture**

Configure `hugo.toml` with two optional modules, mounts for the root footer and utilities, and the fixture's assets/layouts:

```toml
baseURL = 'https://example.org/'
disableKinds = ['section', 'taxonomy', 'term', 'RSS', 'sitemap', 'robotsTXT', '404']

[params.modules.probe]
  integration = 'optional'
  disableTemplate = true
[params.modules.plain]
  integration = 'optional'
  disableTemplate = true

[[module.mounts]]
  source = 'assets'
  target = 'assets'
[[module.mounts]]
  source = 'layouts'
  target = 'layouts'
[[module.mounts]]
  source = '../../layouts/_partials/footer/scripts.html'
  target = 'layouts/_partials/footer/scripts.html'
[[module.mounts]]
  source = '../../layouts/_partials/templates/script.html'
  target = 'layouts/_partials/templates/script.html'
[[module.mounts]]
  source = '../../layouts/_partials/utilities'
  target = 'layouts/_partials/utilities'
[[module.mounts]]
  source = '../../data/structures'
  target = 'data/structures'
[[module.mounts]]
  source = '../../_vendor/github.com/gethinode/mod-utils/v6/layouts'
  target = 'layouts'
[[module.mounts]]
  source = '../../_vendor/github.com/gethinode/mod-utils/v6/data'
  target = 'data'
```

Use `probe.txt` with exact content `optional module probe\n`. The probe publish hook is:

```go-html-template
{{- with resources.Get "probe/probe.txt" -}}
    {{- .Publish -}}
{{- else -}}
    {{- errorf "probe asset missing on %s" .page.RelPermalink -}}
{{- end -}}
```

The shortcode registers the dependency:

```go-html-template
{{- partial "utilities/AddModule.html" (dict "page" .Page "module" "probe") -}}
```

Render `.Content` and then the optional footer in `page.html`; `home.html` renders only the footer. Give `frontmatter.md` YAML front matter `modules: ['probe', 'plain']`, place `{{< probe >}}` in `shortcode.md`, and give both repeated pages `modules: ['probe']`. Leave the unused home page without modules.

Write `test-module-publication.mjs` with a `build(contentDir)` helper that runs Hugo with temporary publish/resource directories and returns `{ destination, log }`. Its core assertions are:

```js
const unused = build('content-unused')
assert.equal(existsSync(path.join(unused.destination, 'probe', 'probe.txt')), false)

const active = build('content')
assert.equal(readFileSync(path.join(active.destination, 'probe', 'probe.txt'), 'utf8'), 'optional module probe\n')
for (const page of ['frontmatter', 'shortcode', 'repeated-a', 'repeated-b']) {
  assert.equal(existsSync(path.join(active.destination, page, 'index.html')), true, page)
}
assert.doesNotMatch(active.log, /Duplicate target paths:[^\n]*probe[\\/]probe\.txt/)
```

Add `test:module-publication` to `package.json` and insert it into the main `test` chain. Add `pretest:module-publication` running `pnpm mod:vendor`, following the neighboring Hugo fixture commands.

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test:module-publication`
Expected: FAIL because `probe/probe.txt` is absent from the active build.

- [ ] **Step 3: Add the optional-module dispatcher**

Immediately after the `$modules` selection in `footer/scripts.html`, add:

```go-html-template
{{- if eq $args.type "optional" -}}
    {{- range $modules -}}
        {{- $publisher := printf "_partials/footer/publish/%s.html" . -}}
        {{- if templates.Exists $publisher -}}
            {{- partial $publisher (dict "page" $args.page) -}}
        {{- end -}}
    {{- end -}}
{{- end -}}
```

- [ ] **Step 4: Run focused and existing tests**

Run: `pnpm test:module-publication && pnpm test:templates`
Expected: PASS, including front-matter, shortcode, repeated-page, no-hook, and unused-site assertions.

- [ ] **Step 5: Commit the dispatcher and tests**

```bash
git add layouts/_partials/footer/scripts.html tests/module-publication scripts/test-module-publication.mjs package.json
git commit -m "feat: publish optional module assets on demand"
```

### Task 2: Shared mod-utils Publication Helper

**Files:**
- Create: `mod-utils/layouts/_partials/utilities/PublishAssets.html`
- Create: `mod-utils/exampleSite/assets/probe.txt`
- Create: `mod-utils/exampleSite/publication-error.toml`
- Modify: `mod-utils/exampleSite/config/_default/params.toml`
- Modify: `mod-utils/exampleSite/layouts/_default/home.html`
- Create: `mod-utils/tests/publication.mjs`
- Modify: `mod-utils/package.json:27`

**Interfaces:**
- Consumes: Hugo `resources.Match` and resource `.Publish`.
- Produces: `partial "utilities/PublishAssets.html" (dict "module" string "patterns" []string "page" page)`; emits no HTML and returns no value.

- [ ] **Step 1: Write failing publication and error tests**

Set `exampleSite/assets/probe.txt` to `shared publication probe\n` and add `assetPattern = 'probe.txt'` under `[test]` in the example params. Add `publication-error.toml`:

```toml
[params.test]
  assetPattern = 'missing.txt'
```

Invoke the helper from the example home layout:

```go-html-template
{{- partial "utilities/PublishAssets.html" (dict
    "module" "publication-test"
    "patterns" (slice site.Params.test.assetPattern)
    "page" .
) -}}
```

Write `tests/publication.mjs` to assert the default build contains exact bytes and that the alternate config fails clearly:

```js
assert.equal(readFileSync('exampleSite/public/probe.txt', 'utf8'), 'shared publication probe\n')
const failure = spawnSync('hugo', [
  '-s', 'exampleSite', '--config', 'hugo.toml,publication-error.toml',
  '--destination', errorDestination, '--noBuildLock'
], { encoding: 'utf8' })
assert.notEqual(failure.status, 0)
assert.match(failure.stdout + failure.stderr, /publication-test/)
assert.match(failure.stdout + failure.stderr, /missing\.txt/)
assert.match(failure.stdout + failure.stderr, /\//)
```

Change the standard test script to `hugo -s exampleSite && node tests/golden.mjs && node tests/publication.mjs`.

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test`
Expected: FAIL because `PublishAssets.html` does not exist.

- [ ] **Step 3: Implement the shared helper**

Create `PublishAssets.html`:

```go-html-template
{{- $module := .module -}}
{{- $pageURL := .page.RelPermalink -}}
{{- range $pattern := .patterns -}}
    {{- $matches := resources.Match $pattern -}}
    {{- if eq (len $matches) 0 -}}
        {{- errorf "Cannot publish assets for module %q on page %q: pattern %q matched no resources" $module $pageURL $pattern -}}
    {{- end -}}
    {{- range $matches -}}
        {{- .Publish -}}
    {{- end -}}
{{- end -}}
```

- [ ] **Step 4: Run the standard tests**

Run: `pnpm test`
Expected: PASS, including all existing golden groups, exact publication bytes, and the unmatched-pattern error.

- [ ] **Step 5: Create the coordinated workspace for downstream tests**

```bash
workspace=$(mktemp -d)
cd "$workspace"
go work init
go work use \
  /absolute/path/to/hinode \
  /absolute/path/to/hinode/exampleSite \
  /absolute/path/to/mod-utils \
  /absolute/path/to/mod-mermaid \
  /absolute/path/to/mod-mermaid/exampleSite \
  /absolute/path/to/mod-katex \
  /absolute/path/to/mod-katex/exampleSite \
  /absolute/path/to/mod-leaflet \
  /absolute/path/to/mod-leaflet/exampleSite
```

Retain `$workspace/go.work` as `/absolute/path/to/coordinated.go.work` in the following tasks and remove it during final cleanup.

- [ ] **Step 6: Commit only this task's files**

```bash
git add layouts/_partials/utilities/PublishAssets.html exampleSite/assets/probe.txt exampleSite/publication-error.toml exampleSite/config/_default/params.toml exampleSite/layouts/_default/home.html tests/publication.mjs package.json
git commit -m "feat: add on-demand asset publication helper"
```

### Task 3: Mermaid Asset Migration

**Files:**
- Modify: `mod-mermaid/config.toml:6-12`
- Create: `mod-mermaid/layouts/_partials/footer/publish/mermaid.html`
- Modify: `mod-mermaid/exampleSite/layouts/_partials/footer/scripts.html`
- Create: `mod-mermaid/scripts/publication.test.mjs`

**Interfaces:**
- Consumes: Task 1's hook signature and Task 2's `PublishAssets` signature.
- Produces: `/js/mermaid/mermaid.esm.min.mjs` and `/js/mermaid/chunks/mermaid.esm.min/**` when Mermaid is active.

- [ ] **Step 1: Move the mounts and write the failing publication test**

Change both Mermaid mount targets from `static/` to `assets/` without changing the path below that root:

```toml
[[module.mounts]]
  source = "dist/mermaid.esm.min.mjs"
  target = "assets/js/mermaid/mermaid.esm.min.mjs"
[[module.mounts]]
  source = "dist/chunks/mermaid.esm.min"
  target = "assets/js/mermaid/chunks/mermaid.esm.min"
```

Add a Node test that runs the example build and checks the main file, at least one runtime chunk, and exact equality with `dist/`:

```js
const output = path.join('exampleSite', 'public')
const main = path.join(output, 'js', 'mermaid', 'mermaid.esm.min.mjs')
assert.deepEqual(readFileSync(main), readFileSync(path.join('dist', 'mermaid.esm.min.mjs')))
const chunks = path.join(output, 'js', 'mermaid', 'chunks', 'mermaid.esm.min')
assert.ok(readdirSync(chunks).some(file => file.endsWith('.mjs')))
```

Register the test in the existing `scripts/*.test.mjs` glob; no package-script change is needed. Run with a temporary workspace that uses the local `mod-utils` working tree.

- [ ] **Step 2: Run the test to verify it fails**

Run: `HUGO_MODULE_WORKSPACE=/absolute/path/to/coordinated.go.work pnpm test`
Expected: FAIL because the new hook is absent and the example footer does not publish on demand.

- [ ] **Step 3: Add the Mermaid hook and example invocation**

Create the hook:

```go-html-template
{{- partial "utilities/PublishAssets.html" (dict
    "module" "mermaid"
    "patterns" (slice
        "js/mermaid/mermaid.esm.min.mjs"
        "js/mermaid/chunks/mermaid.esm.min/**"
    )
    "page" .page
) -}}
```

At the start of the example footer, invoke `footer/publish/mermaid.html` with `(dict "page" .page)`.

- [ ] **Step 4: Run Mermaid tests through the coordinated workspace**

Run: `HUGO_MODULE_WORKSPACE=/absolute/path/to/coordinated.go.work pnpm test`
Expected: PASS; bundle tests pass and published Mermaid files are byte-identical to `dist/`.

- [ ] **Step 5: Commit Mermaid changes**

```bash
git add config.toml layouts/_partials/footer/publish/mermaid.html exampleSite/layouts/_partials/footer/scripts.html scripts/publication.test.mjs
git commit -m "feat: publish Mermaid assets on demand"
```

### Task 4: KaTeX Asset Migration

**Files:**
- Modify: `mod-katex/config.toml:15-17`
- Create: `mod-katex/layouts/_partials/footer/publish/katex.html`
- Modify: `mod-katex/exampleSite/layouts/_default/baseof.html:12-16`

**Interfaces:**
- Consumes: Tasks 1 and 2's publication interfaces.
- Produces: `/fonts/KaTeX_*` files when KaTeX is active.

- [ ] **Step 1: Capture the failing used-site assertion**

Before migration, build the example through the coordinated workspace and record that `/fonts/` contains KaTeX files. Change the font mount target to `assets/fonts`; rebuild before adding the hook and assert the expected font is absent:

```bash
test ! -e exampleSite/public/fonts/KaTeX_Main-Regular.woff2
```

Expected: the assertion succeeds, demonstrating that the example does not yet publish the moved asset.

- [ ] **Step 2: Add the KaTeX hook and example invocation**

Create the hook:

```go-html-template
{{- partial "utilities/PublishAssets.html" (dict
    "module" "katex"
    "patterns" (slice "fonts/KaTeX_*")
    "page" .page
) -}}
```

Invoke `footer/publish/katex.html` with `(dict "page" .)` near the end of the example `baseof.html`.

- [ ] **Step 3: Verify standard build and stable font bytes**

Run: `HUGO_MODULE_WORKSPACE=/absolute/path/to/coordinated.go.work npm test`
Then compare every published KaTeX font with its `dist/fonts` counterpart:

```bash
cmp dist/fonts/KaTeX_Main-Regular.woff2 exampleSite/public/fonts/KaTeX_Main-Regular.woff2
```

Expected: build PASS and `cmp` exits 0.

- [ ] **Step 4: Commit KaTeX changes**

```bash
git add config.toml layouts/_partials/footer/publish/katex.html exampleSite/layouts/_default/baseof.html
git commit -m "feat: publish KaTeX fonts on demand"
```

### Task 5: Leaflet Asset Migration

**Files:**
- Modify: `mod-leaflet/config.toml:14-16`
- Create: `mod-leaflet/layouts/_partials/footer/publish/leaflet.html`
- Modify: `mod-leaflet/exampleSite/layouts/_default/baseof.html`

**Interfaces:**
- Consumes: Tasks 1 and 2's publication interfaces.
- Produces: `/css/images/**` Leaflet images when Leaflet is active.

- [ ] **Step 1: Capture the failing used-site assertion**

Change the image mount target to `assets/css/images` and build the example through the coordinated workspace before adding the hook. Assert that the moved marker icon is absent:

```bash
test ! -e exampleSite/public/css/images/marker-icon.png
```

Expected: the assertion succeeds, demonstrating the need for explicit publication.

- [ ] **Step 2: Add the Leaflet hook and example invocation**

Create the hook:

```go-html-template
{{- partial "utilities/PublishAssets.html" (dict
    "module" "leaflet"
    "patterns" (slice "css/images/*.png")
    "page" .page
) -}}
```

Invoke `footer/publish/leaflet.html` with `(dict "page" .)` near the end of the example `baseof.html`.

- [ ] **Step 3: Verify standard build and stable image bytes**

Run: `HUGO_MODULE_WORKSPACE=/absolute/path/to/coordinated.go.work pnpm test`
Then compare the marker icon with its distribution source:

```bash
cmp dist/images/marker-icon.png exampleSite/public/css/images/marker-icon.png
```

Expected: build PASS and `cmp` exits 0.

- [ ] **Step 4: Commit Leaflet changes**

```bash
git add config.toml layouts/_partials/footer/publish/leaflet.html exampleSite/layouts/_default/baseof.html
git commit -m "feat: publish Leaflet images on demand"
```

### Task 6: Correct Module Documentation

**Files:**
- Modify: `gethinode.com/content/docs/configuration/modules.md:14-25,32-42,240-252`

**Interfaces:**
- Consumes: the approved on-demand behavior and Hugo's direct/transitive import semantics.
- Produces: user-facing import opt-out and asset-publication documentation.

- [ ] **Step 1: Replace the inaccurate disable guidance**

Document a direct import opt-out with this example and state that it does not disable Hinode's transitive imports:

```toml
[[module.imports]]
  path = "github.com/gethinode/mod-mermaid/v5"
  disable = true
```

Add the transitive opt-out example, retaining every required Hinode import except Mermaid:

```toml
[[module.imports]]
  path = "github.com/gethinode/hinode/v3"
  ignoreImports = true
[[module.imports]]
  path = "github.com/gethinode/mod-bootstrap"
[[module.imports]]
  path = "github.com/gethinode/mod-csp"
[[module.imports]]
  path = "github.com/gethinode/mod-flexsearch/v5"
[[module.imports]]
  path = "github.com/gethinode/mod-fontawesome/v6"
[[module.imports]]
  path = "github.com/gethinode/mod-google-analytics/v2"
[[module.imports]]
  path = "github.com/gethinode/mod-katex"
[[module.imports]]
  path = "github.com/gethinode/mod-leaflet/v3"
[[module.imports]]
  path = "github.com/gethinode/mod-lottie/v3"
[[module.imports]]
  path = "github.com/gethinode/mod-simple-datatables/v4"
[[module.imports]]
  path = "github.com/gethinode/mod-utils/v6"
```

State explicitly that this list must be kept in step with Hinode during upgrades.

- [ ] **Step 2: Document on-demand files and current ELK behavior**

Add to the optional-module explanation:

```markdown
Optional modules publish their distributable assets only when a page activates the module through frontmatter or a supported shortcode. Custom templates that reference these files directly must also activate the module on that page.
```

Change the Mermaid `elk` row to match the module README:

```markdown
| `mermaid.elk` | false | Retained for compatibility. The bundled Mermaid includes the ELK layout engine. |
```

Update the surrounding text to say ELK layouts use the engine included with Mermaid.

- [ ] **Step 3: Run documentation checks**

Run: `pnpm exec markdownlint-cli2 content/docs/configuration/modules.md && pnpm build`
Expected: PASS with no new warnings.

- [ ] **Step 4: Commit only the modules page**

```bash
git add content/docs/configuration/modules.md
git commit -m "docs: explain optional module asset publication"
```

### Task 7: Coordinated Verification and Hinode Dependency Update

**Files:**
- Modify after releases: `hinode/go.mod`
- Modify after releases: `hinode/go.sum`
- Modify after releases when the direct selection changes: `hinode/exampleSite/go.mod` and `hinode/exampleSite/go.sum`
- Regenerate locally after releases, intentionally untracked: `hinode/_vendor/modules.txt` and vendored module files
- Create only outside the repositories: temporary `coordinated.go.work` and build directories

**Interfaces:**
- Consumes: all preceding tasks and their released module versions.
- Produces: a minimal site with no unused optional-module files and an example site with stable used-module assets.

- [ ] **Step 1: Activate the temporary coordinated workspace**

Reuse `$workspace/go.work` created in Task 2 and set it for local verification:

```bash
export HUGO_MODULE_WORKSPACE=/absolute/path/to/coordinated.go.work
```

Do not commit this file.

- [ ] **Step 2: Verify a minimal build omits all migrated assets**

Run Hugo directly against `hinode/` with temporary destination and resource directories. Assert:

```bash
test ! -e "$OUTPUT/js/mermaid/mermaid.esm.min.mjs"
test ! -d "$OUTPUT/js/mermaid/chunks/mermaid.esm.min"
! find "$OUTPUT/fonts" -name 'KaTeX_*' -print -quit | grep -q .
test ! -e "$OUTPUT/css/images/marker-icon.png"
```

Expected: all assertions succeed; record the minimal output size for comparison with the issue.

- [ ] **Step 3: Verify the example build retains used assets**

Run Hugo directly against `hinode/exampleSite` with the same workspace and temporary output. Compare the Mermaid main file, KaTeX font, and Leaflet marker against their distribution sources, and confirm the example HTML still references the module bundles.
Expected: all comparisons pass and no duplicate-target publication warnings occur.

- [ ] **Step 4: Run the complete Hinode suite**

Run: `pnpm test`
Expected: PASS, including `test:module-publication` and all pre-existing checks.

- [ ] **Step 5: Update Hinode to released module versions when available**

After `mod-utils` and the three modules have released versions containing these changes, run:

```bash
hugo mod get github.com/gethinode/mod-utils/v6@latest
hugo mod get github.com/gethinode/mod-mermaid/v5@latest
hugo mod get github.com/gethinode/mod-katex@latest
hugo mod get github.com/gethinode/mod-leaflet/v3@latest
pnpm mod:vendor:force
pnpm build && pnpm build:example
```

Expected: builds PASS and the same absent/present asset assertions hold without the temporary workspace. `_vendor` is regenerated locally for these checks and remains intentionally untracked under `.gitignore`.

- [ ] **Step 6: Commit the released dependency update**

```bash
git add go.mod go.sum exampleSite/go.mod exampleSite/go.sum
git commit -m "fix: update optional module asset publication"
```

- [ ] **Step 7: Remove verification artifacts and review repository state**

Delete temporary workspaces, destinations, resource directories, and build products created by these tasks. Run `git status --short` in every repository.
Expected: only intentional source, test, spec, plan, and dependency changes remain; unrelated pre-existing changes are untouched.
