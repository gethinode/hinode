{{- $lazy := site.Params.modules.flexsearch.lazyLoad | default false -}}
{{- $engine := partialCached "utilities/GetSearchEngine.html" . site.Language.Lang -}}
const search = document.querySelector('.search-input')
const suggestions = document.querySelector('.search-suggestions')
const background = document.querySelector('.search-background')
const form = search !== null ? search.closest('.search') : null
const spinner = form !== null ? form.querySelector('.search-spinner') : null
const status = form !== null ? form.querySelector('.search-status') : null
const placeholder = search !== null ? search.placeholder : ''
const maxResult = 5;

/*
  The search backend. Both engines expose the same two functions, so the input
  handling, the loading state and the suggestion list below are shared:

  - load() prepares the engine and resolves once it can answer queries. A
    rejected load is retried on the next search interaction.
  - query(text) resolves to at most maxResult suggestions, each a
    { href, title, description } object, in ranking order.

  Only the selected engine is emitted (see utilities/GetSearchEngine.html).
*/
{{- if eq $engine "hugo" }}
{{- /*
  Hugo's native search client is published per language by Site.SearchClient.
  In production it is minified and fingerprinted, so a new index format never
  meets a cached client of an older build.
*/}}
{{- $client := site.SearchClient -}}
{{- if hugo.IsProduction }}{{ $client = $client | minify | fingerprint }}{{ end }}
{{- /* exactFacet takes one facet name or a list of them; blank names are dropped. */}}
{{- $exactFacets := slice -}}
{{- with site.Params.modules.flexsearch.exactFacet -}}
  {{- range cond (reflect.IsSlice .) . (slice .) -}}
    {{- with trim (string .) " " }}{{ $exactFacets = $exactFacets | append (lower .) }}{{ end -}}
  {{- end -}}
{{- end -}}
/*
  Hugo's native search (experimental, Hugo v0.172.0 and later). The client is an
  ES module that Hugo generates next to its chunked index; it fetches only the
  index chunks a query needs. It is imported on demand, which classic scripts
  support too. createSearch() caches a failed initialization, so every load
  attempt starts from a fresh instance.

  import() resolves a relative specifier against the URL of the calling script,
  not the page: when the bundle is served from another origin (a CDN), a
  root-relative path would not resolve. Resolve it against the page instead.
*/
const backend = (() => {
  const clientUrl = new URL({{ $client.RelPermalink | jsonify }}, document.baseURI).href;
  /*
    exactFacets lists facets of the site's [search] configuration, such as a
    page identifier or a list of keywords a page is pinned to. A query equal to
    one of a facet's values, ignoring case and extra space, lists the pages
    carrying that value first, in the order the facets are listed. Ranking
    alone cannot do this: the client splits "CAP-03" into "cap" and "03", so a
    page carrying "CAP-02-03" can outrank the page whose value is "CAP-03".
  */
  const exactFacets = {{ $exactFacets | jsonify }};
  const normalize = (text) => text.trim().replace(/\s+/g, ' ').toLowerCase();
  let searcher = null;
  let facetValues = null;

  // Resolves to the result pages whose value in one of exactFacets equals the
  // query, those of the first facet first, each page once.
  async function exactPages(text) {
    const term = normalize(text);
    if (!exactFacets.length || !term) return [];
    if (facetValues === null) {
      const facets = await searcher.filters();
      facetValues = exactFacets.map((facet) => [facet, new Map(Object.keys(facets[facet] ?? {}).map((value) => [normalize(value), value]))]);
    }
    const pages = [];
    const seen = new Set();
    for (const [facet, values] of facetValues) {
      const value = values.get(term);
      if (value === undefined) continue;
      const { results } = await searcher.search('', { limit: maxResult, groupByPage: true, filters: { [facet]: value } });
      for (const page of results) {
        if (!seen.has(page.pageId)) {
          seen.add(page.pageId);
          pages.push(page);
        }
      }
    }
    return pages;
  }

  return {
    async load() {
      const { createSearch } = await import(clientUrl);
      const instance = createSearch();
      await instance.init();
      searcher = instance;
      facetValues = null;
    },
    async query(text) {
      // Group the hits per page so a page appears once, linked to its best hit:
      // a heading anchor when the site indexes fragments, otherwise the page.
      // An exact facet match lists its page first, linked to the page itself.
      const [exact, { results }] = await Promise.all([
        exactPages(text),
        searcher.search(text, { limit: maxResult, groupByPage: true })
      ]);
      const pinned = new Set(exact.map((page) => page.pageId));
      return [...exact, ...results.filter((page) => !pinned.has(page.pageId))].slice(0, maxResult).map((page) => {
        const hit = page.hits[0];
        const pageTitle = page.hierarchy[page.hierarchy.length - 1] || hit.title;
        const title = hit.anchor && hit.title && hit.title !== pageTitle ? `${pageTitle} › ${hit.title}` : pageTitle;
        return { href: hit.url, title: title, description: hit.snippet || '' };
      });
    }
  };
})();
{{- else }}
import FlexSearch from './flexsearch/flexsearch.bundle.module.min.mjs';
const encoder = new FlexSearch.Encoder(FlexSearch.Charset.LatinSimple);
encoder.assign({ minlength: 3 });

