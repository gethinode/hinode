# Hugo Theme Hinode

<!-- markdownlint-disable MD033 -->
<!-- Tagline -->
<p align="center">
    <b>A clean documentation and blog theme for your Hugo site based on Bootstrap 5</b>
    <br />
</p>

<!-- Badges -->
<p align="center">
    <a href="https://gohugo.io">
        <img src="https://img.shields.io/badge/generator-hugo-brightgreen" alt="Hugo website">
    </a>
    <a href="https://gethinode.com">
        <img src="https://img.shields.io/badge/theme-hinode-blue" alt="Hinode theme">
    </a>
    <a href="https://app.netlify.com/sites/gethinode-demo/deploys">
        <img src="https://img.shields.io/netlify/0ad42e3e-fdfa-4d37-8e26-58badd429a67"  alt="Netlify Status">
    </a>
    <a href="https://stats.uptimerobot.com/xyGVYhLJmV">
        <img src="https://img.shields.io/uptimerobot/status/m791334689-73d9dfc82030f4f955b2d6bb" alt="UptimeRobot Status">
    </a>
    <a href="https://github.com/gethinode/hinode/commits/main">
        <img src="https://img.shields.io/github/last-commit/gethinode/hinode.svg" alt="Last commit">
    </a>
    <a href="https://github.com/gethinode/hinode/issues">
        <img src="https://img.shields.io/github/issues/gethinode/hinode.svg" alt="Issues">
    </a>
    <a href="https://github.com/gethinode/hinode/pulls">
        <img src="https://img.shields.io/github/issues-pr-raw/gethinode/hinode.svg" alt="Pulls">
    </a>
    <a href="https://github.com/gethinode/hinode/blob/main/LICENSE">
        <img src="https://img.shields.io/github/license/gethinode/hinode" alt="License">
    </a>
</p>

<!-- Table of Contents -->
<p align="center">
  <a href="#about">About</a> •
  <a href="#prerequisites">Prerequisites</a> •
  <a href="#installation">Installation</a> •
  <a href="#configuration">Configuration</a> •
  <a href="#contributing">Contributing</a> •
  <a href="#donate">Donate</a> •
  <a href="#license">License</a>
</p>
<!-- markdownlint-enable MD033 -->

## About

