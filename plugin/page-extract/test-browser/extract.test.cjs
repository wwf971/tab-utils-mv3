// The Page Extract plugin in a real browser, against the tab cloud of this machine
// (backend_aws/local_serve.py --seed, in memory): a tab showing a made-up chat page is extracted by
// one press in the popup. The page of the plugin opens beside it, captures the tab itself (the
// plugin Page Capture: nothing is downloaded or uploaded by hand), runs the recipes of its target,
// shows what was found, keeps it; the assistant is there, asking from the page with a key of the
// reader's own; another tab is extracted from the workbench.
//
//   pnpm test:extract        (at the project root: builds the test package, then runs this)
//   SHOT_DIR=dir             screenshots of each step are written there (looked at, not compared)
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { pathToFileURL } = require('node:url')
const { browserStart, projectDir } = require('../../page-capture/test-browser/browser.cjs')
const { siteLongStart } = require('../../page-capture/test-browser/site-long.cjs')

const shotDir = process.env.SHOT_DIR || ''
if (shotDir) fs.mkdirSync(shotDir, { recursive: true })
const cloudPort = 45392
let failCount = 0
function check(isOk, text) {
  console.log(`  [${isOk ? 'pass' : 'FAIL'}] ${text}`)
  if (!isOk) failCount += 1
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function cloudStart() {
  const child = spawn('python3', ['local_serve.py', '--port', String(cloudPort), '--seed'], { cwd: path.join(projectDir, 'backend_aws'), stdio: ['ignore', 'pipe', 'pipe'] })
  let log = ''
  child.stdout.on('data', (part) => { log += part })
  child.stderr.on('data', (part) => { log += part })
  for (let index = 0; index < 80; index += 1) {
    await sleep(250)
    try {
      if ((await fetch(`http://127.0.0.1:${cloudPort}/status`)).ok) return { stop: () => child.kill() }
    } catch { /* not up yet */ }
  }
  child.kill()
  throw new Error(`the tab cloud of this machine did not start: ${log}`)
}

async function cloudApi(api, params = {}) {
  const answer = await fetch(`http://127.0.0.1:${cloudPort}/api/call`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target: { templateName: 'tab-utils' }, api, params })
  })
  const said = await answer.json()
  if (said.code !== 0) throw new Error(`${api}: ${said.message}`)
  return said.data
}

