// Adapted from https://github.com/fiduswriter/simple-datatables/blob/main/docs/demos/19-bootstrap-table/index.html


// Applies Bootstrap's header markup to simple-datatables' virtual DOM.
const styleHeader = (table) => {
    const thead = table.childNodes[0]
    thead.childNodes[0].childNodes.forEach(th => {
        if (!th.attributes) {
            th.attributes = {}
        }
        th.attributes.scope = "col"
        if (!th.childNodes?.length) {
            return
        }
        // A header that is not sortable (`data-sort="false"`, or a table without sorting) holds its
        // heading directly, so its first child can be a text (or comment) node rather than the
        // library's sorter button - a plain-text heading always starts with one, while a heading
        // that starts with an element keeps the class on that element. Any other heading moves into a `span` that carries the `th-inner` class instead, just as the
        // sorter button holds a sortable one: only an element can carry a class.
        // Setting it on the text node itself does not merely go unrendered -
        // diffDOM cannot apply an attribute to a text node, stops patching the live table at that
        // diff and drops every later one, while the library records the render as applied. The body
        // is then left half-patched, and every later render (a sort, say) diffs against rows the page
        // does not show, so rows come out scrambled, duplicated or missing.
        if (th.childNodes[0].nodeName.startsWith("#")) {
            th.childNodes = [{ nodeName: "SPAN", attributes: {}, childNodes: th.childNodes }]
        }
        const innerHeader = th.childNodes[0]
        if (!innerHeader.attributes) {
            innerHeader.attributes = {}
        }
        let innerHeaderClass = innerHeader.attributes.class ? `${innerHeader.attributes.class} th-inner` : "th-inner"

        if (innerHeader.nodeName === "a") {
            innerHeaderClass += " sortable sortable-center both"
            if (th.attributes.class?.includes("desc")) {
                innerHeaderClass += " desc"
            } else if (th.attributes.class?.includes("asc")) {
                innerHeaderClass += " asc"
            }
        }
        innerHeader.attributes.class = innerHeaderClass
    })
    return table
}

// Mirrors Bootstrap's $grid-breakpoints. A wrapped table switches layout below the site's main
// breakpoint, following Bootstrap's `media-breakpoint-down` convention.
//
// Hinode concatenates every module's `.load.js` into one classic script, so all of them share a
// single top-level scope and a duplicate `const` would be a parse-time SyntaxError that takes down
// the whole bundle. Hence the module-specific name.
const dataTableBreakpoints = { xs: 0, sm: 576, md: 768, lg: 992, xl: 1200, xxl: 1400 }

// Moves the last column of every record onto a row of its own, so wide tables stay readable on
// small devices. This rewrites the virtual DOM only - never the row model - so sorting, searching
// and paging keep operating on the unmodified data, and the pager keeps counting records rather
// than rendered rows.
// Splits `total` columns into the group sizes the author asked for, or returns null when the
// request does not describe this table. A group list must be positive integers summing to the
// column count: anything else would silently drop or duplicate a column, so it is refused here
// and the caller falls back to the default split.
const parseColumnGroups = (spec, total) => {
    if (!spec) {
        return null
    }
    const groups = String(spec).split(",").map(part => Number.parseInt(part.trim(), 10))
    if (groups.some(n => !Number.isInteger(n) || n < 1)) {
        return null
    }
    if (groups.reduce((sum, n) => sum + n, 0) !== total) {
        return null
    }
    return groups
}