![Logo](https://raw.githubusercontent.com/gethinode/hinode/main/static/img/logo.png)

- [Online Demo][demo]
- [PageSpeed Insights][pagespeed]
- [Mozilla Observatory][observatory]

Hinode is a clean documentation and blog theme for [Hugo][hugo], an open-source static site generator. Based on the [Bootstrap 5][bootstrap] framework, the rendered site is fast, secure, and responsive. Hinode uses [FlexSearch][flexsearch] to enable full text search across your site. Finally, the theme supports [Node Package Manager][npm] (npm) to automate the build process and to keep track of dependencies.

Detailed information about Hinode is available on the [official website][website].

## Prerequisites

Hinode is a [Hugo theme that uses modules][hugo_modules] to install and maintain various components. It can be installed using either Hugo or npm. If you would like to take advantage of automation, the npm approach is recommended. Refer to the [Hinode template][repository_template] for installation instructions with npm.

The installation instructions in this readme install Hinode as a regular Hugo theme. Hinode requires the following software to be installed on your local machine.

- [Go binary][golang_download]
- [Hugo][hugo_download] 0.158.0 or later. Use the standard edition from 0.170.0 onward and the Extended edition for earlier versions.
- [Dart Sass CLI][dartsass_download] for Hinode's default Sass compiler. If your site sets `params.main.build.transpiler` to `libsass`, switch it to `dartsass` before upgrading to Hugo 0.170.0 or later.

[Git][git_download] is recommended, but is not a strict requirement.

## Installation

<!-- markdownlint-disable MD033 -->
<details>
<summary>Installation notes for Windows</summary>

The installation for Windows requires PowerShell v7. Download it from the Microsoft Store as needed. Check your current version with the command `$PSVersionTable`.
</details>
<!-- markdownlint-enable MD033 -->

Start a new Hinode project in three steps:

1. **Create a new site**

    ```bash
    hugo new site my-hinode-site && cd my-hinode-site
    ```

2. **Initialize the module system**

    ```bash
    hugo mod init example.com/my-hinode-site
    ```

    Add the Hinode module import at the end of `hugo.toml` and save the file as UTF-8.

    ```toml
    [[module.imports]]
      path = "github.com/gethinode/hinode/v3"
    ```

3. **Start a development server**

    ```bash
    hugo server
    ```

## Optional Extensions

Hinode v2 is a minimal core theme. Optional extensions are available to add features:

- **[mod-blocks][mod-blocks]** - Pre-built Bookshop blocks for quickly building page layouts (hero, cards, FAQ, testimonials, etc.)
- Other modules - See the [official modules list][modules]

To add mod-blocks to your site:

```toml
[[module.imports]]
  path = "github.com/gethinode/mod-blocks"
```

## Configuration

See the [official documentation][getstarted] on how to configure your site.

### Development critical scripts

Multilingual development builds add the language code to critical script filenames and
their linked source maps. For example, a French page loads `/js/critical.bundle.fr.js`,
which links to `critical.bundle.fr.js.map`. Use the language-specific URL if a custom
development template or tool references a critical script directly.

### Application version meta tag

Set `[params.application]` to advertise your site's own release version in the document head, alongside the `generator` and `theme` tags:

```toml
[params.application]
  name = "My App"
```

This renders `<meta name="application" content="My App <version>">`. The version resolves from `params.application.version`, else the `HUGO_APPLICATION_VERSION` environment variable (set this in your build / CI pipeline). Sites that omit `[params.application]`, or that set neither a config value nor the environment variable, render no such tag.

### Color mode change hook

When color mode is enabled, the shared color setter dispatches
`hinode:color-mode:before-change` on `document` synchronously. Its `detail.theme`
is the requested preference (`auto`, `light`, or `dark`); unsupported values
normalize to `auto` before dispatch, and `auto` resolves to the system appearance
after dispatch.

Call `event.preventDefault()` to skip that setter's preference storage, root
`data-bs-theme` / `data-bs-main-theme` attributes, and selector updates. Without
cancellation, the existing behavior continues. Register before the critical
bundle to intercept initialization, or later to intercept subsequent control,
system appearance, and persisted `pageshow` setter calls. Cancellation does not
undo native control changes or earlier preference fallback reads and writes.

```js
document.addEventListener('hinode:color-mode:before-change', event => {
  if (document.documentElement.hasAttribute('data-external-color-mode')) {
    event.preventDefault()
  }
})
```

### Feed and sitemap term dates

RSS and sitemap metadata derive taxonomy term dates from indexable member pages.
Members marked `noindex` or `none` do not contribute dates. This does not change
term visibility, member ordering, RSS limits, or ordinary page dates.

Custom templates can use the same utility:

```go-html-template
{{ $dates := partialCached "utilities/GetIndexableDates.html" . . }}
```

The result contains `date`, `publishDate`, and `lastmod` as `time.Time` values.
For terms, each field uses the newest corresponding member date unless the
term's resolved Params contains a typed `time.Time` override for that field.
This preserves Hugo's standard date fallbacks and configured aliases. Zero means
absence; RSS term pubDate and sitemap lastmod are omitted when zero. Other page
kinds return their native dates unchanged.

Typed custom Params keys `date`, `publishDate`, and `lastmod` are also reserved
for these overrides. For example, a TOML `[params]` datetime overrides that field,
and a typed zero explicitly suppresses it. Use other custom names for unrelated
timestamps. Non-time values, including date-like strings, are ignored by the
utility rather than converted. Keep the Page itself as the cache variant, as
shown above, to isolate different pages and site languages.

## Contributing

See the [official documentation][contribute] on how to contribute to the open-source development of Hinode.

## Credits

Hinode is inspired by the following themes:

- [Blist][blist] - a clean and fast blog theme for your Hugo site using Tailwind CSS.
- [Doks][doks] - a Hugo theme for building secure, fast, and SEO-ready documentation websites, which you can easily update and customize.

Hinode's SEO, Open Graph, Twitter card, and structured-data head partials are adapted from Doks. See [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) for the Doks copyright and license notice.

## Donate

<!-- markdownlint-disable MD033 -->
<a href="https://www.buymeacoffee.com/markdumay" target="_blank" rel="noopener noreferrer nofollow"><img src="https://cdn.buymeacoffee.com/buttons/lato-orange.png" alt="Buy Me A Coffee" style="height: 51px !important;width: 217px !important;"></a>
<!-- markdownlint-enable MD033 -->

## License

The `hinode`, `docs`, and `template` codebase is released under the [MIT license][license]. The documentation of Hinode is licensed under the Creative Commons [(CC BY-NC 4.0)][cc-by-nc-4.0] license. This includes all files within the repository's `/content` and `/exampleSite/content` folders and their children, as well as the "README" in the repository root. This applies to all public repositories maintained by `gethinode` on GitHub, including the `gethinode/hinode`, `gethinode/template`, and `gethinode/docs` repositories, unless specified otherwise.

<!-- MARKDOWN PUBLIC LINKS -->
[blist]: https://github.com/apvarun/blist-hugo-theme
[bootstrap]: https://getbootstrap.com
[cc-by-nc-4.0]: https://creativecommons.org/licenses/by-nc/4.0/
[dartsass_download]: https://gohugo.io/functions/css/sass/#dart-sass
[doks]: https://github.com/h-enk/doks
[flexsearch]: https://github.com/nextapps-de/flexsearch
[git_download]: https://git-scm.com
[hugo]: https://gohugo.io
[hugo_download]: https://gohugo.io/installation
[hugo_modules]: https://gohugo.io/hugo-modules/
[netlify]: https://www.netlify.com
[nodejs]: https://nodejs.org
[npm]: https://www.npmjs.com
[observatory]: https://observatory.mozilla.org/analyze/demo.gethinode.com
[pagespeed]: https://pagespeed.web.dev/report?url=https%3A%2F%2Fdemo.gethinode.com%2F

<!-- MARKDOWN MAINTAINED LINKS -->
[contribute]: https://gethinode.com/contribute
[getstarted]: https://gethinode.com/docs
[golang_download]: https://go.dev/dl/
[mod-blocks]: https://github.com/gethinode/mod-blocks
[modules]: https://gethinode.com/docs/getting-started/modules/
[demo]: https://demo.gethinode.com/
[license]: https://github.com/gethinode/hinode/blob/main/LICENSE
[repository]: https://github.com/gethinode/hinode.git
[repository_template]: https://github.com/gethinode/template.git
[website]: https://gethinode.com/
