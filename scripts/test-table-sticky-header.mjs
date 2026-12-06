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

async function checkHeader (page, width) {
  const table = page.locator('table.fixture-sticky-header')
  const head = table.locator('thead')
  await table.locator('.datatable-sorter').first().waitFor()
  assert.equal(await head.count(), 1)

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
    const header = document.querySelector('.fixture-sticky-header thead').getBoundingClientRect()
    return Math.abs(header.top - nav.bottom) <= 1
  }).catch(async cause => {
    const geometry = await head.evaluate(element => ({
      offset: getComputedStyle(element).scrollMarginTop,
      headerTop: element.getBoundingClientRect().top,
      navBottom: document.querySelector('.sticky-demo-nav').getBoundingClientRect().bottom
    }))
    throw new Error(`header did not pin below the secondary navigation at ${width}px ${JSON.stringify(geometry)}`, { cause })
  })

  if (width === 390) {
    const alignment = await table.evaluate(element => {
      const scroller = element.parentElement
      const heading = element.tHead.rows[0].cells[0]
      const initialLeft = heading.getBoundingClientRect().left
      scroller.scrollLeft = 120
      return {
        scroll: scroller.scrollLeft,
        headerShift: initialLeft - heading.getBoundingClientRect().left,
        leftGap: heading.getBoundingClientRect().left - element.tBodies[0].rows[0].cells[0].getBoundingClientRect().left
      }
    })
    assert.ok(alignment.scroll >= 100, 'the narrow table must actually scroll horizontally')
    assert.ok(Math.abs(alignment.headerShift - alignment.scroll) <= 1, 'column headings did not follow horizontal scroll')
    assert.ok(Math.abs(alignment.leftGap) <= 1, 'heading and body cell no longer align')
  }

  const backgrounds = []
  for (const mode of ['light', 'dark']) {
    await page.locator('html').evaluate((root, theme) => { root.dataset.bsTheme = theme }, mode)
    const colors = await head.evaluate(element => ({
      header: getComputedStyle(element).backgroundColor,
      body: getComputedStyle(document.body).backgroundColor
    }))
    assert.equal(colors.header, colors.body, `${mode} header background should match the page`)
    backgrounds.push(colors.header)
  }
  assert.notEqual(backgrounds[0], backgrounds[1], 'header background should follow the color mode')

  const pin = await page.locator('.sticky-demo-nav').evaluate(nav => nav.getBoundingClientRect().bottom)
  await table.evaluate((element, offset) => {
    const end = window.scrollY + element.getBoundingClientRect().bottom
    const height = element.tHead.getBoundingClientRect().height
    window.scrollTo({ top: end - offset - height / 2, behavior: 'instant' })
  }, pin)
  await page.waitForFunction(offset => {
    const table = document.querySelector('.fixture-sticky-header')
    const header = table.tHead.getBoundingClientRect()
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