// Moves trailing columns of every record onto rows of their own, so wide tables stay readable on
// small devices. This rewrites the virtual DOM only - never the row model - so sorting, searching
// and paging keep operating on the unmodified data, and the pager keeps counting records rather
// than rendered rows.
//
// `groups` gives the column count per rendered row: [n-1, 1] is the original behaviour, where the
// last column drops to a row of its own. Only the first group keeps one cell per column, so it
// alone drives the column grid; every later group collapses into a single spanning cell. Letting a
// later group keep separate cells would make the browser reconcile several conflicting column
// counts within one table, and the widths stop meaning anything.
const wrapColumnGroups = (table, groups) => {
    const thead = table.childNodes[0]
    const tbody = table.childNodes[1]
    const headerRow = thead?.childNodes[0]
    if (!headerRow || headerRow.childNodes.length < 2 || !tbody) {
        return table
    }

    const total = headerRow.childNodes.length
    const split = groups ?? [total - 1, 1]
    const lead = split[0]

    // Hides the headings of every wrapped column, rather than removing them. The library measures
    // column widths by walking the rendered `<th>` list in lockstep with its row model, so the
    // header must keep all of its cells. This mirrors Hinode's plain-table wrap, which hides the
    // heading too.
    headerRow.childNodes = headerRow.childNodes.map((th, index) => index < lead
        ? th
        : {
            ...th,
            attributes: {
                ...th.attributes,
                class: `${th.attributes?.class ?? ""} d-none`.trim()
            }
        })

    // Marks the table for the wrap-specific striping rules in Hinode's SCSS. The row count per
    // record keys which rule applies, since the stripe repeats every two records. Only past the
    // default two, which the plain `table-wrap` selector already covers - matching what the
    // server-side wrap in render-table.html emits, so the two paths style identically.
    const countClass = split.length > 2 ? ` table-wrap-${split.length}` : ""
    table.attributes = {
        ...table.attributes,
        class: `${table.attributes?.class ?? ""} table-wrap${countClass}`.trim()
    }

    tbody.childNodes = tbody.childNodes.flatMap(row => {
        const cells = row.childNodes
        if (!cells || cells.length < 2) {
            return [row]
        }

        const rows = []
        let offset = 0
        split.forEach((size, groupIndex) => {
            const group = cells.slice(offset, offset + size)
            offset += size

            if (groupIndex === 0) {
                // The lead row keeps one cell per column and adds no colspan of its own. Its cell
                // count is what the table's column grid is built from - the folded headings are
                // display:none and contribute no column - so a folded row must span exactly this
                // many columns. Widening a lead cell here instead would declare more columns than
                // the grid holds, and the folded rows would stop short of the table's edge, leaving
                // their stripe and bottom border cut off part way across.
                rows.push({
                    ...row,
                    childNodes: group.map(cell => ({
                        ...cell,
                        attributes: {
                            ...cell.attributes,
                            class: `${cell.attributes?.class ?? ""} table-border-bottom-wrap`.trim()
                        }
                    }))
                })
                return
            }

            // A folded group becomes one spanning cell holding that group's values side by side.
            // The heading is hidden above, so the values carry no label - fine for self-describing
            // content such as badges, and the reason the group list is the author's to choose.
            const last = groupIndex === split.length - 1
            rows.push({
                nodeName: "TR",
                // Carries the source row's attributes, so `data-index` survives on the synthesized
                // row and the library's row-selection handler keeps reporting the right record.
                attributes: { ...row.attributes },
                childNodes: [{
                    nodeName: "TD",
                    attributes: {
                        colspan: String(lead),
                        class: `table-wrap-group-cell${last ? "" : " table-border-bottom-wrap"}`
                    },
                    // The layout goes on an inner element, never on the cell. A `display` of grid or
                    // flex takes a `td` out of the table formatting context, and `colspan` stops
                    // applying with it - the cell then covers one column instead of the row, so its
                    // stripe and border stop part way across the table.
                    childNodes: [{
                        nodeName: "DIV",
                        attributes: { class: "table-wrap-group" },
                        // Each source cell keeps its own wrapper rather than having its children
                        // merged into the group. Merging concatenates plain-text cells into one run
                        // ("DatabaselaunchShipped"), and no styling on the group separates them:
                        // adjacent text nodes collapse into a single anonymous box. A span per
                        // column gives one grid item per value whatever the cell holds.
                        // The source cell's own classes ride along: the markdown render hook puts
                        // the column's alignment there (`text-center`, `text-end`), and folding the
                        // column must not silently left-align a table the author aligned otherwise.
                        childNodes: group.map(cell => ({
                            nodeName: "SPAN",
                            attributes: {
                                class: `table-wrap-value ${cell.attributes?.class ?? ""}`.trim()
                            },
                            childNodes: cell.childNodes ?? []
                        }))
                    }]
                }]
            })
        })

        return rows
    })

    return table
}

let tableOptions = {
    // The library's fixed-column measurement writes inline width attributes. Let CSS
    // table layout size the columns so the defaults work under a strict style-src policy.
    fixedColumns: false,
    locale: "{{ site.Language.Lang | default "en" }}",
    labels: {
      placeholder: "{{ T "tablePlaceholder" }}",
      searchTitle: "{{ T "tablesSearchTitle" }}",
      // The search label sits inside the `<label>` that wraps the search input, so on screen it
      // just repeats the input's own placeholder. Hiding it through `classes.searchLabel` would
      // take the input down with it - the input is a child of that label - so the text carries the
      // utility class instead. The library assigns its template with `innerHTML`, which is why
      // markup in a label is honoured. This keeps the label bound to the input, and with it the
      // input's accessible name, while leaving only the placeholder visible.
      searchLabel: `<span class="visually-hidden">{{ T "tablesSearchLabel" }}</span>`,
      sortHint: "{{ T "tablesSortHint" }}",
      perPage: "{{ T "tablesPerPage" }}",
      noRows: "{{ T "tablesNoRows" }}",
      noResults: "{{ T "tablesNoResults" }}",
      info: "{{ T "tablesInfo" }}"
    },
    classes: {
        active: "active",
        disabled: "disabled",
        selector: "form-select",
        paginationList: "pagination",
        paginationListItem: "page-item",
        paginationListItemLink: "page-link",
        input: "form-control search-input",
        search: "float-right search-data-table btn-group"
    }
}


