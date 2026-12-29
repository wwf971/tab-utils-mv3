// A Chromium with the test package of the extension loaded, and the few things a test asks of it.
//
// The test package is .extension-build/chrome-test (pnpm package:test at the project root): the
// package of Chrome with what the plugins need granted from the start, because a browser driven by
// a test cannot answer the question the browser asks when a plugin is turned on. playwright is
// found as any package is (it is not a dependency of this project: install it where this runs).
const { chromium } = require('playwright')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const projectDir = path.resolve(__dirname, '../../..')
const extensionDir = process.env.EXTENSION_DIR || path.join(projectDir, '.extension-build/chrome-test')
if (!fs.existsSync(path.join(extensionDir, 'manifest.json'))) {
  throw new Error(`no test package at ${extensionDir}: run pnpm package:test at the project root first`)
}

async function browserStart(options = {}) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tab-utils-e2e-'))
  const downloadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tab-utils-e2e-dl-'))
  const extensionList = [extensionDir, ...(options.extensionDirList ?? [])]
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    args: [
      '--headless=new',
      `--disable-extensions-except=${extensionList.join(',')}`,
      `--load-extension=${extensionList.join(',')}`
    ],
    viewport: options.viewport ?? { width: 1200, height: 800 },
    deviceScaleFactor: options.deviceScaleFactor ?? 1,
    acceptDownloads: true,
    downloadsPath: downloadDir
  })
  let worker = context.serviceWorkers().find((one) => one.url().endsWith('/background.js'))
  if (!worker) worker = await context.waitForEvent('serviceworker', { predicate: (one) => one.url().endsWith('/background.js'), timeout: 20000 })
  const extensionId = new URL(worker.url()).host
  return {
    context, extensionId, downloadDir, userDataDir, worker,
    extensionUrl: (rest) => `chrome-extension://${extensionId}/${rest}`,
    async close() {
      await context.close()
      fs.rmSync(userDataDir, { recursive: true, force: true })
    }
  }
}

module.exports = { browserStart, projectDir }
