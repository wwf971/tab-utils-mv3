// The capture, end to end, in a real browser: the plugin turned on, a page of two sites captured by
// the bundled engine, the capture downloaded and read back. THE CHECK TO RUN AFTER THE ENGINE IS
// UPDATED (/doc/page_capture_engine.md).
//
//   pnpm test:capture        (at the project root: builds the test package, then runs this)
//
// The page (site.cjs) holds what a capture must get right: a picture and a stylesheet of another
// site that lets no script of a page read them (read by the background part), a frame of another
// site (its content sent by the engine's frame part), a picture that loads only on scroll, and
// words a script of the page wrote.
const fs = require('node:fs')
const path = require('node:path')
const { sitesStart } = require('./site.cjs')
const { browserStart } = require('./browser.cjs')

let failCount = 0
function check(isOk, text) {
  console.log(`  [${isOk ? 'pass' : 'FAIL'}] ${text}`)
  if (!isOk) failCount += 1
}

async function main() {
  const sites = await sitesStart()
  const browser = await browserStart()
  // a test that hangs says where, and ends
  const watchdog = setTimeout(async () => {
    console.log('\nWATCHDOG: the test did not end in time')
    await browser.close().catch(() => undefined)
    process.exit(2)
  }, Number(process.env.E2E_TIMEOUT_MS || 90000))
  browser.worker.on('console', (message) => console.log(`    [background] ${message.text()}`))
  browser.context.on('page', (one) => one.on('console', (message) => console.log(`    [page ${one.url().slice(0, 40)}] ${message.text()}`)))
  try {
    const extensionPage = await browser.context.newPage()
    await extensionPage.goto(browser.extensionUrl('popup/build/index.html?view=page'))
    const send = (message) => extensionPage.evaluate((given) => chrome.runtime.sendMessage(given), message)
    const call = (method, params = {}) => send({ action: 'pluginCall', pluginId: 'page-capture', method, params })

    console.log('== the plugin')
    let listed = await send({ action: 'pluginList' })
    const listedCapture = listed.data?.pluginList.find((plugin) => plugin.id === 'page-capture')
    check(listed.code === 0 && listedCapture?.isEnabled === false && listedCapture.isStarted === false, 'listed, off at first')
    check((await call('stateGet')).code === -4, 'a call of a plugin that is off is refused')
    const on = await send({ action: 'pluginEnableSet', pluginId: 'page-capture', isEnabled: true })
    check(on.code === 0 && on.data.plugin.isStarted === true, `turned on (${on.message ?? ''})`)
    const state = await call('stateGet')
    check(state.code === 0 && state.data.engineList[0].isAvailable && state.data.engineList[0].note.startsWith('single-file-core '), `its state: the bundled engine is there (${state.data?.engineList?.[0]?.note})`)
    check(state.data.config.destinationList.map((one) => one.id).join() === 'download,tab-cloud', 'the built-in destinations')

    console.log('== a page captured and downloaded')
    const page = await browser.context.newPage()
    await page.goto(`http://127.0.0.1:${sites.portA}/page`)
    await page.waitForLoadState('load')
    const tab = await extensionPage.evaluate(async (url) => (await chrome.tabs.query({ url: `${url}*` }))[0], `http://127.0.0.1:${sites.portA}/`)
    check(Boolean(tab?.id), 'the tab is found')
    const timeStart = Date.now()
    const started = await call('captureStart', {
      tabList: [{ tabSourceId: tab.id, url: tab.url, title: tab.title, favIconUrl: '' }],
      destinationIdList: ['download'], cloudTab: { mode: 'none', tabId: '', windowId: null, tagIdList: [] }, isTabClosed: false
    })
    check(started.code === 0 && started.data.jobList.length === 1, `a job started (${started.message ?? ''})`)
    const jobId = started.data.jobList[0].jobId
    const waited = await call('jobWait', { jobIdList: [jobId] })
    const job = waited.data.jobList[0]
    console.log(`  the job ended ${job.state} in ${Date.now() - timeStart} ms: ${job.errorText || job.resultList.map((one) => one.message).join('; ')}`)
    check(job.state === 'done', 'the job is done')
    check(job.capture && job.capture.title === 'Capture test page 日本語' && job.capture.url === `http://127.0.0.1:${sites.portA}/page`, 'the capture says the title and the address of the page')
    check(job.capture && job.capture.zoneMin === -new Date().getTimezoneOffset() && Math.abs(job.capture.timeCaptureMs - Date.now()) < 120000 && /^[0-9a-f]{64}$/.test(job.capture.sha256), 'when it was captured, with the zone, and its sha-256')
    const savedMessage = job.resultList[0].message
    const filePath = savedMessage.replace(/^Saved as /, '')
    check(savedMessage.startsWith('Saved as ') && fs.existsSync(filePath), `the file is there: ${path.basename(filePath)}`)
    const html = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : ''
    check(html.length === job.capture.sizeByte || Buffer.byteLength(html) === job.capture.sizeByte, `its size is the size said (${Buffer.byteLength(html)} bytes)`)
    check(html.includes('made by a script of the page'), 'what a script of the page made is in it')
    check(/src="?data:image\/png;base64,/.test(html), 'the picture of the other site is inside the file')
    check(html.includes('text-decoration:underline') || html.includes('text-decoration: underline'), 'the stylesheet of the other site is inside the file')
    check(html.includes('the words of the frame of site B'), 'the content of the frame of the other site is inside the file')
    check(!html.includes(`http://127.0.0.1:${sites.portB}/late.png"`) && (html.match(/data:image\/png;base64,/g) || []).length >= 1, 'the picture that loads on scroll')
    check(!/<script[^>]*>[^<]*IntersectionObserver/.test(html), 'the scripts of the page are left out')
    check(html.includes(`url: http://127.0.0.1:${sites.portA}/page`), 'the file says where it came from')
    const lateMatch = html.match(/<img[^>]*id="?late"?[^>]*>/)
    console.log(`  the late picture in the file: ${lateMatch ? lateMatch[0].slice(0, 160) : 'not found'}`)

    console.log('== again, the same page (the bundles are there already)')
    const again = await call('captureStart', {
      tabList: [{ tabSourceId: tab.id, url: tab.url, title: tab.title, favIconUrl: '' }],
      destinationIdList: ['download'], cloudTab: { mode: 'none', tabId: '', windowId: null, tagIdList: [] }, isTabClosed: false
    })
    const againJob = (await call('jobWait', { jobIdList: [again.data.jobList[0].jobId] })).data.jobList[0]
    check(againJob.state === 'done', `a second capture of the same page is done (${againJob.errorText})`)

    console.log('== a page of the browser itself')
    const closed = await call('captureStart', {
      tabList: [{ tabSourceId: (await extensionPage.evaluate(async () => (await chrome.tabs.getCurrent()).id)), url: browser.extensionUrl('popup/build/index.html'), title: 'x', favIconUrl: '' }],
      destinationIdList: ['download'], cloudTab: { mode: 'none', tabId: '', windowId: null, tagIdList: [] }, isTabClosed: true
    })
    const closedJob = (await call('jobWait', { jobIdList: [closed.data.jobList[0].jobId] })).data.jobList[0]
    check(closedJob.state === 'failed' && closedJob.errorText.includes('closed to extensions') && closedJob.isTabClosedDone === false, `said, and its tab is not closed: ${closedJob.errorText}`)

    console.log('== turned off')
    const off = await send({ action: 'pluginEnableSet', pluginId: 'page-capture', isEnabled: false })
    check(off.code === 0 && off.data.plugin.isStarted === false, 'turned off')
    check((await call('stateGet')).code === -4, 'and answers no call')
  } finally {
    clearTimeout(watchdog)
    await browser.close()
    sites.stop()
  }
  console.log(failCount === 0 ? '\nall passed' : `\n${failCount} FAILED`)
  process.exit(failCount === 0 ? 0 : 1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