// Labels are inserted into the library's HTML template, including quoted attributes.
// Escape author-supplied text at that boundary for both compact and list controls.
const dataTableEscape = value => String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character])

// The list toolbar keeps discovery above the records and paging below them. The library still
// owns every control and its events; no generated nodes are moved after initialization.
const dataTableListTemplate = (options, dom) => `
    <div class="${options.classes.top}">${options.searchable ? `
        <div class="${options.classes.search}">
            <label class="${options.classes.searchLabel}">${options.labels.searchLabel}
                <input class="${options.classes.input}" type="search" name="search"
                    placeholder="${options.labels.placeholder}" title="${options.labels.searchTitle}"
                    ${dom.id ? `aria-controls="${dataTableEscape(dom.id)}"` : ""}>
            </label>
        </div>` : ""}</div>
    <div class="${options.classes.container}">
        ${options.sortable ? `<p hidden id="sort-hint">${options.labels.sortHint}</p>` : ""}
    </div>
    <div class="${options.classes.bottom}">${options.paging ? `
        ${options.perPageSelect ? `<div class="${options.classes.dropdown}"><label>
            <select class="${options.classes.selector}" name="per-page"></select>
            <span>${options.labels.perPage}</span>
        </label></div>` : ""}
        <div class="${options.classes.info}" role="status" aria-live="polite"></div>
        <nav class="${options.classes.pagination}"></nav>` : ""}</div>`

// Track DataTable instances keyed by filter container ID. An array is used per ID so several
// tables can share one filter button group.
const tableFilterInstances = {}

// Returns the media query under which a wrapped table renders its trailing columns on rows of their
// own, or null when the table does not wrap. At `xs` the max-width evaluates below zero, so the
// query never matches and wrapping is off - matching Hinode, which does not emit the attribute at
// `xs` either.
const dataTableWrapMedia = tbl => {
    if (tbl.getAttribute('data-table-wrap') !== 'true') {
        return null
    }
    const name = tbl.getAttribute('data-table-wrap-breakpoint') || 'md'
    const width = dataTableBreakpoints[name] ?? dataTableBreakpoints.md
    return window.matchMedia(`(max-width: ${width - 0.02}px)`)
}

// Builds the complete simple-datatables options for one table: the shared labels and classes, the
// table's own `data-table-*` settings and the `tableRender` hook. This is the single source for
// every initializer - the page-load pass below, and any script that constructs a table later on
// (e.g. one swapped in by htmx) through `window.hinodeDatatables.options(tbl)` - so the two paths
// cannot drift apart. Every call returns fresh objects, so a caller may extend the result freely.
const dataTableOptions = tbl => {
    let perPageSelectAttr = tbl.getAttribute('data-table-paging-option-perPageSelect');
    let perPageSelect;
    if (perPageSelectAttr) {
        try {
            perPageSelect = JSON.parse(perPageSelectAttr);
        } catch (e) {
            console.error('Error parsing perPageSelect, use default value:', e);
        }
        // Valid JSON is not necessarily a list: `"5"` parses to a number, and the normalization
        // below would then throw on it.
        if (perPageSelect !== undefined && !Array.isArray(perPageSelect)) {
            console.error('perPageSelect is not an array, use default value:', perPageSelectAttr);
            perPageSelect = undefined;
        }
    }
    if (perPageSelect === undefined) {
        perPageSelect = [5, 10, 20, 50, ["{{ T "tablePerPageSelectAll" }}", -1]];
    }

    const perPage = parseInt(tbl.getAttribute('data-table-paging-option-perPage')) || 10;

    // Keep the per-page control honest. When `perPage` is not one of the offered
    // options the select falls back to rendering its first entry while the table
    // pages at the requested size, so the control and the behaviour disagree with
    // nothing to signal it — the reader sees "5" above a page of 25 rows.
    // Inserting the value keeps the author's intent and makes the control show it.
    // Entries may be a bare number or a [label, value] pair (the "All" entry), so
    // compare against the value in either shape.
    const perPageValue = entry => (Array.isArray(entry) ? entry[1] : entry);
    if (!perPageSelect.some(entry => perPageValue(entry) === perPage)) {
        const numeric = perPageSelect.filter(entry => perPageValue(entry) > 0);
        const position = numeric.findIndex(entry => perPageValue(entry) > perPage);
        perPageSelect = perPageSelect.slice();
        perPageSelect.splice(position === -1 ? numeric.length : position, 0, perPage);
    }

    const options = {
        ...tableOptions,
        labels: { ...tableOptions.labels },
        classes: { ...tableOptions.classes },
        sortable: (tbl.getAttribute('data-table-sortable') === 'true'),
        paging: (tbl.getAttribute('data-table-paging') === 'true'),
        searchable: (tbl.getAttribute('data-table-searchable') === 'true'),
        perPage: perPage,
        perPageSelect: perPageSelect
    }

    const searchLabel = tbl.getAttribute('data-table-search-label')
    if (searchLabel) {
        options.labels.searchLabel = `<span class="visually-hidden">${dataTableEscape(searchLabel)}</span>`
        options.labels.searchTitle = dataTableEscape(searchLabel)
    }
    const searchPlaceholder = tbl.getAttribute('data-table-search-placeholder')
    if (searchPlaceholder) {
        options.labels.placeholder = dataTableEscape(searchPlaceholder)
    }
    if (tbl.getAttribute('data-table-controls-layout') === 'list') {
        options.template = dataTableListTemplate
        options.classes.wrapper = 'datatable-wrapper datatable-list'
        options.classes.search = 'datatable-search'
        options.labels.perPage = "{{ T "tablePerPageLabel" }}"
        options.labels.info = "{{ T "tableInfoCompact" }}"
        options.pagerDelta = 0
    }

    // A wrapped table renders its last column on a row of its own below the main breakpoint.
    const media = dataTableWrapMedia(tbl)
    const wrapCols = media ? tbl.getAttribute('data-table-wrap-cols') : null

    options.tableRender = (_data, table, type) => {
        const rendered = styleHeader(table)
        // 'header' is the sticky-header clone, 'message' the no-rows placeholder and 'print' the
        // print view - none of them wrap.
        if (type !== 'main' || !media?.matches) {
            return rendered
        }
        // Parsed per render rather than once: the column count comes from the rendered header, and
        // an invalid group list falls back to the default split rather than failing the table.
        const headerCells = rendered.childNodes[0]?.childNodes[0]?.childNodes?.length ?? 0
        return wrapColumnGroups(rendered, parseColumnGroups(wrapCols, headerCells))
    }

    return options
}

