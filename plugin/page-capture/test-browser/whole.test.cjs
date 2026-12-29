// Pages that draw only the part of a long list on the screen (site-long.cjs), captured whole: every
// part is in the file once and in its order, the page is given back as it was, and a page that is
// all there is not scrolled.
//
//   pnpm test:whole          (at the project root: builds the test package, then runs this)
const fs = require('node:fs')
const { pathToFileURL } = require('node:url')
const { siteLongStart } = require('./site-long.cjs')
const { browserStart } = require('./browser.cjs')

let failCount = 0
const cloudNone = { mode: 'none', tabId: '', windowId: null, tagIdList: [] }

// one browser, one list of checks: they run beside each other, a line of each is said at its end
async function browserRun(name, work) {
  const lineList = [`== ${name}`]
  const check = (isOk, text) => {
    lineList.push(`  [${isOk ? 'pass' : 'FAIL'}] ${text}`)
    if (!isOk) failCount += 1
  }
  const browser = await browserStart()
  try {
    const extensionPage = await browser.context.newPage()
    await extensionPage.goto(browser.extensionUrl('popup/build/index.html?view=page'))
    const send = (message) => extensionPage.evaluate((given) => chrome.runtime.sendMessage(given), message)
    const call = (method, params = {}) => send({ action: 'pluginCall', pluginId: 'page-capture', method, params })
    await send({ action: 'pluginEnableSet', pluginId: 'page-capture', isEnabled: true })
    const pageOpen = async (url) => {
      const page = await browser.context.newPage()
      page.errorList = []
      page.on('pageerror', (error) => page.errorList.push(error.message))
      await page.goto(url)
      await page.waitForTimeout(600)
      return page
    }
    const capture = async (url) => {
      const tab = await extensionPage.evaluate(async (given) => (await chrome.tabs.query({ url: `${given}*` }))[0], url)
      const timeStart = Date.now()
      const started = await call('captureStart', {
        tabList: [{ tabSourceId: tab.id, url: tab.url, title: tab.title, favIconUrl: '' }], destinationIdList: ['download'], cloudTab: cloudNone, isTabClosed: false
      })
      const job = (await call('jobWait', { jobIdList: [started.data.jobList[0].jobId] })).data.jobList[0]
      const filePath = (job.resultList[0]?.message ?? '').replace(/^Saved as /, '')
      const html = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : ''
      lineList.push(`  the job ended ${job.state} in ${Date.now() - timeStart} ms: ${job.errorText || job.pageText || 'nothing said of the page'}`)
      return { job, html, filePath, tabId: tab.id }
    }
    await work({ browser, check, call, pageOpen, capture, extensionPage })
  } catch (error) {
    check(false, `it ran to its end: ${error.stack}`)
  } finally {
    await browser.close()
  }
  console.log(lineList.join('\n'))
}

// the numbers said by "word N." in the file, in their order
const numberListOf = (html, word) => [...html.matchAll(new RegExp(`${word} (\\d+)\\.`, 'g'))].map((match) => Number(match[1]))
const isWholeOrder = (list, count) => list.length === count && list.every((value, index) => value === index)