// a site of this machine showing made-up chat pages (the fixture of /extract: none of it is anyone's chat)
async function siteStart() {
  const { FIXTURE_SHADOW_TURN, fixtureHtml } = await import(pathToFileURL(path.join(projectDir, 'extract/test/fixture.mjs')).href)
  const server = http.createServer((request, response) => {
    response.setHeader('Content-Type', 'text/html; charset=utf-8')
    response.end(request.url.startsWith('/c/other')
      ? fixtureHtml({ turnExtra: '<div data-turn-response="true"><div data-response-body="true"><p>One more thing.</p></div></div>' }).replace('<title>Tide tables for a rowing trip</title>', '<title>Another chat</title>')
      // its last answer is drawn in a closed shadow root, as ChatGPT draws them
      : fixtureHtml({ turnExtra: FIXTURE_SHADOW_TURN }))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { port: server.address().port, stop: () => server.close() }
}

async function main() {
  const { fixtureRecipe } = await import(pathToFileURL(path.join(projectDir, 'extract/test/fixture.mjs')).href)
  const site = await siteStart()
  const siteLong = await siteLongStart()
  const cloud = await cloudStart()
  const browser = await browserStart({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 })
  const watchdog = setTimeout(async () => {
    console.log('\nWATCHDOG: the test did not end in time')
    await browser.close().catch(() => undefined)
    cloud.stop()
    process.exit(2)
  }, Number(process.env.E2E_TIMEOUT_MS || 240000))
  browser.worker.on('console', (message) => { if (message.type() === 'error' || message.type() === 'warning') console.log(`    [background ${message.type()}] ${message.text()}`) })
  const errorList = []
  const watch = (page, name) => {
    page.on('pageerror', (error) => errorList.push(`${name}: ${error.message}`))
    page.on('console', (message) => { if (message.type() === 'error' && !/script tag while rendering/.test(message.text())) errorList.push(`${name} console: ${message.text().slice(0, 300)}`) })
  }
  try {
    // the cloud holds a target for the pages of the site, with a recipe under it that reads them (a draft)
    const target = (await cloudApi('targetCreate', { name: 'Test Chat', description: 'the chats of the test site', urlPatternList: [`http://127.0.0.1:${site.port}/*`], zoneMin: 540 })).target
    await cloudApi('recipeCreate', { targetId: target.targetId, name: 'Turns of the test site', content: fixtureRecipe(), by: 'person', zoneMin: 540 })
    // one that fits no page of it stands before it (made later): the run goes on to the next
    await cloudApi('recipeCreate', { targetId: target.targetId, name: 'An old build', content: { kind: 'chat', fit: [{ select: '[data-old-turn]' }], message: [{ role: 'user', select: '[data-old-turn]' }] }, by: 'person', zoneMin: 540 })

    const chat = await browser.context.newPage()
    await chat.goto(`http://127.0.0.1:${site.port}/c/tide`)
    const popup = await browser.context.newPage()
    watch(popup, 'popup')
    await popup.goto(browser.extensionUrl('popup/build/index.html'))
    await popup.evaluate((endpointUrl) => chrome.storage.local.set({ remote_cloud_endpoint_url: endpointUrl }), `http://127.0.0.1:${cloudPort}`)
    await popup.reload()
    await chat.bringToFront()
    const shot = (page, name) => (shotDir ? page.screenshot({ path: path.join(shotDir, `${name}.png`) }) : Promise.resolve())
    const tabClick = (name) => popup.locator('.tab-on-top-btn, [class*="subtab"] button, button', { hasText: new RegExp(`^${name}$`) }).first().click()

    console.log('== the plugin: on from the start, turned off and on in the popup')
    const extractTab = popup.locator('button[class*="configSubtab"]', { hasText: /^Extract$/ })
    await extractTab.waitFor({ timeout: 10000 }).catch(() => undefined)
    check(await extractTab.count() === 1, 'the Extract tab is there from the start')
    const tabRow = await popup.evaluate(() => {
      const tabList = Array.from(document.querySelectorAll('button[class*="configSubtab"]'))
      return { width: document.documentElement.clientWidth, right: Math.max(...tabList.map((one) => one.getBoundingClientRect().right)) }
    })
    check(tabRow.right <= tabRow.width, 'every tab of the row is in sight')
    await tabClick('Common')
    const item = popup.locator('.plugin-list-item').filter({ has: popup.locator('.plugin-list-name', { hasText: 'Extract as Markdown' }) })
    await item.waitFor({ timeout: 10000 })
    await item.getByText('Off', { exact: true }).click()
    await popup.locator('.plugin-list-message', { hasText: 'Extract as Markdown is off' }).waitFor({ timeout: 10000 })
    check(await extractTab.count() === 0, 'no Extract tab while it is off')
    await item.getByText('On', { exact: true }).click()
    await popup.locator('.plugin-list-message', { hasText: 'Extract as Markdown is on' }).waitFor({ timeout: 10000 })
    await item.getByRole('button', { name: 'Open its tab: Extract' }).click()
    await popup.locator('.extract-panel').waitFor({ timeout: 10000 })
    await shot(popup, '01-extract-tab-capture-off')
    check((await popup.locator('.extract-panel').innerText()).includes('Tide tables for a rowing trip'), 'the Extract tab shows the page the reader came from')
    check(await popup.getByRole('button', { name: 'Extract as Markdown' }).isDisabled(), 'the press is greyed until extracting pages is allowed')
    check((await popup.locator('.extract-message').innerText()).includes('Allow extracting pages first'), 'and says why')
    await popup.getByRole('button', { name: 'Allow Extracting Pages...' }).click()
    await popup.getByRole('button', { name: 'Extract as Markdown' }).and(popup.locator(':enabled')).waitFor({ timeout: 15000 })
    await shot(popup, '02-extract-tab-ready')
    check(await popup.getByRole('button', { name: 'Allow Extracting Pages...' }).count() === 0, 'allowed from there: the press is offered')

    console.log('== one press: the page of the tab captured, its recipes run')
    const [work] = await Promise.all([browser.context.waitForEvent('page', { timeout: 20000 }), popup.getByRole('button', { name: 'Extract as Markdown' }).click()])
    watch(work, 'page')
    await work.waitForLoadState('domcontentloaded')
    check(work.url().startsWith(browser.extensionUrl('plugin/page-extract/build/page/index.html')), 'the page of the plugin opens: a page of the extension')
    await work.getByText('What was found').waitFor({ timeout: 90000 })
    await work.waitForTimeout(1500)
    await shot(work, '03-extracted')
    const main = work.locator('.desk-kit-main')
    const text = await main.innerText()
    check(text.includes('Tide tables for a rowing trip') && text.includes(`http://127.0.0.1:${site.port}/c/tide`), 'it shows the capture of the tab: its title and address')
    check(/check passed/.test(text) && text.includes('5 messages (user 2, assistant 3)'), 'the recipe of its target was run without a press, and its check passed')
    check(text.includes('By the recipe “Turns of the test site”'), 'the recipe that fits is the one shown (the one before it did not fit)')
    check(text.includes('```python') && text.includes('def tide(hour):'), 'the chat is there as the file it would be')
    check(text.includes('spring tide comes on Friday.') && text.includes('- Charge the lamp') && text.includes('Turn back at the red buoy.') && !text.includes('never shown'), 'what the page draws in a closed shadow root is read whole, a tree inside it and a slot too')

    console.log('== the page: as it was seen, its elements, its html')
    const frame = work.frameLocator('.tab-utils-extract-frame iframe')
    await frame.getByText('High tide is at').first().waitFor({ timeout: 10000 })
    // a closed tree cannot be looked into from here: drawn, its host is as tall as the lines in it
    const hostHeight = await frame.locator('box-renderer').evaluate((el) => el.getBoundingClientRect().height)
    check(hostHeight > 100, `the page is shown as it was seen, its shadow roots drawn (${Math.round(hostHeight)} px)`)
    await shot(work, '03a-page')
    await work.getByRole('button', { name: 'Elements' }).click()
    await work.locator('.tab-utils-extract-code .cm-content').waitFor({ timeout: 10000 })
    const scroller = work.locator('.tab-utils-extract-code .cm-scroller')
    check(await scroller.evaluate((el) => el.scrollHeight > el.clientHeight * 1.5), 'its elements are one text that scrolls')
    await work.getByLabel(/^Find words or a mark/).fill('red buoy')
    await work.getByText('1 line hold').or(work.getByText('1 line holds')).first().waitFor({ timeout: 5000 })
    await work.locator('tr', { hasText: 'red buoy' }).last().click()
    await work.waitForTimeout(700)
    check((await work.locator('.tab-utils-extract-code .cm-content').innerText()).includes('Turn back at the red buoy.'), 'a find is gone to in it')
    await shot(work, '03b-elements')
    await browser.context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: browser.extensionUrl('').replace(/\/$/, '') }).catch(() => undefined)
    const [download] = await Promise.all([work.waitForEvent('download', { timeout: 20000 }), work.getByRole('button', { name: 'Download the HTML' }).click()])
    const html = fs.readFileSync(await download.path(), 'utf8')
    check(/^Tide tables for a rowing trip \(\d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d [+-]\d\d\)\.html$/.test(download.suggestedFilename()) && html.includes('Page saved with SingleFile') && /shadowrootmode="?closed/.test(html) && html.includes('Turn back at the red buoy.'), `the html is downloaded whole (${download.suggestedFilename()}, ${html.length} characters)`)
    await work.getByRole('button', { name: 'Copy the HTML' }).click()
    await work.getByText('The HTML was copied').waitFor({ timeout: 5000 }).then(() => check(true, 'and copied'), () => check(false, 'and copied'))
    await work.getByRole('button', { name: 'Page', exact: true }).click()

    check(/[?&]at=capture/.test(decodeURIComponent(work.url())), 'the address names the capture: Back does not capture the tab again')
    const captureList = (await cloudApi('captureList')).captureList
    const capture = captureList.find((one) => one.url === `http://127.0.0.1:${site.port}/c/tide`)
    check(Boolean(capture) && capture.engine.startsWith('single-file-core'), 'the capture is kept in the tab cloud, made by the engine of the extension')
    const recipeList = (await cloudApi('recipeList', { targetId: target.targetId })).recipeList
    check(recipeList.every((one) => one.runList.length === 1 && one.runList[0].captureId === capture.captureId), 'each run was told to the cloud')

    console.log('== kept, proven')
    check(await work.getByRole('button', { name: 'Keep the result' }).isEnabled(), 'Edit is on in a page opened to extract a tab')
    await work.getByRole('button', { name: 'Keep the result' }).click()
    await work.getByRole('button', { name: 'Kept', exact: true }).waitFor({ timeout: 20000 })
    const extractList = (await cloudApi('extractList')).extractList
    check(extractList.length === 1 && extractList[0].captureId === capture.captureId && extractList[0].messageCount === 5 && extractList[0].isCheckPassed === true, 'what was found is kept in the cloud as a result of the capture')
    await work.getByRole('button', { name: 'Mark the recipe proven…' }).click()
    await work.getByRole('dialog').getByRole('button', { name: 'Mark proven' }).click()
    await work.getByRole('dialog').waitFor({ state: 'detached', timeout: 20000 })
    check((await cloudApi('recipeList', { targetId: target.targetId })).recipeList.find((one) => one.name === 'Turns of the test site').state === 'proven', 'the recipe is proven on that capture')

    console.log('== the assistant, in the extension')
    await work.getByRole('button', { name: 'Assistant' }).click()
    const panel = work.locator('.tab-utils-extract-assistant')
    await panel.waitFor({ timeout: 20000 })
    await work.waitForTimeout(4000)
    await shot(work, '04-assistant')
    const panelText = await panel.innerText()
    check(/with a key of your own/.test(panelText) && /kept in this browser/.test(panelText), 'it asks a model from the page, with a key of the reader\'s own')
    check(/Claude/i.test(panelText), 'the models of Claude are offered')

    console.log('== another tab, extracted from the workbench')
    const other = await browser.context.newPage()
    await other.goto(`http://127.0.0.1:${site.port}/c/other`)
    await work.bringToFront()
    await work.getByText('Single HTML', { exact: true }).first().click()
    await work.locator('h1', { hasText: 'Single HTML' }).waitFor()
    await work.getByRole('button', { name: 'Extract a tab…' }).click()
    const dialog = work.getByRole('dialog')
    await dialog.getByText('Another chat').first().click()
    await shot(work, '05-tab-pick')
    await dialog.getByRole('button', { name: /^Extract “Another chat”/ }).click()
    await work.getByText('What was found').waitFor({ timeout: 90000 })
    await work.waitForTimeout(1200)
    const textOther = await main.innerText()
    check(textOther.includes('Another chat') && /check passed/.test(textOther) && textOther.includes('5 messages (user 2, assistant 3)'), 'the tab chosen is captured and read by the proven recipe, tried first')
    await shot(work, '06-other')
    check((await cloudApi('captureList')).captureList.filter((one) => one.url.startsWith(`http://127.0.0.1:${site.port}/`)).length === 2, 'two captures of the site are kept')

    console.log('== a long chat, of which the page draws a part at a time')
    const targetLong = (await cloudApi('targetCreate', { name: 'Long Chat', description: 'a chat longer than the screen', urlPatternList: [siteLong.url('/*')], zoneMin: 540 })).target
    await cloudApi('recipeCreate', {
      targetId: targetLong.targetId, name: 'Turns of the long chat', by: 'person', zoneMin: 540,
      content: { kind: 'chat', fit: [{ select: '[data-turn-key]' }], area: '[data-turn-key]', message: [{ role: 'user', select: '.question', content: 'text' }, { role: 'assistant', select: 'dil-renderer' }] }
    })
    const long = await browser.context.newPage()
    await long.goto(siteLong.url('/chat'))
    await long.waitForTimeout(600)
    const drawnCount = await long.locator('[data-turn-key]').count()
    await popup.bringToFront()
    await long.bringToFront()
    await popup.reload()
    await tabClick('Extract')
    const [workLong] = await Promise.all([browser.context.waitForEvent('page', { timeout: 20000 }), popup.getByRole('button', { name: 'Extract as Markdown' }).click()])
    watch(workLong, 'page of the long chat')
    await workLong.getByText('What was found').waitFor({ timeout: 90000 })
    await workLong.waitForTimeout(1000)
    const textLong = await workLong.locator('.desk-kit-main').innerText()
    check(textLong.includes(`${siteLong.turnCount * 2} messages (user ${siteLong.turnCount}, assistant ${siteLong.turnCount})`), `every message is read, of a page that showed ${drawnCount} of its ${siteLong.turnCount} turns`)
    await shot(workLong, '08-long')
    check(await popup.evaluate(async (url) => (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.url?.startsWith(url), browser.extensionUrl('plugin/page-extract')), 'and the page of the plugin is the one shown again')
    await long.close()

    console.log('== the workbench, opened from the popup')
    await popup.bringToFront()
    const [bench] = await Promise.all([browser.context.waitForEvent('page', { timeout: 20000 }), popup.getByRole('button', { name: 'Open the Workbench' }).click()])
    watch(bench, 'workbench')
    await bench.locator('h1', { hasText: 'Page Extract' }).waitFor({ timeout: 60000 })
    check((await bench.locator('.desk-kit-bar').innerText()).includes('recipe'), 'the workbench opens on its overview, with what the cloud keeps')
    await shot(bench, '07-workbench')

    check(errorList.length === 0, `no page said an error${errorList.length ? `: ${errorList.slice(0, 4).join(' | ')}` : ''}`)
  } finally {
    clearTimeout(watchdog)
    await browser.close().catch(() => undefined)
    cloud.stop()
    site.stop()
    siteLong.stop()
  }
  console.log(failCount === 0 ? '\nall passed' : `\n${failCount} FAILED`)
  process.exit(failCount === 0 ? 0 : 1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