// Instances already wired by `dataTableAttach`, so that calling it again for the same instance does
// not register a second breakpoint listener or a second category filter entry.
const dataTableAttached = new WeakSet()
// Responsive wrappers belong to an initialization, since destroy()/init() can reuse an instance.
const dataTableResponsive = new WeakMap()

// Footer measurements belong to an initialization, since destroy()/init() creates new controls.
const dataTableFooters = new WeakMap()
const dataTableObserveFooter = dt => {
    const footer = dt.wrapperDOM.querySelector('.datatable-bottom')
    const previous = dataTableFooters.get(dt)
    if (previous?.footer === footer) return
    previous?.disconnect()
    dataTableFooters.delete(dt)
    if (!footer) return

    const dropdown = footer.querySelector('.datatable-dropdown')
    const info = footer.querySelector('.datatable-info')
    const pager = footer.querySelector('.datatable-pagination')
    if (!info || !pager) return

    const update = () => {
        if (!footer.isConnected || !footer.clientWidth) return
        const style = getComputedStyle(footer)
        const gap = parseFloat(style.columnGap) || 0
        const available = footer.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0)
        const text = document.createRange()
        text.selectNodeContents(info)
        const side = Math.max(dropdown?.getBoundingClientRect().width || 0, pager.getBoundingClientRect().width)
        // Equal side columns keep the count centered in the entire footer. Measure
        // intrinsic controls in both layouts, so switching cannot change the threshold.
        footer.classList.toggle('datatable-footer-stacked', 2 * side + text.getBoundingClientRect().width + 2 * gap > available + 0.5)
    }
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    for (const element of [footer, dropdown, info, pager]) {
        if (element) observer?.observe(element)
    }
    window.addEventListener('resize', update)
    dataTableFooters.set(dt, {
        footer,
        update,
        disconnect: () => {
            observer?.disconnect()
            window.removeEventListener('resize', update)
        }
    })
    update()
}

const dataTableCanStickToPage = container => {
    if (container.scrollHeight > container.clientHeight) return false
    for (let ancestor = container.parentElement; ancestor && ancestor !== document.body; ancestor = ancestor.parentElement) {
        const { overflowY } = getComputedStyle(ancestor)
        if (overflowY !== 'visible' && overflowY !== 'clip') return false
    }
    return true
}

const dataTableHeaderControls = 'a, button, input, select, textarea, [tabindex], [contenteditable]'

const dataTableKeepFocus = (container, move) => {
    const focused = document.activeElement
    move()
    if (focused && focused !== document.activeElement && container.contains(focused)) {
        focused.focus({ preventScroll: true })
    }
}

