// The bundled engine, background part: single-file-core runs in the page (the bundles of
// ../../content/single-file-core); this part gives the page those bundles when a capture is asked,
// reads for it what a page's script is not let read, and takes the page back as one html file.
//
// NOTHING OF THE ENGINE IS IMPORTED HERE. What this file knows of it:
//   - the files of its bundles (build.mjs writes them, and build-info.json says its version)
//   - its messages, whose method starts with "singlefile.": passed on as the SingleFile extension
//     passes them (a frame's content to the top frame; timers of the scroll through a page)
// An update of the engine is a new version in package.json and a build; this file changes only
// if the engine speaks new messages.

import type { CaptureConfig, CaptureJobTab, EngineState } from '../../shared/CaptureType'
import { ENGINE_ID_BUNDLED, singleFileOptionOf } from '../../shared/CaptureDefault'
import {
  FETCH_CHUNK_BYTE,
  FLAG_FRAMES,
  FLAG_HOOKS,
  FLAG_MAIN,
  MESSAGE_FRAME_FETCH,
  MESSAGE_START,
  PORT_PREFIX,
  bytesToBase64
} from '../../content/single-file-core/content-protocol'
import { tabReady } from '../tabReady'
import { pageClosedWhy, type CaptureContent, type CaptureEngine } from './CaptureEngine'

const buildDir = 'plugin/page-capture/build/'
const fileFrames = `${buildDir}engine-single-file-core/content-frames.js`
const fileHooks = `${buildDir}engine-single-file-core/content-hooks.js`
const fileMain = `${buildDir}engine-single-file-core/content-main.js`
const fileBuildInfo = `${buildDir}build-info.json`
const hookScriptId = 'page-capture-hooks'
const captureTimeoutMs = 10 * 60 * 1000
const contentType = 'text/html'

interface PendingCapture {
  resolve: (content: { chunkList: string[], title: string, url: string }) => void
  reject: (error: Error) => void
  onProgress: (text: string) => void
  chunkList: string[]
  isDone: boolean
}

const pendingByKey = new Map<string, PendingCapture>()
let versionPromise: Promise<string> | null = null

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

// the version of the engine in this build ('' when the build holds no engine)
function engineVersionGet() {
  if (!versionPromise) {
    versionPromise = (async () => {
      const response = await fetch(chrome.runtime.getURL(fileBuildInfo))
      if (!response.ok) return ''
      const info = await response.json() as { engineList?: Array<{ id: string, version: string }> }
      const found = info.engineList?.find((one) => one.id === ENGINE_ID_BUNDLED)
      if (!found) return ''
      // the bundle itself is there (a package made without the engine leaves the plugin alone)
      const bundle = await fetch(chrome.runtime.getURL(fileMain), { method: 'HEAD' }).catch(() => null)
      return bundle?.ok ? found.version : ''
    })().catch(() => '')
  }
  return versionPromise
}

// ---------------------------------------------------------------------------------------------
// the port of one capture: the page asks for resources, then hands the page over
// ---------------------------------------------------------------------------------------------

async function fetchAnswer(port: chrome.runtime.Port, message: { requestId: number, url: string, headers?: Record<string, string> }) {
  const post = (part: Record<string, unknown>) => {
    try {
      port.postMessage({ type: 'fetchResponse', requestId: message.requestId, status: 0, url: message.url, headerList: [], chunk: '', isLast: true, error: '', ...part })
    } catch {
      // the page is gone
    }
  }
  try {
    // the extension is let in where the page's script was refused; the reader's session goes with
    // the request, as it does when the page shows the resource
    const response = await fetch(message.url, { headers: message.headers, cache: 'no-store', credentials: 'include' })
    const bytes = new Uint8Array(await response.arrayBuffer())
    const headerList = [...response.headers]
    if (bytes.byteLength === 0) {
      post({ status: response.status, url: response.url, headerList })
      return
    }
    for (let offset = 0; offset < bytes.byteLength; offset += FETCH_CHUNK_BYTE) {
      post({
        status: response.status, url: response.url, headerList,
        chunk: bytesToBase64(bytes.subarray(offset, offset + FETCH_CHUNK_BYTE)),
        isLast: offset + FETCH_CHUNK_BYTE >= bytes.byteLength
      })
    }
  } catch (error) {
    post({ error: errorText(error) })
  }
}

