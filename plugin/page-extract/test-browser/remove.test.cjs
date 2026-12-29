// Removing in the workbench of Page Extract, in a real browser against the tab cloud of this machine
// (backend_aws/local_serve.py --seed, in memory): a page, a recipe, a result, an extract task, by the bin
// of a row, several ticked together, from the page of the thing, a kind whole; what goes with a thing.
//
//   node plugin/page-extract/test-browser/remove.test.cjs     (after pnpm package:test)
//   SHOT_DIR=dir             screenshots of each step are written there (looked at, not compared)
const fs = require('node:fs')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { pathToFileURL } = require('node:url')
const { browserStart, projectDir } = require('../../page-capture/test-browser/browser.cjs')

const shotDir = process.env.SHOT_DIR || ''
if (shotDir) fs.mkdirSync(shotDir, { recursive: true })
const cloudPort = 45397
let failCount = 0
function check(isOk, text) {
  console.log(`  [${isOk ? 'pass' : 'FAIL'}] ${text}`)
  if (!isOk) failCount += 1
}

async function api(name, params = {}) {
  const answer = await fetch(`http://127.0.0.1:${cloudPort}/api/call`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ target: { templateName: 'tab-utils' }, api: name, params })
  })
  const said = await answer.json()
  if (said.code !== 0) throw new Error(`${name}: ${said.message}`)
  return said.data
}