// The mirror shares the table's column widths and horizontal scroll position. Its own
// sticky box sits outside the horizontal scroll container, so vertical movement is native.
const dataTableCreateHeaderMirror = (container, table, schedule) => {
    const frame = document.createElement('div')
    frame.className = 'datatable-sticky-frame'
    const mirror = document.createElement('div')
    mirror.className = 'datatable-sticky-mirror'
    mirror.setAttribute('aria-hidden', 'true')
    mirror.tabIndex = -1
    const visualTable = document.createElement('table')
    const colgroup = document.createElement('colgroup')
    visualTable.append(colgroup)
    mirror.append(visualTable)
    container.before(frame)
    dataTableKeepFocus(container, () => frame.append(container, mirror))

    const controls = '.datatable-sorter'
    let writtenToMirror
    let writtenToTable
    const copyScrollToMirror = () => {
        if (mirror.scrollLeft === container.scrollLeft) return
        mirror.scrollLeft = container.scrollLeft
        writtenToMirror = mirror.scrollLeft
    }
    const syncMirror = () => {
        const fromMirror = writtenToTable === container.scrollLeft
        writtenToTable = undefined
        if (!fromMirror) copyScrollToMirror()
    }
    const syncTable = () => {
        const fromTable = writtenToMirror === mirror.scrollLeft
        writtenToMirror = undefined
        if (fromTable || container.scrollLeft === mirror.scrollLeft) return
        container.scrollLeft = mirror.scrollLeft
        writtenToTable = container.scrollLeft
    }
    container.addEventListener('scroll', syncMirror)
    mirror.addEventListener('scroll', syncTable)
    container.addEventListener('focusin', schedule)
    container.addEventListener('focusout', schedule)
    mirror.addEventListener('pointerdown', event => {
        if (event.pointerType === 'mouse' && event.target.closest(controls)) event.preventDefault()
    })
    const originalSorter = target => {
        const control = target.closest(controls)
        const index = Array.from(visualTable.querySelectorAll(controls)).indexOf(control)
        return table.tHead?.querySelectorAll(controls)[index]
    }
    mirror.addEventListener('focusin', event => {
        const original = originalSorter(event.target)
        if (original) original.focus({ preventScroll: true })
        else event.target.blur()
    })
    mirror.addEventListener('click', event => {
        const original = originalSorter(event.target)
        if (!original) return
        event.preventDefault()
        event.stopPropagation()
        original.click()
    })

    const inheritedProperties = ['--datatable-sticky-offset', '--navbar-offset', '--bs-body-bg',
        '--bs-body-color', '--bs-border-color', '--bs-border-width']
    let markup
    let geometry
    return {
        refresh: header => {
            visualTable.className = table.className
            visualTable.classList.remove('data-table')
            const theme = table.getAttribute('data-bs-theme') ?? container.getAttribute('data-bs-theme')
            if (theme === null) mirror.removeAttribute('data-bs-theme')
            else mirror.setAttribute('data-bs-theme', theme)
            const sourceStyle = getComputedStyle(header)
            const sharedStyle = getComputedStyle(frame)
            for (const property of inheritedProperties) {
                const value = sourceStyle.getPropertyValue(property)
                if (value !== sharedStyle.getPropertyValue(property)) mirror.style.setProperty(property, value)
                else mirror.style.removeProperty(property)
            }
            const nextMarkup = header.outerHTML
            if (markup !== nextMarkup) {
                markup = nextMarkup
                const clone = header.cloneNode(true)
                clone.removeAttribute('id')
                clone.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'))
                clone.querySelectorAll(controls).forEach(element => { element.tabIndex = -1 })
                visualTable.tHead?.remove()
                visualTable.append(clone)
            }
            const columns = Array.from(header.rows[0].cells, cell => [cell.getBoundingClientRect().width, cell.colSpan])
            const bounds = container.getBoundingClientRect()
            const start = header.getBoundingClientRect().top - bounds.top
            const end = bounds.bottom - table.rows[table.rows.length - 1].getBoundingClientRect().bottom
            const width = table.getBoundingClientRect().width
            const nextGeometry = JSON.stringify([columns, start, end, width])
            if (nextGeometry !== geometry) {
                geometry = nextGeometry
                colgroup.replaceChildren(...columns.filter(([size]) => size > 0).map(([size, span]) => {
                    const col = document.createElement('col')
                    col.span = span
                    col.style.width = `${size / span}px`
                    return col
                }))
                visualTable.style.width = `${width}px`
                mirror.style.marginTop = `${Math.max(0, start)}px`
                mirror.style.marginBottom = `${Math.max(0, end)}px`
            }
            const focused = Array.from(header.querySelectorAll(controls)).findIndex(element => element.matches(':focus-visible'))
            visualTable.querySelectorAll(controls).forEach((element, index) => {
                element.classList.toggle('datatable-sticky-mirror-focused', index === focused)
            })
            copyScrollToMirror()
            const visualCells = visualTable.tHead.rows[0].cells
            return Array.from(header.rows[0].cells).every((cell, index) => {
                const original = cell.getBoundingClientRect()
                const visual = visualCells[index].getBoundingClientRect()
                return Math.abs(original.width - visual.width) <= 1 &&
                    (!original.width || (Math.abs(original.left - visual.left) <= 1 &&
                        Math.abs(original.height - visual.height) <= 1))
            })
        },
        disconnect: () => {
            container.removeEventListener('scroll', syncMirror)
            container.removeEventListener('focusin', schedule)
            container.removeEventListener('focusout', schedule)
            dataTableKeepFocus(container, () => frame.replaceWith(container))
        }
    }
}

