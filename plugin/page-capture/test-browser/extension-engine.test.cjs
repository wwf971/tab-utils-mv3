// The engine "the SingleFile extension installed in the browser", end to end: both extensions in
// one browser, Tab Utils approved once on the page SingleFile opens, a page captured through
// SingleFile's external capture API and downloaded.
//
//   SINGLEFILE_EXTENSION_DIR=/path/to/SingleFile-MV3 node plugin/page-capture/test-browser/extension-engine.test.cjs
//
// SINGLEFILE_EXTENSION_DIR: a checkout of https://github.com/gildas-lormeau/SingleFile-MV3 (it is
// loaded as it is: its built files are in the repository). Needs the test package (pnpm package:test).
const fs = require('node:fs')
const { sitesStart } = require('./site.cjs')
const { siteLongStart } = require('./site-long.cjs')
const { browserStart } = require('./browser.cjs')

const singleFileDir = process.env.SINGLEFILE_EXTENSION_DIR
if (!singleFileDir || !fs.existsSync(`${singleFileDir}/manifest.json`)) {
  console.log('SINGLEFILE_EXTENSION_DIR names no checkout of SingleFile-MV3: nothing is checked')
  process.exit(0)
}

let failCount = 0
function check(isOk, text) {
  console.log(`  [${isOk ? 'pass' : 'FAIL'}] ${text}`)
  if (!isOk) failCount += 1
}

async function main() {
  const sites = await sitesStart()
  const siteLong = await siteLongStart()
  const browser = await browserStart({ extensionDirList: [singleFileDir] })
  const watchdog = setTimeout(async () => {
    console.log('\nWATCHDOG: the test did not end in time')
    await browser.close().catch(() => undefined)
    process.exit(2)
  }, Number(process.env.E2E_TIMEOUT_MS || 120000))
  try {
    const extensionPage = await browser.context.newPage()
    await extensionPage.goto(browser.extensionUrl('popup/build/index.html?view=page'))
    const send = (message) => extensionPage.evaluate((given) => chrome.runtime.sendMessage(given), message)
    const call = (method, params = {}) => send({ action: 'pluginCall', pluginId: 'page-capture', method, params })

    // the other extension of the browser is SingleFile: its id is of this load, not of a store
    let singleFileWorker = browser.context.serviceWorkers().find((one) => !one.url().includes(browser.extensionId))
    if (!singleFileWorker) singleFileWorker = await browser.context.waitForEvent('serviceworker', { predicate: (one) => !one.url().includes(browser.extensionId), timeout: 20000 })
    const singleFileId = new URL(singleFileWorker.url()).host

    console.log('== the engine chosen')
    await send({ action: 'pluginEnableSet', pluginId: 'page-capture', isEnabled: true })
    const set = await call('configSet', { patch: { engineId: 'single-file-extension', singleFileExtensionId: singleFileId } })
    check(set.code === 0 && set.data.config.engineId === 'single-file-extension', 'the installed SingleFile extension is the engine')

    console.log('== a page captured through SingleFile')
    const page = await browser.context.newPage()
    await page.goto(`http://127.0.0.1:${sites.portA}/page`)
    await page.waitForLoadState('load')
    const tab = await extensionPage.evaluate(async (url) => (await chrome.tabs.query({ url: `${url}*` }))[0], `http://127.0.0.1:${sites.portA}/`)
    // the first ask: SingleFile opens its options page, where the reader approves the asker
    const approvalPagePromise = browser.context.waitForEvent('page', { predicate: (one) => one.url().includes('externalCaptureRequestId'), timeout: 30000 })
    const started = await call('captureStart', {
      tabList: [{ tabSourceId: tab.id, url: tab.url, title: tab.title, favIconUrl: '' }],
      destinationIdList: ['download'], cloudTab: { mode: 'none', tabId: '', windowId: null, tagIdList: [] }, isTabClosed: false
    })
    check(started.code === 0, `a job started (${started.message ?? ''})`)
    const approvalPage = await approvalPagePromise
    await approvalPage.locator('#externalCaptureApproveButton').click({ timeout: 15000 })
    check(true, 'Tab Utils is approved on the page SingleFile opened')
    const job = (await call('jobWait', { jobIdList: [started.data.jobList[0].jobId] })).data.jobList[0]
    console.log(`  the job ended ${job.state}: ${job.errorText || job.resultList.map((one) => one.message).join('; ')}`)
    check(job.state === 'done' && job.capture.engine === 'single-file-extension', 'the job is done, captured by the SingleFile extension')
    const filePath = (job.resultList[0]?.message ?? '').replace(/^Saved as /, '')
    const html = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : ''
    check(html.includes('made by a script of the page') && /data:image\/png;base64,/.test(html) && html.includes('the words of the frame of site B'), 'the file holds the page, its picture and its frame')

    console.log('== again: no question a second time')
    const again = await call('captureStart', {
      tabList: [{ tabSourceId: tab.id, url: tab.url, title: tab.title, favIconUrl: '' }],
      destinationIdList: ['download'], cloudTab: { mode: 'none', tabId: '', windowId: null, tagIdList: [] }, isTabClosed: false
    })
    const againJob = (await call('jobWait', { jobIdList: [again.data.jobList[0].jobId] })).data.jobList[0]
    check(againJob.state === 'done', `a second capture is done (${againJob.errorText})`)

    console.log('== a long chat: read to its end before this engine too')
    const chat = await browser.context.newPage()
    await chat.goto(siteLong.url('/chat'))
    await chat.waitForTimeout(600)
    const chatTab = await extensionPage.evaluate(async (url) => (await chrome.tabs.query({ url: `${url}*` }))[0], siteLong.url('/chat'))
    const long = await call('captureStart', {
      tabList: [{ tabSourceId: chatTab.id, url: chatTab.url, title: chatTab.title, favIconUrl: '' }],
      destinationIdList: ['download'], cloudTab: { mode: 'none', tabId: '', windowId: null, tagIdList: [] }, isTabClosed: false
    })
    const longJob = (await call('jobWait', { jobIdList: [long.data.jobList[0].jobId] })).data.jobList[0]
    const longPath = (longJob.resultList[0]?.message ?? '').replace(/^Saved as /, '')
    const longHtml = fs.existsSync(longPath) ? fs.readFileSync(longPath, 'utf8') : ''
    const turnList = [...longHtml.matchAll(/question (\d+)\./g)].map((match) => Number(match[1]))
    check(longJob.state === 'done' && turnList.length === siteLong.turnCount && turnList.every((value, index) => value === index), `each of its ${siteLong.turnCount} turns is in the file once, in order (${turnList.length}; ${longJob.errorText || longJob.pageText})`)

    console.log('== an extension that is not there')
    await call('configSet', { patch: { singleFileExtensionId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' } })
    const missing = await call('captureStart', {
      tabList: [{ tabSourceId: tab.id, url: tab.url, title: tab.title, favIconUrl: '' }],
      destinationIdList: ['download'], cloudTab: { mode: 'none', tabId: '', windowId: null, tagIdList: [] }, isTabClosed: false
    })
    const missingJob = (await call('jobWait', { jobIdList: [missing.data.jobList[0].jobId] })).data.jobList[0]
    check(missingJob.state === 'failed' && missingJob.errorText.includes('not installed'), `said: ${missingJob.errorText}`)
  } finally {
    clearTimeout(watchdog)
    await browser.close()
    sites.stop()
    siteLong.stop()
  }
  console.log(failCount === 0 ? '\nall passed' : `\n${failCount} FAILED`)
  process.exit(failCount === 0 ? 0 : 1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