var index = new FlexSearch.Document({
  tokenize: "forward",
  cache: 100,
  document: {
    id: "id",
    store: ["href", "title", "description"],
    index: [
      {
        field: "title",
        tokenize: "forward",
        resolution: 3
      },
      {
        field: "description",
        encoder: encoder,
        resolution: 20,
        tokenize: "full"
      },
      {
        field: "content",
        encoder: encoder,
        resolution: 20,
        tokenize: "full"
      }
    ]
  }
});

/*
  Adding documents is synchronous and CPU-bound: a multi-megabyte index takes
  seconds to build, which would block the main thread for the whole build and
  freeze the spinner and any typing along with it. Instead, add the documents in
  time-boxed slices and yield to the browser between slices, so it can paint and
  handle input. A slice overruns its budget by at most the time one document
  takes to add.
*/
const sliceBudget = 20; // milliseconds

function yieldToMain() {
  if (globalThis.scheduler && typeof globalThis.scheduler.yield === 'function') {
    return globalThis.scheduler.yield();
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function addDocs(docs) {
  let i = 0;
  while (i < docs.length) {
    const deadline = performance.now() + sliceBudget;
    do {
      index.add(docs[i++]);
    } while (i < docs.length && performance.now() < deadline);
    if (i < docs.length) await yieldToMain();
  }
}

/*
  The index data is fetched from a standalone per-language JSON asset that is
  published by the assets/search-index.html partial via templates.Defer, i.e.
  after all pages have rendered. Keeping the payload out of the script bundle
  keeps the expensive index build off the render critical path. A
  data-search-index attribute on the search input (legacy lazy-mode layouts)
  overrides the built-in URL.
*/
const backend = {
  load() {
    const url = search.dataset.searchIndex || {{ partial "utilities/GetSearchIndex.html" . | jsonify }};
    return fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      // Retrying is safe after a partial build: FlexSearch updates a document
      // whose id is already indexed instead of adding it twice.
      .then(addDocs);
  },
  query(text) {
    // index.search() returns results per indexed field; flatten and dedupe them by href
    const results = index.search(text, { index: ['title', 'description', 'content'], limit: maxResult, enrich: true });
    const docs = new Map();
    for (const result of results.flatMap(r => r.result)) {
      if (docs.has(result.doc.href)) continue;
      docs.set(result.doc.href, result.doc);
    }
    return Promise.resolve([...docs.values()].slice(0, maxResult));
  }
};
{{- end }}

/*
  By default the index starts loading as soon as this script executes; with
  lazyLoad enabled it is postponed until the first search interaction.

  Once the visitor interacts with the search input, the input reports the
  state of the index until it is ready: a spinner and a loading placeholder
  while it loads, or an unavailable placeholder when loading failed. A failed
  load is retried on the next interaction.
*/
let indexStatus = 'idle'; // idle | loading | ready | error
let engaged = false; // whether the visitor has interacted with the search input

function loadIndex() {
  if (indexStatus === 'loading' || indexStatus === 'ready') return;
  indexStatus = 'loading';
  search.setAttribute('aria-busy', 'true');
  renderStatus();

  backend.load()
    .then(() => {
      indexStatus = 'ready';
      search.removeAttribute('aria-busy');
      search.addEventListener('input', showResults, true);
      renderStatus();
      // Honor a query typed while the index was still loading.
      if (search.value) showResults.call(search);
    })
    .catch((err) => {
      indexStatus = 'error';
      search.removeAttribute('aria-busy');
      renderStatus();
      console.error('flexsearch: failed to load search index', err);
    });
}

/*
  Reflects the state of the index in the search input. The spinner takes the
  place of the keyboard hint, which the stylesheet hides through the
  --search-hint-display property: an inline custom property cannot be purged
  from a production stylesheet, unlike a state class that only the runtime
  sets. Layouts that predate the indicator render no .search-spinner and skip
  this.
*/
function renderStatus() {
  if (spinner === null || status === null) return;

  const loading = engaged && indexStatus === 'loading';
  const failed = engaged && indexStatus === 'error';

  spinner.classList.toggle('d-none', !loading);
  if (loading) {
    form.style.setProperty('--search-hint-display', 'none');
  } else {
    form.style.removeProperty('--search-hint-display');
  }
  search.placeholder = loading ? status.dataset.loading : failed ? status.dataset.unavailable : placeholder;
  status.textContent = loading ? status.dataset.loading : failed ? status.dataset.unavailable : '';
}

// Handles a search interaction: loads the index when needed and reports its state.
function searchIntent() {
  engaged = true;
  loadIndex();
  renderStatus();
}

function hideSuggestions(e) {
  var isClickInsideElement = suggestions.contains(e.target);

  if (!isClickInsideElement) {
    suggestions.classList.add('d-none')
    if (background !== null ) {
      background.style.setProperty('--image-opacity', '0.1')
    }
  }
}

/*
Source:
  - https://raw.githubusercontent.com/h-enk/doks/master/assets/js/index.js
*/
function inputFocus(e) {
  if (e.ctrlKey && e.key === '/' ) {
    e.preventDefault();
    search.focus();
  }
  if (e.key === 'Escape' ) {
    search.blur();
    suggestions.classList.add('d-none');
  }
}

/*
Source:
  - https://dev.to/shubhamprakash/trap-focus-using-javascript-6a3
*/
function suggestionFocus(e) {
  const suggestionsHidden = suggestions.classList.contains('d-none');
  if (suggestionsHidden) return;

  const focusableSuggestions= [...suggestions.querySelectorAll('a')];
  if (focusableSuggestions.length === 0) return;

  const index = focusableSuggestions.indexOf(document.activeElement);

  if (e.key === "ArrowUp") {
    e.preventDefault();
    const nextIndex = index > 0 ? index - 1 : 0;
    focusableSuggestions[nextIndex].focus();
  }
  else if (e.key === "ArrowDown") {
    e.preventDefault();
    const nextIndex= index + 1 < focusableSuggestions.length ? index + 1 : index;
    focusableSuggestions[nextIndex].focus();
  }
}

/*
  Queries resolve asynchronously with the native engine, which fetches index
  chunks on demand, so a slow answer may arrive after the visitor typed on.
  Every query takes a sequence number and only the latest one renders.
*/
let querySeq = 0;

async function showResults() {
  const searchQuery = this.value;
  const seq = ++querySeq;
  let docs = [];
  if (searchQuery) {
    try {
      docs = await backend.query(searchQuery);
    } catch (err) {
      console.error('flexsearch: search failed', err);
    }
    if (seq !== querySeq) return;
    if (background !== null) {
      background.style.setProperty('--image-opacity', '0')
    }
  } else {
    if (background !== null) {
      background.style.setProperty('--image-opacity', '0.1')
    }
  }

  suggestions.innerHTML = "";
  suggestions.classList.remove('d-none');

  // inform user that no results were found
  if (docs.length === 0 && searchQuery) {
    const msg = suggestions.dataset.noResults;
    const noResultsMessage = document.createElement('div')
    noResultsMessage.append(`${msg} "`);
    const term = document.createElement('strong');
    term.textContent = searchQuery;
    noResultsMessage.append(term, '"');
    noResultsMessage.classList.add("suggestion__no-results");
    suggestions.appendChild(noResultsMessage);
    return;
  }

  // construct a list of suggestions
  for (const doc of docs) {
    const entry = document.createElement('div');
    suggestions.appendChild(entry);

    const a = document.createElement('a');
    a.href = doc.href;
    entry.appendChild(a);

    const title = document.createElement('span');
    title.classList.add('text-start');
    title.textContent = doc.title;
    title.classList.add("suggestion__title");
    a.appendChild(title);

    const description = document.createElement('span');
    description.textContent = doc.description;
    description.classList.add("suggestion__description");
    a.appendChild(description);

    if (suggestions.childElementCount == maxResult) break;
  }
}

if (search !== null && suggestions !== null) {
  document.addEventListener('keydown', inputFocus);
  document.addEventListener('keydown', suggestionFocus);
  document.addEventListener('click', hideSuggestions);
  search.addEventListener('focus', searchIntent);
  search.addEventListener('click', searchIntent);
  search.addEventListener('input', searchIntent);
  {{- if not $lazy }}
  loadIndex();
  {{- end }}
}

const searchModal = document.getElementById('search-modal')
if (searchModal !== null) {
  searchModal.addEventListener('shown.bs.modal', function () {
    {{ if $lazy }}loadIndex();
    {{ end -}}
    const searchInput = document.getElementById('search-input-modal')
    if (searchInput !== null) {
      searchInput.focus({ focusVisible: true })
    }
  })
}