chrome.runtime.onConnect.addListener((port) => {
  if (!port.name.startsWith(PORT_PREFIX)) return
  const pending = pendingByKey.get(port.name.slice(PORT_PREFIX.length))
  if (!pending) {
    port.disconnect()
    return
  }
  port.onMessage.addListener((message) => {
    if (message?.type === 'progress') pending.onProgress(String(message.text ?? ''))
    if (message?.type === 'fetch') void fetchAnswer(port, message)
    if (message?.type === 'error') {
      pending.isDone = true
      pending.reject(new Error(String(message.message ?? 'The engine failed')))
    }
    if (message?.type === 'content') {
      pending.chunkList.push(String(message.chunk ?? ''))
      if (message.isLast) {
        pending.isDone = true
        pending.resolve({ chunkList: pending.chunkList, title: String(message.title ?? ''), url: String(message.url ?? '') })
      }
    }
  })
  port.onDisconnect.addListener(() => {
    if (!pending.isDone) pending.reject(new Error('The page was closed or left before it was extracted'))
  })
})

// ---------------------------------------------------------------------------------------------
// the engine's own messages, passed on
// ---------------------------------------------------------------------------------------------

// tab -> frame -> kind of timer -> its timeout
const lazyTimeoutByTab = new Map<number, Map<number, Map<string, ReturnType<typeof setTimeout>>>>()

function lazyTimeoutMapGet(tabId: number, frameId: number, isMade: boolean) {
  let byFrame = lazyTimeoutByTab.get(tabId)
  if (!byFrame && isMade) {
    byFrame = new Map()
    lazyTimeoutByTab.set(tabId, byFrame)
  }
  let byType = byFrame?.get(frameId)
  if (!byType && byFrame && isMade) {
    byType = new Map()
    byFrame.set(frameId, byType)
  }
  return byType
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const method = message?.method
  const tabId = sender.tab?.id
  if (typeof method !== 'string' || typeof tabId !== 'number') return undefined

  // a frame answers the top frame: its content, or that it heard the ask
  if (method === 'singlefile.frameTree.initResponse' || method === 'singlefile.frameTree.ackInitRequest') {
    chrome.tabs.sendMessage(tabId, message, { frameId: 0 }).catch(() => undefined)
    sendResponse({})
    return undefined
  }
  // a frame asks the top frame what the capture is told
  if (method === 'singlefile.frameTree.getOptions') {
    chrome.tabs.sendMessage(tabId, message, { frameId: 0 }).then((answer) => sendResponse(answer), () => sendResponse({}))
    return true
  }
  // the timers of the scroll through a page: kept here, where a page cannot slow them
  if (method === 'singlefile.lazyTimeout.setTimeout') {
    const frameId = sender.frameId ?? 0
    const byType = lazyTimeoutMapGet(tabId, frameId, true) as Map<string, ReturnType<typeof setTimeout>>
    const before = byType.get(message.type)
    if (before) clearTimeout(before)
    const timeoutId = setTimeout(() => {
      if (byType.get(message.type) === timeoutId) byType.delete(message.type)
      chrome.tabs.sendMessage(tabId, { method: 'singlefile.lazyTimeout.onTimeout', type: message.type, id: message.id }, { frameId }).catch(() => undefined)
    }, Number(message.delay) || 0)
    byType.set(message.type, timeoutId)
    sendResponse({})
    return undefined
  }
  if (method === 'singlefile.lazyTimeout.clearTimeout') {
    const byType = lazyTimeoutMapGet(tabId, sender.frameId ?? 0, false)
    const timeoutId = byType?.get(message.type)
    if (timeoutId) clearTimeout(timeoutId)
    byType?.delete(message.type)
    sendResponse({})
    return undefined
  }
  // the top frame asks a frame to fetch: every frame hears it, the one named answers
  if (method === MESSAGE_FRAME_FETCH) {
    chrome.tabs.sendMessage(tabId, message).then((answer) => sendResponse(answer ?? { error: 'The frame did not answer' }), (error) => sendResponse({ error: errorText(error) }))
    return true
  }
  return undefined
})

chrome.tabs.onRemoved.addListener((tabId) => {
  const byFrame = lazyTimeoutByTab.get(tabId)
  if (!byFrame) return
  for (const byType of byFrame.values()) {
    for (const timeoutId of byType.values()) clearTimeout(timeoutId)
  }
  lazyTimeoutByTab.delete(tabId)
})

// ---------------------------------------------------------------------------------------------
// giving a page the bundles
// ---------------------------------------------------------------------------------------------

type World = 'ISOLATED' | 'MAIN'