const dataTableStickyHeaders = new WeakMap()
const dataTableObserveStickyHeader = dt => {
    const container = dt.containerDOM
    const previous = dataTableStickyHeaders.get(dt)
    if (!container || previous?.container === container) return
    previous?.disconnect()

    const table = dt.dom
    const scrollTimeline = CSS.supports('animation-timeline', 'scroll(root block)') &&
        CSS.supports('animation-range', '0px 10px')
    let frame
    let translation = 0
    let timelineStart
    let timelineTravel
    let mirror
    let incompatibleMirrorSize
    const removeMirror = () => {
        mirror?.disconnect()
        mirror = undefined
        container.classList.remove('datatable-sticky-header-mirrored')
    }
    const update = () => {
        frame = undefined
        const header = table.tHead
        if (!header?.rows.length || !header.getClientRects().length || getComputedStyle(header).visibility === 'hidden') {
            removeMirror()
            return
        }

        const canStickToPage = dataTableCanStickToPage(container)
        const overflows = container.scrollWidth > container.clientWidth
        // Native sticky cells can cover a bottom caption, which lies outside the row grid.
        const fitsPage = canStickToPage && !overflows &&
            !(table.caption && getComputedStyle(table.caption).captionSide === 'bottom')
        container.classList.toggle('datatable-sticky-header-native', fitsPage)
        const overflowX = getComputedStyle(container).overflowX
        const mirrorSize = `${container.clientWidth}:${table.offsetWidth}:${header.offsetHeight}`
        const canMirror = canStickToPage && overflows && header.rows.length === 1 &&
            (overflowX === 'auto' || overflowX === 'scroll') && mirrorSize !== incompatibleMirrorSize &&
            !header.matches(dataTableHeaderControls) &&
            Array.from(header.querySelectorAll(dataTableHeaderControls)).every(control => control.matches('.datatable-sorter'))
        if (canMirror) {
            container.classList.remove('datatable-sticky-header-timeline')
            container.classList.add('datatable-sticky-header-mirrored')
            mirror ??= dataTableCreateHeaderMirror(container, table, schedule)
            if (mirror.refresh(header)) return
            // Leave settings such as ID-scoped cell borders or padding on the real header.
            incompatibleMirrorSize = mirrorSize
        }
        removeMirror()
        container.classList.toggle('datatable-sticky-header-timeline', scrollTimeline && !fitsPage)
        if (fitsPage) return

        const bounds = header.getBoundingClientRect()
        const style = getComputedStyle(header)
        const top = parseFloat(style.scrollMarginTop) || 0
        // The scroll timeline moves the cells, so the header group stays in its layout position.
        const appliedTranslation = scrollTimeline ? 0 : translation
        const naturalTop = bounds.top - appliedTranslation
        const naturalBottom = bounds.bottom - appliedTranslation
        // The row grid ends before a bottom caption. A header-only table has no room to move.
        const lastRow = table.rows[table.rows.length - 1]
        const end = header.contains(lastRow) ? naturalBottom : lastRow.getBoundingClientRect().bottom
        const distanceToTop = top - naturalTop
        const travel = Math.max(0, end - naturalBottom)
        // The container survives redraws, so a replacement thead inherits the positioning.
        if (scrollTimeline) {
            // The browser moves the header in sync with scrolling. Measure its range here
            // and round away subpixel noise so scrolling itself doesn't reset the animation.
            const start = (window.scrollY - distanceToTop).toFixed(2)
            const distance = travel.toFixed(2)
            if (start !== timelineStart || distance !== timelineTravel) {
                timelineStart = start
                timelineTravel = distance
                container.style.setProperty('--datatable-sticky-start', `${start}px`)
                container.style.setProperty('--datatable-sticky-travel', `${distance}px`)
            }
        } else {
            const nextTranslation = Math.max(0, Math.min(distanceToTop, travel))
            if (nextTranslation !== translation) {
                translation = nextTranslation
                container.style.setProperty('--datatable-sticky-translation', `${translation}px`)
            }
        }
        // While pinned, content above the table can move it without resizing it.
        if (distanceToTop >= 0 && travel > 0 && end > top) schedule()
    }
    const schedule = () => {
        if (frame === undefined) frame = requestAnimationFrame(update)
    }
    const onScroll = () => { if (!mirror) schedule() }
    const resume = () => {
        if (document.hidden) return
        if (frame !== undefined) cancelAnimationFrame(frame)
        incompatibleMirrorSize = undefined
        update()
    }
    container.classList.add('datatable-sticky-header')
    const observer = new ResizeObserver(schedule)
    observer.observe(table)
    observer.observe(container)
    observer.observe(document.body)
    const attributes = new MutationObserver(schedule)
    const attributeFilter = ['class', 'data-bs-theme', 'hidden', 'style']
    attributes.observe(container, { attributes: true, attributeFilter })
    attributes.observe(table, { attributes: true, subtree: true, attributeFilter })
    window.addEventListener('scroll', onScroll, { passive: true, capture: true })
    window.addEventListener('resize', schedule)
    window.addEventListener('pageshow', resume)
    document.addEventListener('visibilitychange', resume)
    dataTableStickyHeaders.set(dt, {
        container,
        schedule,
        disconnect: () => {
            observer.disconnect()
            attributes.disconnect()
            window.removeEventListener('scroll', onScroll, true)
            window.removeEventListener('resize', schedule)
            window.removeEventListener('pageshow', resume)
            document.removeEventListener('visibilitychange', resume)
            if (frame !== undefined) cancelAnimationFrame(frame)
            mirror?.disconnect()
            container.classList.remove('datatable-sticky-header', 'datatable-sticky-header-native',
                'datatable-sticky-header-timeline', 'datatable-sticky-header-mirrored')
            container.style.removeProperty('--datatable-sticky-translation')
            container.style.removeProperty('--datatable-sticky-start')
            container.style.removeProperty('--datatable-sticky-travel')
        }
    })
    update()
}

