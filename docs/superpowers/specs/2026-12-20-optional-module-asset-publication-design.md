# On-demand optional-module asset publication

## Context

GitHub issue gethinode/hinode#2189 reports that optional modules publish their static files even when no page uses them. Mermaid contributes most of the output on a minimal site; KaTeX fonts and Leaflet images follow the same pattern. Hugo copies `static/` mounts unconditionally, while Hinode's `integration` setting controls only script and stylesheet bundles.

The intended outcome is that unused optional modules add no files to `public/`. Pages that use an optional module keep their current asset URLs and behavior. The documentation must also explain how to exclude a module imported transitively by Hinode.

The approved scope covers six repositories: `hinode`, `mod-utils`, `mod-mermaid`, `mod-katex`, `mod-leaflet`, and `gethinode.com`. The later breaking proposal to remove optional imports from Hinode is out of scope.

## Approach

Use module-owned publish hooks dispatched by Hinode. This keeps module-specific paths and conditions out of Hinode and gives future modules a reusable contract.

A shared `mod-utils` helper will implement glob matching, required-asset validation, and publication. Each migrated module will have a small hook containing only its asset patterns. Configuration-driven asset conditions and Hinode-owned per-module rules were considered and rejected in favor of this simpler ownership boundary.

## Hinode dispatch contract

`layouts/_partials/footer/scripts.html` already resolves the active optional modules by intersecting configured optional modules with page front matter and dependencies registered during content rendering. It explicitly materializes `.Content` before reading those dependencies.

After resolving that set and before bundling optional scripts, Hinode will process each active optional module once for the page:

1. Construct the partial path `_partials/footer/publish/<module>.html`.
2. If `templates.Exists` finds the partial, invoke it with a dictionary containing the current `page`.
3. If no partial exists, continue without error. Modules without heavy assets need no hook.

Core modules retain their existing mounts and publication behavior. Repeated publication calls from multiple pages must be safe and produce one output file per public path.

## Shared publication helper

`mod-utils` will add `layouts/_partials/utilities/PublishAssets.html`.

The helper accepts:

- `module`: the module name used in diagnostics.
- `patterns`: a list of glob patterns resolved with `resources.Match`.
- `page`: the current page, whose relative permalink is included in unmatched-asset diagnostics.

For each pattern, the helper publishes every matched resource with `.Publish`, preserving its mount path as its public path. An empty match is an error identifying the module and pattern, because every declared pattern represents a required asset. The helper emits no HTML.

## Module migrations

### Mermaid

Change the mounts in `config.toml`:

- `dist/mermaid.esm.min.mjs` moves from `static/js/mermaid/mermaid.esm.min.mjs` to `assets/js/mermaid/mermaid.esm.min.mjs`.
- `dist/chunks/mermaid.esm.min` moves from `static/js/mermaid/chunks/mermaid.esm.min` to `assets/js/mermaid/chunks/mermaid.esm.min`.

Add `_partials/footer/publish/mermaid.html`, which calls `PublishAssets` with patterns for the main file and the complete chunk tree. The resulting URLs remain `/js/mermaid/mermaid.esm.min.mjs` and `/js/mermaid/chunks/mermaid.esm.min/…`, matching the absolute import and runtime chunk loading in `mermaid-init.mjs`.

The current Mermaid 12.4 bundle includes the ELK layout engine. There is no separate `layout-elk` mount in the current module, and `mermaid.elk` is retained for compatibility. Therefore no separate ELK publication condition is needed. The entire combined bundle and its chunks are published only when Mermaid is active.

### KaTeX

Move the `dist/fonts` mount from `static/fonts` to `assets/fonts`. Add `_partials/footer/publish/katex.html`, which publishes the KaTeX font files through `PublishAssets` at `/fonts/…`.

### Leaflet

Move the `dist/images` mount from `static/css/images` to `assets/css/images`. Add `_partials/footer/publish/leaflet.html`, which publishes Leaflet's image files through `PublishAssets` at `/css/images/…`.

### Standalone examples

Each module's standalone example must invoke its publish hook through the same footer path used by Hinode. Existing example overrides will be updated where necessary so the example build exercises publication instead of bypassing it.

The migrated modules require a Hinode version containing the dispatch contract when used with Hinode. Release coordination starts with the backward-compatible Hinode dispatcher and `mod-utils` helper, followed by the three modules. Hinode then updates its module versions and verifies the integrated output.

## Documentation

Update `gethinode.com/content/docs/configuration/modules.md` to:

- Explain that `disable = true` applies to an import declared in the site's own configuration.
- Show `ignoreImports = true` on the Hinode import followed by explicit imports for the required transitive modules, omitting the unwanted module.
- Warn that the explicit import list must be kept in step with Hinode during upgrades.
- Explain that optional-module distributable assets are published only on pages that activate the module.
- Align the Mermaid ELK description with the current bundled-engine behavior.

## Error handling

A missing publish hook is valid and has no output. A migrated module's missing required asset fails the build with the module and pattern in the diagnostic. Existing argument validation and module dependency resolution remain unchanged.

## Verification

### Hinode

Add a Hugo build fixture and Node test using a synthetic optional module and publish hook. Cover:

- No publication when the module is unused.
- Publication through front-matter activation.
- Publication through a shortcode-registered dependency.
- Stable public paths and byte-identical contents.
- Repeated publication across multiple pages.
- Optional modules without hooks.

Run the complete Hinode test suite.

### mod-utils

Extend the existing golden-test setup to cover successful asset publication and the unmatched-pattern error. Run its standard test command.

### Modules

Run Mermaid's existing bundle tests and standard build, then verify the main bundle and chunks exist at their current paths. Run KaTeX and Leaflet's standard builds and verify their fonts and images at their current paths.

### Integrated output

Use a temporary local Hugo workspace to combine the coordinated working trees. Build a minimal Hinode site and assert that no Mermaid, KaTeX, or Leaflet distributable assets are emitted. Build the example site and assert that activated modules retain their assets and URLs.

### Documentation

Run the documentation repository's Markdown lint and build checks. Remove temporary build products created by verification.

## Assumptions

- Existing public asset URLs are compatibility requirements.
- Optional-module activation through either front matter or rendering dependencies is sufficient to trigger publication.
- Custom templates that reference a module's public files without activating the module must opt into the module after this change, as acknowledged in the issue.
- Core modules do not need migration in this issue.
- Local uncommitted changes in the documentation and `mod-utils` working trees are unrelated and will be left untouched.
