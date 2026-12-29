// The Page Extract plugin, background part: START READING HERE. It registers the plugin at the
// plugin host (/background/plugin-host.js, /doc/plugin.md), opens the page of the plugin, and asks
// the tab cloud for that page.
//
//   the page   = the workbench of /extract (the same one the web shows), built into
//                build/page/ and opened as a page of the extension. It keeps no sign-in of its
//                own: every api of the cloud it asks goes through cloudApi here, with the sign-in
//                the popup made (CloudSession.ts)
//   a tab      = extracted by opening the page at the place tab:{id}: the page asks the plugin
//                Page Capture for its capture, then runs the recipes of its extract task
//
// Nothing of a page is read here: the capture is Page Capture's, the reading is the page's own
// (/extract/core). The design: /doc/page_extract.md.

import { CloudSession } from '../../../popup/src/remote/CloudSession'
import { remoteCodeAuth } from '../../../popup/src/remote/RemoteApi'
import { STORAGE_ENDPOINT, STORAGE_SESSION } from '../../../popup/src/remote/RemoteSessionStorage'
import { METHOD, PAGE_PATH, PLUGIN_ID, PORTAL_NAME, type CloudState, type PluginAnswer } from '../shared/ExtractType'
import type { PluginHost } from './PluginHost'

const menuIdExtract = 'extract'
const commandExtract = 'page_extract'

let host: PluginHost | null = null
// the cloud of the account, found once and kept while the sign-in stays as it is
let cloudPromise: Promise<{ cloud: CloudSession, code: number, message: string }> | null = null

function answer<T>(code: number, message = '', data?: T): PluginAnswer<T> {
  return data === undefined ? { code, message } : { code, message, data }
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

// signed in or out in the popup, or another address set there: the cloud is found again
chrome.storage?.onChanged?.addListener((changes, area) => {
  if (area !== 'local') return
  if (STORAGE_ENDPOINT in changes) cloudPromise = null
  const session = changes[STORAGE_SESSION]
  // a token renewed is the same sign-in; another account, or none, is not
  if (session && (session.newValue as { userName?: string, refreshToken?: string } | undefined)?.userName !== (session.oldValue as { userName?: string } | undefined)?.userName) cloudPromise = null
  if (session && !(session.newValue as { refreshToken?: string } | undefined)?.refreshToken) cloudPromise = null
})

// the cloud ready to be asked: one account has one, made the first time it is needed. asked once
// for the calls that come together (a page reads several lists at once)
function cloudReady() {
  if (!cloudPromise) {
    const made = (async () => {
      const cloud = await CloudSession.load()
      const ensured = await cloud.cloudEnsure()
      return { cloud, code: ensured.code, message: ensured.message ?? '' }
    })()
    cloudPromise = made
    void made.then((held) => {
      // not ready: asked again by the next call (signed in meanwhile, the cloud reached again)
      if (held.code !== 0 && cloudPromise === made) cloudPromise = null
    }, () => {
      if (cloudPromise === made) cloudPromise = null
    })
  }
  return cloudPromise
}

async function cloudState(): Promise<PluginAnswer<CloudState>> {
  const cloud = await CloudSession.load()
  const token = await cloud.tokenEnsure()
  const base = { userName: '', endpointUrl: cloud.endpointUrl, message: token.message ?? '' }
  if (token.code === 0) return answer(0, '', { ...base, isReady: true, reason: '', userName: cloud.isAuthNone ? '' : cloud.session.userName, message: '' })
  if (token.code === remoteCodeAuth) return answer(0, '', { ...base, isReady: false, reason: 'signedOut' })
  return answer(0, '', { ...base, isReady: false, reason: 'down' })
}

async function cloudApi(api: string, params: Record<string, unknown>): Promise<PluginAnswer<unknown>> {
  if (!api) return answer(-1, 'Name the api')
  const held = await cloudReady()
  if (held.code !== 0) return answer(held.code, held.message)
  const result = await held.cloud.api(api, params)
  // a session the cloud no longer takes: the next call finds it again
  if (result.code === remoteCodeAuth) cloudPromise = null
  return answer(result.code, result.message ?? '', result.data)
}

// the page of the plugin opened in a browser tab, beside the tab it is to extract
async function pageOpen(params: { tabId?: unknown, at?: unknown }, tabGiven?: chrome.tabs.Tab): Promise<PluginAnswer<unknown>> {
  const isBuilt = await fetch(chrome.runtime.getURL(PAGE_PATH), { method: 'HEAD' }).then((response) => response.ok, () => false)
  if (!isBuilt) return answer(-3, 'This build of Tab Utils holds no page of Page Extract: it was built where react-doc is not found (plugin/page-extract/build.mjs)', { reason: 'pageMissing' })
  let tab = tabGiven ?? null
  if (!tab && Number.isInteger(params.tabId)) tab = await chrome.tabs.get(params.tabId as number).catch(() => null)
  if (tab && !/^https?:/i.test(tab.url ?? '')) return answer(-8, 'Only a page of the web is extracted: this tab shows a page of the browser itself', { reason: 'notWeb' })
  const at = tab?.id !== undefined ? `tab:${tab.id}` : typeof params.at === 'string' ? params.at : ''
  const url = chrome.runtime.getURL(`${PAGE_PATH}?portal=${PORTAL_NAME}${at ? `&at=${encodeURIComponent(at)}` : ''}`)
  const made = await chrome.tabs.create(tab ? { url, index: tab.index + 1, windowId: tab.windowId, openerTabId: tab.id } : { url })
  return answer(0, '', { tabId: made.id ?? null })
}

async function tabActiveGet() {
  return (await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []))[0]
}

async function onMessage(method: string, params: Record<string, unknown>): Promise<PluginAnswer<unknown>> {
  try {
    if (method === METHOD.cloudState) return await cloudState()
    if (method === METHOD.cloudApi) return await cloudApi(String(params.api ?? ''), (params.params ?? {}) as Record<string, unknown>)
    if (method === METHOD.pageOpen) return await pageOpen(params)
    return answer(-1, `Page Extract answers no call named ${method}`)
  } catch (error) {
    return answer(-1, errorText(error))
  }
}

async function tabExtract(tab?: chrome.tabs.Tab) {
  const tabNow = tab?.id !== undefined ? tab : await tabActiveGet()
  if (!tabNow) return
  const result = await pageOpen({}, tabNow)
  if (result.code !== 0) console.warn(`Page Extract: ${result.message}`)
}

globalThis.TabUtilsPlugin?.register({
  id: PLUGIN_ID,
  name: 'Extract as Markdown',
  says: 'Finds the content of a page and writes it as Markdown or MDX: a chat of a chat site as its messages. A recipe says where the content is; an assistant writes or mends a recipe when none fits. Recipes and results are kept in the tab cloud.',
  // on from the start: it asks the browser for nothing, so nobody has to find a switch first
  isEnabledDefault: true,
  // nothing of its own: the page is captured by Page Capture, with what that plugin was granted
  permission: { permissions: [], origins: [] },
  menuList: [{ id: menuIdExtract, title: 'Extract as Markdown', contexts: ['page', 'action'] }],
  commandList: [commandExtract],
  async start(hostGiven) {
    host = hostGiven
    cloudPromise = null
  },
  async stop() {
    host = null
    cloudPromise = null
  },
  onMessage,
  async onMenu(menuId, _info, tab) {
    if (menuId === menuIdExtract) await tabExtract(tab)
  },
  async onCommand(command, tab) {
    if (command === commandExtract) await tabExtract(tab)
  }
})

// the host handed to the plugin is kept for what it may tell later (nothing yet)
export const hostGet = () => host