// a bundle given to the frames of a tab that do not have it yet. isRequired: the top frame must
// take it (else the capture cannot start); a frame that cannot be given a bundle is left without
async function bundleGive(tabId: number, file: string, flag: string, world: World, isAllFrames: boolean, isRequired: boolean) {
  try {
    const probed = await chrome.scripting.executeScript({
      target: { tabId, allFrames: isAllFrames },
      world,
      func: (flagName: string) => Boolean((globalThis as unknown as Record<string, unknown>)[flagName]),
      args: [flag]
    })
    const frameIdList = probed.filter((one) => one.result !== true).map((one) => one.frameId)
    if (frameIdList.length === 0) return
    try {
      await chrome.scripting.executeScript({ target: { tabId, frameIds: frameIdList }, world, files: [file], injectImmediately: true })
    } catch (error) {
      // a frame left between the two calls: each of the others is given the bundle alone
      for (const frameId of frameIdList) {
        await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, world, files: [file], injectImmediately: true })
          .catch((frameError) => {
            if (frameId === 0 && isRequired) throw frameError
          })
      }
      void error
    }
  } catch (error) {
    if (isRequired) throw new Error(`The page did not take the script that extracts it: ${errorText(error)}`)
  }
}

async function capture(tab: CaptureJobTab, config: CaptureConfig, onProgress: (text: string) => void): Promise<CaptureContent> {
  const version = await engineVersionGet()
  if (!version) throw new Error('This build holds no bundled engine')
  const tabId = tab.tabSourceId
  let tabNow: chrome.tabs.Tab
  try {
    tabNow = await tabReady(tabId)
  } catch {
    throw new Error('The tab is no more open')
  }
  const why = pageClosedWhy(tabNow.url ?? '')
  if (why) throw new Error(why)

  const option = singleFileOptionOf(config.engineOption)
  onProgress('Preparing the page')
  if (!option.removeFrames) await bundleGive(tabId, fileFrames, FLAG_FRAMES, 'ISOLATED', true, false)
  await bundleGive(tabId, fileHooks, FLAG_HOOKS, 'MAIN', true, false)
  await bundleGive(tabId, fileMain, FLAG_MAIN, 'ISOLATED', false, true)

  const captureKey = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
  let timeoutId: ReturnType<typeof setTimeout> | null = null
  const taken = new Promise<{ chunkList: string[], title: string, url: string }>((resolve, reject) => {
    pendingByKey.set(captureKey, { resolve, reject, onProgress, chunkList: [], isDone: false })
    timeoutId = setTimeout(() => reject(new Error('It took too long and was given up')), captureTimeoutMs)
  })
  // a rejection before anybody waits for it (the page refusing to start) is told below
  taken.catch(() => undefined)
  try {
    const started = await chrome.tabs.sendMessage(tabId, { method: MESSAGE_START, captureKey, options: option }, { frameId: 0 }) as { isStarted?: boolean, error?: string } | undefined
    if (!started?.isStarted) throw new Error(started?.error || 'The page did not start the capture')
    const content = await taken
    return {
      page: new Blob(content.chunkList, { type: `${contentType};charset=utf-8` }),
      contentType,
      title: content.title || tabNow.title || '',
      url: content.url || tabNow.url || tab.url,
      engine: `${ENGINE_ID_BUNDLED} ${version}`
    }
  } finally {
    if (timeoutId) clearTimeout(timeoutId)
    pendingByKey.delete(captureKey)
  }
}

// "Hook every page as it loads": the hooks given to every page at its start, so what a script
// makes before a capture (a font) is known. Off (the default): no page is touched until captured.
async function configApply(config: CaptureConfig, isPluginOn: boolean) {
  if (!chrome.scripting?.getRegisteredContentScripts) return
  const isWanted = isPluginOn && config.engineId === ENGINE_ID_BUNDLED && config.engineOption.isPageHooked && Boolean(await engineVersionGet())
  const registered = await chrome.scripting.getRegisteredContentScripts({ ids: [hookScriptId] }).catch(() => [])
  if (isWanted && registered.length === 0) {
    await chrome.scripting.registerContentScripts([{
      id: hookScriptId, js: [fileHooks], matches: ['<all_urls>'], allFrames: true, runAt: 'document_start',
      world: 'MAIN', matchOriginAsFallback: true, persistAcrossSessions: true
    }])
  }
  if (!isWanted && registered.length > 0) {
    await chrome.scripting.unregisterContentScripts({ ids: [hookScriptId] })
  }
}

export const engineSingleFileCore: CaptureEngine = {
  id: ENGINE_ID_BUNDLED,
  label: 'SingleFile engine (bundled)',
  says: 'The engine of SingleFile, inside this extension: a page is given it only when it is extracted.',
  async stateGet(): Promise<EngineState> {
    const version = await engineVersionGet()
    return {
      id: ENGINE_ID_BUNDLED,
      label: this.label,
      says: this.says,
      isAvailable: Boolean(version),
      note: version ? `single-file-core ${version}` : 'This build was made without the bundled engine'
    }
  },
  capture,
  configApply
}
