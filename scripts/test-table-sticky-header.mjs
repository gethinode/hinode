import assert from 'node:assert/strict'
import path from 'node:path'
import { chromium, webkit } from 'playwright'

const origin = 'https://hinode.test'
const probeCSS = `
  .sticky-demo { --datatable-sticky-offset: calc(var(--navbar-offset) + 2rem); }
  .sticky-demo-nav {
    position: sticky;
    top: var(--navbar-offset);
    height: 2rem;
    z-index: 20;
    background: var(--bs-body-bg);
  }
  @media (max-width: 575px) { .fixture-sticky-header { min-width: 720px; } }
`

// mod-simple-datatables mirrors the header of an overflowing table into an aria-hidden copy that
// keeps the table's classes. Target the source table, but measure the heading users actually see.
const sourceTable = 'table.fixture-sticky-header:not(.datatable-sticky-mirror > table)'

function installVisibleHeader (selector) {
  window.__stickyTable = () => document.querySelector(selector)
  window.__stickyHead = () => {
    const table = window.__stickyTable()
    const container = table.parentElement
    if (!container.classList.contains('datatable-sticky-header-mirrored')) return table.tHead
    return container.parentElement.querySelector(':scope > .datatable-sticky-mirror > table > thead')
  }
  // Native stickiness pins the heading cells rather than the thead box, so measure a cell.
  window.__stickyCell = () => window.__stickyHead()?.rows[0].cells[0]
  window.__stickyAlignment = () => {
    const table = window.__stickyTable()
    const heading = window.__stickyCell().getBoundingClientRect()
    return {
      scroll: table.parentElement.scrollLeft,
      headingLeft: heading.left,
      leftGap: heading.left - table.tBodies[0].rows[0].cells[0].getBoundingClientRect().left
    }
  }
}