// Wires a constructed DataTable into the behaviour that lives outside its options: a redraw when a
// wrapped table crosses its breakpoint, responsive scrolling, and the category filter button group.
// The filter buttons are bound once, when the module runs, so a table is only filtered by a button
// group that was on the page at that point.
const dataTableAttach = (tbl, dt) => {
    // The library inserts its controls inside the table's original responsive wrapper. Its
    // scrolling clips their focus rings at the outside edges, so scroll only the table container.
    // Keep breakpoint classes and any unrelated wrapper classes. A wrapper shared with other
    // elements stays intact, since moving its classes would remove their responsive scrolling.
    const responsiveWrappers = []
    let wrapper = dt.wrapperDOM?.parentElement
    // Markdown render hooks and table components can each add a responsive wrapper. Walk the
    // dedicated ancestor chain, including plain wrappers between those scrolling containers.
    while (wrapper?.children.length === 1 && dt.containerDOM) {
        const responsiveClasses = Array.from(wrapper.classList).filter(name =>
            /^table-responsive(?:-(?:sm|md|lg|xl|xxl))?$/.test(name)
        )
        if (responsiveClasses.length) {
            wrapper.classList.remove(...responsiveClasses)
            dt.containerDOM.classList.add(...responsiveClasses)
            responsiveWrappers.push({ wrapper, responsiveClasses })
        }
        wrapper = wrapper.parentElement
    }
    if (responsiveWrappers.length) {
        const previous = dataTableResponsive.get(dt) || []
        dataTableResponsive.set(dt, previous.concat(responsiveWrappers))
    }

    if (tbl.getAttribute('data-table-controls-layout') === 'list') dataTableObserveFooter(dt)
    const stickyHeader = tbl.getAttribute('data-table-sticky-header') === 'true'
    if (stickyHeader) dataTableObserveStickyHeader(dt)

    if (dataTableAttached.has(dt)) {
        return
    }
    dataTableAttached.add(dt)

    if (stickyHeader) {
        const schedule = () => dataTableStickyHeaders.get(dt)?.schedule()
        for (const event of ['init', 'sort', 'page', 'perpage', 'search', 'multisearch', 'update', 'refresh']) {
            dt.on(`datatable.${event}`, schedule)
        }
    }

    if (tbl.getAttribute('data-table-controls-layout') === 'list') {
        // Our compact translations share a numeric start–end range. Collapse equal indices
        // after the library renders; its own count already handles filtering and folded rows.
        const compactInfo = () => {
            const info = dt.wrapperDOM.querySelector('.datatable-info')
            if (!info) return
            const text = info.textContent.replace(/\b(\d+)–\1\b/g, '$1')
            if (text !== info.textContent) info.textContent = text
            dataTableFooters.get(dt)?.update()
        }
        for (const event of ['init', 'page', 'perpage', 'search', 'multisearch', 'update', 'refresh']) {
            dt.on(`datatable.${event}`, compactInfo)
        }
        compactInfo()
    }

    // Register once per instance, but restore the wrappers of its current initialization.
    dt.on('datatable.destroy', () => {
        dataTableFooters.get(dt)?.disconnect()
        dataTableFooters.delete(dt)
        dataTableStickyHeaders.get(dt)?.disconnect()
        dataTableStickyHeaders.delete(dt)
        const wrappers = dataTableResponsive.get(dt)
        if (wrappers) {
            wrappers.forEach(({ wrapper, responsiveClasses }) => wrapper.classList.add(...responsiveClasses))
            dataTableResponsive.delete(dt)
        }
    })

    // Redraw on the other side of the breakpoint. `update(true)` keeps the active sort, page and
    // search term; `refresh()` would clear the search.
    const media = dataTableWrapMedia(tbl)
    if (media) {
        media.addEventListener('change', () => dt.update(true))
    }

    // Register instance for category filter integration
    const filterId = tbl.getAttribute('data-filter-id')
    if (filterId) {
        const filterCol = parseInt(tbl.getAttribute('data-filter-col') ?? '1')
        if (!tableFilterInstances[filterId]) tableFilterInstances[filterId] = []
        tableFilterInstances[filterId].push({ dt, filterCol })
    }
}

