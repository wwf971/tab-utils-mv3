// The shell of the popup in a real browser: at most one box around a tab's content scrolls (two
// scrollbars side by side is the mistake this guards), every tab of the row is in sight with both
// plugins on, a search field keeps its words when its tab is shown again, and who is not signed in to
// the tab cloud is told so where the cloud is needed, with the account on the Common tab.
//
//   pnpm test:popup          (at the project root: builds the test package, then runs this)
//   SHOT_DIR=dir             a screenshot of each tab is written there (looked at, not compared)
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { browserStart } = require('../../plugin/page-capture/test-browser/browser.cjs')

const shotDir = process.env.SHOT_DIR || ''
if (shotDir) fs.mkdirSync(shotDir, { recursive: true })
let failCount = 0
function check(isOk, text) {
  console.log(`  [${isOk ? 'pass' : 'FAIL'}] ${text}`)
  if (!isOk) failCount += 1
}

// the boxes around the content of a tab that scroll up and down now
const scrollerAroundList = () => Array.from(document.querySelectorAll('html, body, body *'))
  .filter((el) => el.matches('html, body') || el.querySelector('[class*="configContainer"]'))
  .filter((el) => ['auto', 'scroll'].includes(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight)
  .map((el) => `${String(el.className).split(' ')[0] || el.tagName} ${el.clientHeight}/${el.scrollHeight}`)

async function main() {
  let isCloudDown = false
  const server = http.createServer((request, response) => {
    // a cloud somebody must sign in to: it says who signs in, and no more is asked of it here
    if (request.url.startsWith('/cloud/')) {
      response.setHeader('Access-Control-Allow-Origin', '*')
      response.setHeader('Access-Control-Allow-Headers', '*')
      response.setHeader('Content-Type', 'application/json')
      if (isCloudDown) response.statusCode = 503
      response.end(isCloudDown ? 'away' : JSON.stringify({ code: 0, data: { auth: { kind: 'cognito', region: 'nowhere-1', userPoolId: 'p', clientIdList: ['c'] } } }))
      return
    }
    response.setHeader('Content-Type', 'text/html')
    response.end(`<title>Page ${request.url}</title>`)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const browser = await browserStart({ viewport: { width: 620, height: 580 } })
  try {
    // more tabs than a list shows at once
    for (let index = 0; index < 18; index += 1) {
      const page = await browser.context.newPage()
      await page.goto(`http://127.0.0.1:${server.address().port}/${index % 15}`)
    }
    const errorList = []
    const popup = await browser.context.newPage()
    popup.on('pageerror', (error) => errorList.push(error.message))
    await popup.goto(browser.extensionUrl('popup/build/index.html'))
    await popup.evaluate((url) => chrome.storage.local.set({ remote_cloud_endpoint_url: url }), `http://127.0.0.1:${server.address().port}/cloud`)
    await popup.reload()
    const tabOf = (name) => popup.locator('button[class*="configSubtab"]', { hasText: new RegExp(`^${name}$`) })
    const segmentOf = (name) => popup.locator('.segmented-control-segment', { hasText: new RegExp(`^${name}$`) }).first()
    await tabOf('Common').click()
    const captureItem = popup.locator('.plugin-list-item').filter({ has: popup.locator('.plugin-list-name', { hasText: 'Extract as Single HTML' }) })
    await captureItem.getByText('On', { exact: true }).click()
    await popup.locator('.plugin-list-message', { hasText: 'is on' }).waitFor({ timeout: 10000 })

    console.log('== the tab row')
    const tabList = await popup.locator('button[class*="configSubtab"]').evaluateAll((list) => list.map((el) => ({
      name: el.textContent, right: el.getBoundingClientRect().right, isCut: el.scrollWidth > el.clientWidth
    })))
    check(tabList.length === 8, `eight tabs with both plugins on, which share one (${tabList.map((tab) => tab.name).join(', ')})`)
    check(tabList.every((tab) => tab.right <= 620 && !tab.isCut), 'each in sight, its name whole')

    console.log('== one scrollbar')
    const scrollCheck = async (name) => {
      await popup.waitForTimeout(500)
      if (shotDir) await popup.screenshot({ path: path.join(shotDir, `${name.replace(/\W+/g, '-').toLowerCase()}.png`) })
      const around = await popup.evaluate(scrollerAroundList)
      const list = await popup.locator('.folder-view-switcher-content').evaluateAll((found) => found.filter((el) => el.scrollHeight > el.clientHeight + 1).length)
      const isOne = around.length + (around.length > 0 ? 0 : Math.min(list, 1)) <= 1
      check(around.length <= 1 && isOne, `${name}: ${around.join(' ; ') || (list ? 'its list alone' : 'nothing scrolls')}`)
      return around.length
    }
    await tabOf('Search').click()
    await popup.locator('.tab-search-field').first().click()
    await popup.keyboard.type('page')
    check(await scrollCheck('Search') === 0, 'the list scrolls, not the tab around it')
    for (const mode of ['All Windows', 'Selected Tabs', 'Current Tab', 'Search']) {
      await segmentOf(mode).click()
      check(await scrollCheck(`Search, ${mode}`) === 0, 'the list scrolls, not the tab around it')
    }
    for (const { name } of tabList) {
      await tabOf(name).click()
      await scrollCheck(name)
      if (name !== 'Extract') continue
      for (const mode of ['Single HTML Files', 'Destinations', 'Options', 'Extract']) {
        await popup.locator('.segmented-control-segment', { hasText: new RegExp(`^${mode}$`) }).first().click()
        await scrollCheck(`${name}, ${mode}`)
      }
    }

    console.log('== nobody is signed in to the tab cloud')
    const shot = async (name) => { if (shotDir) await popup.screenshot({ path: path.join(shotDir, `${name}.png`) }) }
    const hint = popup.locator('.sign-in-hint', { hasText: 'You are not signed in to the tab cloud' })
    const line = popup.locator('.sign-in-line', { hasText: 'You are not signed in to the tab cloud' })
    await tabOf('Remote').click()
    check(await hint.count() === 1 && await popup.locator('.remote-panel .control-bar-button', { hasText: 'Settings' }).count() === 0, 'Remote says so, in the place of the tabs, and has no settings button')
    await tabOf('Bookmarks').click()
    check(await hint.count() === 1, 'Bookmarks says so on the side of the cloud')
    await tabOf('Snapshots').click()
    await popup.getByText('In the Cloud', { exact: true }).click()
    check(await hint.count() === 1, 'Snapshots, In the Cloud, says so')
    await tabOf('Extract').click()
    await popup.waitForTimeout(300)
    check(await line.count() === 1, 'Extract says so for Markdown alone: a downloaded file needs no account')
    await popup.locator('.capture-check-list label', { hasText: 'Tab cloud' }).click()
    check(await line.count() === 2, 'and for the single HTML file once the Tab cloud is checked')
    await shot('signed-out-extract')
    await popup.locator('.capture-check-list label', { hasText: 'Tab cloud' }).click()
    await segmentOf('Single HTML Files').click()
    check(await hint.count() === 1, 'Single HTML Files says so')
    await shot('signed-out-files')
    await hint.getByRole('button', { name: 'Sign In...' }).click()
    check(await popup.locator('.remote-login-popup').isVisible() && await popup.locator('.remote-settings-panel').count() === 0, 'its button signs in right there')
    await shot('sign-in')
    await popup.locator('.remote-login-popup-close').click()
    await tabOf('Common').click()
    const account = popup.locator('.remote-account')
    check((await account.innerText()).includes('Not signed in') && await account.getByRole('button', { name: 'Sign In...' }).count() === 1, 'the account is on the Common tab')
    check(await account.evaluate((el) => el.getBoundingClientRect().top < 200), 'at its top')
    await shot('account-signed-out')
    await account.getByRole('button', { name: 'Settings...' }).click()
    check(await popup.locator('.remote-settings-panel', { hasText: 'Tab Cloud Settings' }).isVisible(), 'with the settings of the cloud')
    await shot('cloud-settings')
    await popup.locator('.remote-settings-panel').getByRole('button', { name: 'Close' }).click()
    isCloudDown = true
    await popup.reload()
    await tabOf('Remote').click()
    const down = popup.locator('.sign-in-hint', { hasText: 'The tab cloud was not reached' })
    await down.waitFor({ timeout: 8000 })
    check(await down.getByRole('button', { name: 'Sign In...' }).count() === 0, 'a cloud that does not answer is said to be that, not a missing sign-in')
    await shot('cloud-down')
    isCloudDown = false
    await down.getByRole('button', { name: 'Try Again' }).click()
    await hint.waitFor({ timeout: 8000 })
    check(await hint.count() === 1, 'and asked again when the reader says so')

    console.log('== the words of a search')
    await tabOf('Search').click()
    await popup.locator('.tab-search-field').first().click()
    await popup.keyboard.type('page')
    await tabOf('Common').click()
    await tabOf('Search').click()
    await popup.waitForTimeout(400)
    check(await popup.locator('.tab-search-field').first().innerText() === 'page', 'still in the field when its tab is shown again')
    check(errorList.length === 0, `no error in the page${errorList.length ? `: ${errorList.join(' | ')}` : ''}`)
  } finally {
    await browser.close()
    server.close()
  }
  console.log(failCount ? `\n${failCount} FAILED` : '\nall passed')
  process.exit(failCount ? 1 : 0)
}

main().catch((error) => { console.error(error); process.exit(1) })