async function main() {
  const site = await siteLongStart()
  const watchdog = setTimeout(() => {
    console.log('\nWATCHDOG: the test did not end in time')
    process.exit(2)
  }, Number(process.env.E2E_TIMEOUT_MS || 90000))
  await Promise.all([
    browserRun('a long chat', async ({ check, pageOpen, capture, browser }) => {
      const page = await pageOpen(site.url('/chat'))
      await page.bringToFront()
      // its heights are known only once its last turns are drawn: to the end of what it knows then
      for (let count = 0; count < 4; count += 1) {
        await page.evaluate(() => { const thread = document.querySelector('.thread'); thread.scrollTop = thread.scrollHeight })
        await page.waitForTimeout(150)
      }
      const before = await page.evaluate(() => window.stateGet())
      const { job, html, filePath } = await capture(site.url('/chat'))
      check(job.state === 'done' && job.isPagePartly === false && job.pageText.includes(`${site.turnCount} parts`), `said to be whole: ${job.pageText}`)
      check(isWholeOrder(numberListOf(html, 'question'), site.turnCount), `each of the ${site.turnCount} turns is in the file once, in order (${numberListOf(html, 'question').length})`)
      const lineWanted = Array.from({ length: site.turnCount }, (_, index) => 2 + (index * 7) % 23).reduce((sum, count) => sum + count, 0)
      check((html.match(/answer \d+ line \d+\./g) ?? []).length === lineWanted, `and the answers with every line (${(html.match(/answer \d+ line \d+\./g) ?? []).length} of ${lineWanted})`)
      check((html.match(/shadowrootmode/g) ?? []).length === site.turnCount, 'each answer in the closed shadow root it was drawn in')
      check(html.includes('answer 0 line 0') && (html.match(/alt="?picture \d+/g) ?? []).length === Math.ceil(site.turnCount / 10) && !/src="?blob:/.test(html), 'the pictures that lived only in the page are in the file')
      await page.waitForTimeout(500)
      const after = await page.evaluate(() => window.stateGet())
      check(after.childCount === before.childCount && after.columnClass === before.columnClass && after.roomStyle.startsWith('height:') && !after.roomStyle.includes('important') && !after.columnStyle.includes('hidden'), `the page is as it was (${after.roomStyle} | ${after.columnStyle})`)
      check(Math.abs(after.scrollHeight - after.scrollTop - 690) < 5, `the reader is at its end again (${after.scrollTop} of ${after.scrollHeight})`)
      check(page.errorList.length === 0, `no error in the page ${page.errorList.join(' | ')}`)
      // the file itself, opened: it scrolls through all of it
      const saved = await browser.context.newPage()
      // the browser of a test keeps a download under a name without its ending
      fs.copyFileSync(filePath, `${filePath}.html`)
      await saved.goto(pathToFileURL(`${filePath}.html`).href)
      const shown = await saved.evaluate(() => {
        const thread = document.querySelector('.thread')
        const spanList = [...document.querySelectorAll('[data-turn-key]')].map((turn) => turn.getBoundingClientRect())
        return {
          count: spanList.length,
          isOver: spanList.some((span, index) => index > 0 && span.top < spanList[index - 1].bottom - 1),
          gapMax: Math.max(...spanList.map((span, index) => (index > 0 ? span.top - spanList[index - 1].bottom : 0))),
          left: thread.scrollHeight - (spanList.at(-1).bottom - thread.getBoundingClientRect().top + thread.scrollTop)
        }
      })
      check(shown.count === site.turnCount && !shown.isOver && shown.gapMax <= 13 && shown.left < 40, `opened, its turns stand under one another with nothing blank between or after (${JSON.stringify(shown)})`)
      if (process.env.SHOT_DIR) {
        fs.mkdirSync(process.env.SHOT_DIR, { recursive: true })
        await saved.screenshot({ path: `${process.env.SHOT_DIR}/saved-start.png` })
        await saved.evaluate(() => { document.querySelector('.thread').scrollTop = 1e9 })
        await saved.screenshot({ path: `${process.env.SHOT_DIR}/saved-end.png` })
      }
    }),
    browserRun('a long chat whose tab is not the one shown, and the step turned off', async ({ check, pageOpen, capture, call, extensionPage }) => {
      const page = await pageOpen(site.url('/chat'))
      await page.evaluate(() => { document.querySelector('.thread').scrollTop = 3000 })
      await page.waitForTimeout(500)
      const before = await page.evaluate(() => window.stateGet())
      await extensionPage.bringToFront()
      const { job, html, tabId } = await capture(site.url('/chat'))
      check(job.state === 'done' && isWholeOrder(numberListOf(html, 'question'), site.turnCount), `its tab is shown while it is read: whole (${numberListOf(html, 'question').length} turns)`)
      const isShown = await extensionPage.evaluate(async (id) => (await chrome.tabs.get(id)).active, tabId)
      check(isShown === false, 'and the tab that was shown is shown again')
      await page.waitForTimeout(300)
      const after = await page.evaluate(() => window.stateGet())
      check(after.first === 0 && after.middle?.key === before.middle?.key && Math.abs(after.middle.top - before.middle.top) <= 2, `the reader sees the same turn at the same place, older ones came before it (${JSON.stringify(before.middle)}, ${JSON.stringify(after.middle)})`)
      const config = (await call('stateGet')).data.config
      await call('configSet', { patch: { engineOption: { ...config.engineOption, isWholeRead: false } } })
      const partly = await capture(site.url('/chat'))
      check(partly.job.state === 'done' && partly.job.pageText === '' && numberListOf(partly.html, 'question').length < 10, `turned off, the file holds what the page draws (${numberListOf(partly.html, 'question').length} turns)`)
    }),
    browserRun('rows at places of their own', async ({ check, pageOpen, capture }) => {
      await (await pageOpen(site.url('/rows'))).bringToFront()
      const { job, html } = await capture(site.url('/rows'))
      check(job.state === 'done' && isWholeOrder(numberListOf(html, 'row'), 300), `all 300 rows, in order (${numberListOf(html, 'row').length})`)
    }),
    browserRun('entries between two paddings, in the scroll of the document; a page that is all there', async ({ check, pageOpen, capture }) => {
      const feed = await pageOpen(site.url('/spacers'))
      await feed.bringToFront()
      const { job, html } = await capture(site.url('/spacers'))
      check(job.state === 'done' && isWholeOrder(numberListOf(html, 'entry'), 120), `all 120 entries, in order (${numberListOf(html, 'entry').length})`)
      check(!/padding-(top|bottom): ?\d{3,}px/.test(html), 'the room kept for the others is not in the file')
      const plain = await pageOpen(site.url('/plain'))
      await plain.bringToFront()
      const whole = await capture(site.url('/plain'))
      check(whole.job.state === 'done' && whole.job.pageText === '' && isWholeOrder(numberListOf(whole.html, 'paragraph'), 200), 'a page that is all there: nothing is said of it')
      // the engine tells the page of a scroll that did not happen: what counts is where the page was
      check((await plain.evaluate(() => window.scrollList.every((top) => top === 0))), 'and it is not scrolled')
    })
  ])
  clearTimeout(watchdog)
  site.stop()
  console.log(failCount === 0 ? '\nall passed' : `\n${failCount} FAILED`)
  process.exit(failCount === 0 ? 0 : 1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