async function checkHeader (page, width) {
  const table = page.locator(sourceTable)
  await table.locator('.datatable-sorter').first().waitFor()
  assert.equal(await table.locator('thead').count(), 1)
  await page.evaluate(installVisibleHeader, sourceTable)

  // Give the stock Hinode layout a second sticky row using the documented offset.
  await page.addStyleTag({ content: probeCSS })
  await table.evaluate(element => {
    const wrapper = element.closest('.datatable-wrapper')
    wrapper.parentElement.classList.add('sticky-demo')
    const nav = document.createElement('nav')
    nav.className = 'sticky-demo-nav'
    nav.textContent = 'Reference'
    wrapper.before(nav)
  })

  await table.evaluate(element => {
    window.scrollTo({ top: window.scrollY + element.getBoundingClientRect().top + 140, behavior: 'instant' })
  })
  await page.waitForFunction(() => {
    const nav = document.querySelector('.sticky-demo-nav').getBoundingClientRect()
    const header = window.__stickyCell()?.getBoundingClientRect()
    return header && Math.abs(header.top - nav.bottom) <= 1
  }).catch(async cause => {
    const geometry = await page.evaluate(() => {
      const header = window.__stickyHead()
      return {
        mode: window.__stickyTable().parentElement.className,
        offset: header && getComputedStyle(header).scrollMarginTop,
        headerTop: window.__stickyCell()?.getBoundingClientRect().top,
        navBottom: document.querySelector('.sticky-demo-nav').getBoundingClientRect().bottom
      }
    })
    throw new Error(`header did not pin below the secondary navigation at ${width}px ${JSON.stringify(geometry)}`, { cause })
  })

  if (width === 390) {
    const mirrored = await table.evaluate(element =>
      element.parentElement.classList.contains('datatable-sticky-header-mirrored'))
    assert.ok(mirrored, 'the overflowing narrow table should use the mirrored sticky header')
    const initialLeft = await page.evaluate(() => {
      const heading = window.__stickyCell()
      const left = heading.getBoundingClientRect().left
      window.__stickyTable().parentElement.scrollLeft = 120
      return left
    })
    // The mirror follows the table's horizontal scroll from a scroll event, not synchronously.
    await page.waitForFunction(initialLeft => {
      const { scroll, headingLeft, leftGap } = window.__stickyAlignment()
      return scroll >= 100 && Math.abs(initialLeft - headingLeft - scroll) <= 1 && Math.abs(leftGap) <= 1
    }, initialLeft).catch(async cause => {
      const alignment = await page.evaluate(() => window.__stickyAlignment())
      assert.ok(alignment.scroll >= 100, 'the narrow table must actually scroll horizontally')
      throw new Error(`column headings did not follow horizontal scroll ${JSON.stringify({ initialLeft, ...alignment })}`, { cause })
    })
  }

  const backgrounds = []
  for (const mode of ['light', 'dark']) {
    await page.locator('html').evaluate((root, theme) => { root.dataset.bsTheme = theme }, mode)
    const colors = await page.evaluate(() => {
      // The mirror paints its wrapper rather than the cloned heading, so use the nearest painted box.
      let element = window.__stickyCell()
      let header = getComputedStyle(element).backgroundColor
      while (header === 'rgba(0, 0, 0, 0)' && element.parentElement !== document.body) {
        element = element.parentElement
        header = getComputedStyle(element).backgroundColor
      }
      return { header, body: getComputedStyle(document.body).backgroundColor }
    })
    assert.equal(colors.header, colors.body, `${mode} header background should match the page`)
    backgrounds.push(colors.header)
  }
  assert.notEqual(backgrounds[0], backgrounds[1], 'header background should follow the color mode')

  const pin = await page.locator('.sticky-demo-nav').evaluate(nav => nav.getBoundingClientRect().bottom)
  await page.evaluate(offset => {
    const table = window.__stickyTable()
    const end = window.scrollY + table.getBoundingClientRect().bottom
    const height = window.__stickyCell().getBoundingClientRect().height
    window.scrollTo({ top: end - offset - height / 2, behavior: 'instant' })
  }, pin)
  await page.waitForFunction(offset => {
    const table = window.__stickyTable()
    const header = window.__stickyCell().getBoundingClientRect()
    return header.top < offset - 1 && Math.abs(header.bottom - table.getBoundingClientRect().bottom) <= 1
  }, pin).catch(cause => {
    throw new Error(`header did not release at the end of the table at ${width}px`, { cause })
  })

  const ordinaryTop = await page.locator('table.fixture-data').evaluate(element => {
    window.scrollTo({ top: window.scrollY + element.getBoundingClientRect().top + 35, behavior: 'instant' })
    return element.tHead.getBoundingClientRect().top
  })
  assert.ok(ordinaryTop < 0, 'a default table header should scroll out of view')
}

export async function verifyTableStickyHeader (publicDir) {
  const engines = { chromium, webkit }
  for (const name of (process.env.PLAYWRIGHT_BROWSER ?? 'chromium').split(',')) {
    const engine = engines[name]
    assert.ok(engine, `unsupported browser ${name}`)
    const browser = await engine.launch()
    try {
      for (const width of [390, 1400]) {
        const page = await browser.newPage({ viewport: { width, height: 900 } })
        page.setDefaultTimeout(5000)
        await page.route('**/*', route => {
          const url = new URL(route.request().url())
          if (url.origin !== origin) return route.abort()
          const filename = path.join(publicDir, url.pathname, url.pathname.endsWith('/') ? 'index.html' : '')
          return route.fulfill({ path: filename }).catch(() => route.abort())
        })
        const response = await page.goto(origin + '/en/table-demo/')
        assert.equal(response?.status(), 200, 'could not load the production table demo')
        await checkHeader(page, width)
        await page.close()
      }
    } finally {
      await browser.close()
    }
    console.log(`PASS sticky table header on narrow and wide layouts (${name})`)
  }
}