// The public API, documented in the README. Published before the page-load pass so the pass runs
// through the very same functions a later initializer calls.
window.hinodeDatatables = Object.freeze({
    options: dataTableOptions,
    attach: dataTableAttach
})

// The page-load pass and the filter wiring run inside `try` so that the ready event below is sent
// whatever happens in them: a late initializer waiting on it must never be stranded.
try {
    // A table marked `data-table-init="manual"` belongs to a later initializer, which builds it through
    // the API above once it has added options of its own (such as `columns`). The pass leaves it alone:
    // once constructed, a table cannot be handed over, and an initializer that lost the race would have
    // to settle for options it never set.
    //
    // Each table is built in isolation: one that fails - a malformed attribute, say - is logged and
    // skipped, rather than aborting the pass and leaving every later table unbuilt.
    document.querySelectorAll('.data-table:not([data-table-init="manual"])').forEach(tbl => {
        try {
            const dt = new window.simpleDatatables.DataTable(tbl, window.hinodeDatatables.options(tbl))
            window.hinodeDatatables.attach(tbl, dt)
        } catch (e) {
            console.error(`Error initializing data table${tbl.id ? ` #${tbl.id}` : ''}:`, tbl, e)
        }
    })

    // Category filter button group.
    // Uses simple-datatables search(term, columns, source) when a DataTable instance
    // is available, so sorting, pagination and free-text search all continue to work
    // alongside category filtering. Falls back to direct DOM row toggling when no
    // DataTable is active on the table (e.g. filter-only without sortable/paginate/searchable).
    document.querySelectorAll('[data-filter-table]').forEach(btn => {
        btn.addEventListener('click', function () {
            const tableId = this.getAttribute('data-filter-table')
            const filterValue = this.getAttribute('data-filter-value').toLowerCase()

            // Update active button state
            document.querySelectorAll(`[data-filter-table="${tableId}"]`).forEach(b => {
                b.classList.toggle('active', b === this)
            })

            const instances = tableFilterInstances[tableId]
            if (instances) {
                // DataTable path — filter persists across sorts and pagination updates.
                // The named source 'category-filter' is independent of the built-in
                // search input so both narrow the result set simultaneously.
                instances.forEach(({ dt, filterCol }) => {
                    dt.search(filterValue, [filterCol], 'category-filter')
                })
            } else {
                // Fallback: direct DOM manipulation (no simple-datatables on this table)
                document.querySelectorAll(`[data-filter-container="${tableId}"]`).forEach(container => {
                    const table = container.querySelector('table')
                    if (!table) return
                    const col = parseInt(table.getAttribute('data-filter-col') ?? '1')
                    table.querySelectorAll('tbody tr').forEach(row => {
                        if (!filterValue) {
                            row.hidden = false
                            return
                        }
                        const cell = row.cells[col]
                        const text = cell ? cell.textContent.trim().toLowerCase() : ''
                        row.hidden = !text.includes(filterValue)
                    })
                })
            }
        })
    })

    // Deep link: `?filter=<value>` applies a filter on load through the same click handler, so the
    // active button state and the search source stay in one place. An unknown value is ignored.
    // This bundle loads `async`, so the click waits for the window load event: Hinode's nav script
    // syncs the responsive dropdown from a listener that may not be attached any sooner.
    const initialFilter = new URLSearchParams(window.location.search).get('filter')?.toLowerCase()
    if (initialFilter) {
        const applyInitialFilter = () => {
            Array.from(document.querySelectorAll('[data-filter-table]'))
                .find(btn => btn.getAttribute('data-filter-value').toLowerCase() === initialFilter)
                ?.click()
        }
        if (document.readyState === 'complete') {
            applyInitialFilter()
        } else {
            window.addEventListener('load', applyInitialFilter, { once: true })
        }
    }
} finally {
    // Announce the API. This bundle loads `async`, so a script that needs the options may run before
    // or after it: one that finds `window.hinodeDatatables` unset listens for this event instead. It
    // fires after the page-load pass, so every table the pass built already carries the
    // `datatable-table` class, and a listener only has to handle tables the pass never saw or skipped.
    document.dispatchEvent(new CustomEvent('hinode:datatables-ready', { detail: window.hinodeDatatables }))
}