async function main() {
  const { fixtureRecipe } = await import(pathToFileURL(path.join(projectDir, 'extract/test/fixture.mjs')).href)
  const cloud = spawn('python3', ['local_serve.py', '--port', String(cloudPort), '--seed'], { cwd: path.join(projectDir, 'backend_aws'), stdio: 'ignore' })
  const browser = await browserStart({ viewport: { width: 1300, height: 900 }, deviceScaleFactor: 1 })
  const errorList = []
  try {
    for (let index = 0; index < 80; index += 1) {
      try { if ((await fetch(`http://127.0.0.1:${cloudPort}/status`)).ok) break } catch { /* not up yet */ }
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    // the seed: three pages, one of them of the task Example Chat with a draft recipe. results are added
    const task = (await api('targetList')).targetList[0]
    const page = (await api('captureList')).captureList.find((one) => one.title.startsWith('Tide tables'))
    const recipe = (await api('recipeList')).recipeList[0]
    for (const name of ['Second', 'Third']) await api('recipeCreate', { targetId: task.targetId, name, content: fixtureRecipe(), by: 'person', zoneMin: 540 })
    const keep = (title, more) => api('extractKeep', { content: { kind: 'chat', title, messageList: [{ role: 'user', format: 'text', text: title }] }, by: 'recipe', title, isCheckPassed: true, zoneMin: 540, ...more })
    await keep('Result one', { captureId: page.captureId, recipeId: recipe.recipeId, recipeVersion: 1 })
    await keep('Result two', { captureId: page.captureId, recipeId: recipe.recipeId, recipeVersion: 1 })
    const counts = async () => {
      const [captures, targets, recipes, extracts] = await Promise.all([api('captureList'), api('targetList'), api('recipeList'), api('extractList')])
      return [captures.captureList.length, targets.targetList.length, recipes.recipeList.length, extracts.extractList.length].join(' ')
    }

    const work = await browser.context.newPage()
    work.on('pageerror', (error) => errorList.push(error.message))
    await work.goto(browser.extensionUrl('popup/build/index.html'))
    await work.evaluate((url) => chrome.storage.local.set({ remote_cloud_endpoint_url: url }), `http://127.0.0.1:${cloudPort}`)
    await work.goto(browser.extensionUrl('plugin/page-extract/build/page/index.html?portal=extract'))
    const shot = (name) => (shotDir ? work.screenshot({ path: path.join(shotDir, `${name}.png`) }) : Promise.resolve())
    const side = (name) => work.locator('.desk-kit-side, [aria-label="The places of the workbench"]').getByText(name, { exact: true }).first().click()
    const dialog = work.getByRole('dialog')
    // the button of the dialog pressed, and the dialog gone with it
    const dialogDo = async (name) => {
      await dialog.getByRole('button', { name, exact: true }).click()
      await dialog.waitFor({ state: 'detached', timeout: 15000 })
    }

    console.log('== the overview: what is kept, Edit on from the start')
    await work.getByText('What is kept').waitFor({ timeout: 30000 })
    await work.waitForTimeout(500)
    check(await work.getByRole('button', { name: 'Edit' }).first().getAttribute('aria-pressed') === 'true', 'Edit is on')
    check(await work.getByRole('button', { name: 'Remove all…' }).count() === 4, 'each kind can be removed whole')
    await shot('1-overview')

    console.log('== the page of an extract task: its recipes, pages and results')
    await side('Example Chat')
    await work.locator('h1', { hasText: 'Example Chat' }).waitFor()
    check(await work.getByRole('button', { name: /^Remove “/ }).count() === 6, 'a bin on every row: three recipes, a page, two results')
    await shot('2-task')
    await work.getByRole('button', { name: 'Remove “Third”…' }).click()
    check((await dialog.innerText()).includes('cannot be brought back'), 'the dialog says it is for good')
    await dialogDo('Remove')
    check(await counts() === '3 1 2 2', 'a recipe removed by its bin')
    await work.getByRole('checkbox', { name: 'Tick the result “Result one”' }).check()
    await work.getByRole('checkbox', { name: 'Tick the result “Result two”' }).check()
    await shot('3-ticked')
    await work.getByRole('button', { name: 'Remove 2…' }).click()
    await dialog.waitFor()
    await shot('4-dialog-two')
    await dialogDo('Remove all 2')
    check(await counts() === '3 1 2 0', 'two results ticked and removed together')

    console.log('== a page of its own: removed with what was found on it, or without')
    await keep('Result three', { captureId: page.captureId, by: 'person' })
    await side('Single HTML')
    await work.getByRole('button', { name: 'Read your cloud again' }).click()
    await work.waitForTimeout(700)
    await work.getByText('An article read once').click()
    await work.locator('h1', { hasText: 'An article read once' }).waitFor()
    await work.getByRole('button', { name: 'Remove…', exact: true }).click()
    await dialogDo('Remove')
    await work.locator('h1', { hasText: 'Single HTML' }).waitFor()
    check(await counts() === '2 1 2 1', 'removed from its own page, which goes back to the list')

    console.log('== an extract task with everything of it')
    await side('Extract tasks')
    await work.getByRole('button', { name: 'Remove “Example Chat”…' }).click()
    await dialog.waitFor()
    const said = await dialog.innerText()
    check(said.includes('2 recipes under it go with it') && said.includes('Also remove its 1 single HTML file') && said.includes('Also remove the 1 result of it'), 'the dialog says what goes with it and asks about the rest')
    await dialog.getByRole('checkbox').nth(0).check()
    await dialog.getByRole('checkbox').nth(1).check()
    await shot('5-dialog-task')
    await dialogDo('Remove all 5')
    check(await counts() === '1 0 0 0', 'the task, its recipes, its page and its result are gone')

    console.log('== with Edit off, and a kind whole')
    await side('Single HTML')
    await work.getByRole('button', { name: 'View', exact: true }).click()
    check(await work.getByRole('button', { name: /^Remove “/ }).first().isDisabled(), 'with Edit off the bin stays, greyed')
    await shot('6-view')
    await work.getByRole('button', { name: 'Edit', exact: true }).click()
    await side('Overview')
    await work.getByRole('button', { name: 'Remove all…' }).first().click()
    await dialogDo('Remove')
    check(await counts() === '0 0 0 0', 'every single HTML file removed from the overview')
    await shot('7-empty')
    check(errorList.length === 0, `no error in the page${errorList.length ? `: ${errorList.slice(0, 3).join(' | ')}` : ''}`)
  } finally {
    await browser.close().catch(() => undefined)
    cloud.kill()
  }
  console.log(failCount ? `\n${failCount} FAILED` : '\nall passed')
  process.exit(failCount ? 1 : 0)
}

main().catch((error) => { console.error(error); process.exit(1) })
