// The bundle the top frame of a page is given for a capture: the engine (single-file-core) and
// the little it needs around it. THIS FOLDER IS THE ONLY PLACE the engine is imported, and this
// file is the only one that calls it: getPageData(options, { fetch, frameFetch }).
//
//   the background part says "start" (MESSAGE_START, with the key of the capture and the options)
//   -> a port is opened for the capture
//   -> the engine reads the page; what it cannot fetch itself (another site refusing a page's
//      script) is asked of the background through the port; a frame's own resource is asked of
//      that frame
//   -> the page as one html text goes back through the port, in parts
//
// A second capture of the same page starts on the bundle that is already there.

import './browser-shim'
import * as singlefile from 'single-file-core/single-file.js'
import {
  CONTENT_CHUNK_CHAR,
  FLAG_MAIN,
  MESSAGE_FRAME_FETCH,
  MESSAGE_START,
  PORT_PREFIX,
  base64ToBytes,
  type FetchResponseMessage
} from './content-protocol'

interface FetchOptions {
  cache?: RequestCache
  headers?: Record<string, string>
  referrer?: string
  referrerPolicy?: ReferrerPolicy
  frameId?: string
}

// what the engine reads of an answer
interface ResponseLike {
  status: number
  url?: string
  headers: Headers
  arrayBuffer: () => Promise<ArrayBuffer>
}

interface PendingFetch {
  resolve: (response: ResponseLike) => void
  reject: (error: Error) => void
  partList: Uint8Array[]
}

const scope = globalThis as unknown as Record<string, unknown> & { chrome: typeof chrome }
const statusRefusedList = [401, 403, 404]
const pageFetch = globalThis.fetch.bind(globalThis)

let portCurrent: chrome.runtime.Port | null = null
let requestIdLast = 0
const pendingById = new Map<number, PendingFetch>()
let isCapturing = false

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

function bytesJoin(partList: Uint8Array[]) {
  const total = partList.reduce((sum, part) => sum + part.byteLength, 0)
  const joined = new Uint8Array(total)
  let offset = 0
  for (const part of partList) {
    joined.set(part, offset)
    offset += part.byteLength
  }
  return joined
}

function fetchResponseTake(message: FetchResponseMessage) {
  const pending = pendingById.get(message.requestId)
  if (!pending) return
  if (message.error) {
    pendingById.delete(message.requestId)
    pending.reject(new Error(message.error))
    return
  }
  if (message.chunk) pending.partList.push(base64ToBytes(message.chunk))
  if (!message.isLast) return
  pendingById.delete(message.requestId)
  const bytes = bytesJoin(pending.partList)
  pending.resolve({
    status: message.status,
    url: message.url,
    headers: new Headers(message.headerList),
    arrayBuffer: async () => bytes.buffer as ArrayBuffer
  })
}

// a resource read by the background part: the extension is let in where a page's script is not
function backgroundFetch(url: string, options: FetchOptions): Promise<ResponseLike> {
  const port = portCurrent
  if (!port) return Promise.reject(new Error('The capture is over'))
  requestIdLast += 1
  const requestId = requestIdLast
  return new Promise<ResponseLike>((resolve, reject) => {
    pendingById.set(requestId, { resolve, reject, partList: [] })
    try {
      port.postMessage({ type: 'fetch', requestId, url, headers: options.headers })
    } catch (error) {
      pendingById.delete(requestId)
      reject(new Error(errorText(error)))
    }
  })
}

// a resource of the page: read as the page reads it (its cookies, its cache); when the site of the
// resource refuses a page's script, or answers that it is not there, the background part reads it
async function fetchResource(url: string, options: FetchOptions = {}): Promise<ResponseLike> {
  let refused: ResponseLike | null = null
  try {
    const response = await pageFetch(url, {
      cache: options.cache || 'force-cache',
      headers: options.headers,
      referrerPolicy: options.referrerPolicy || undefined
    })
    if (!statusRefusedList.includes(response.status)) return response
    refused = response
  } catch {
    // another site that does not let a page's script read it: the usual case of a picture or a font
  }
  try {
    return await backgroundFetch(url, options)
  } catch (error) {
    if (refused) return refused
    throw error
  }
}

// a resource of a frame, read by that frame
async function frameFetch(url: string, options: FetchOptions = {}): Promise<ResponseLike> {
  const answer = await scope.chrome.runtime.sendMessage({
    method: MESSAGE_FRAME_FETCH, url, frameId: options.frameId, headers: options.headers, cache: options.cache
  }) as { status?: number, url?: string, headerList?: Array<[string, string]>, base64?: string, error?: string } | undefined
  if (!answer || answer.error || typeof answer.status !== 'number') {
    throw new Error(answer?.error || 'The frame did not answer')
  }
  const bytes = base64ToBytes(answer.base64 ?? '')
  return {
    status: answer.status,
    url: answer.url,
    headers: new Headers(answer.headerList ?? []),
    arrayBuffer: async () => bytes.buffer as ArrayBuffer
  }
}

function progressTextOf(event: { type: string, detail?: { step?: number, frame?: boolean } } & Record<string, unknown>, count: { done: number, total: number }) {
  if (event.type === event.RESOURCES_INITIALIZED) {
    count.total = Number((event.detail as { max?: number } | undefined)?.max ?? 0)
    return `Reading ${count.total} resource(s) of the page`
  }
  if (event.type === event.RESOURCE_LOADED) {
    count.done += 1
    // one line for every tenth resource: a page has hundreds
    return count.done % 10 === 0 || count.done === count.total ? `Read ${count.done} of ${count.total} resource(s)` : ''
  }
  if (event.type === event.PAGE_ENDED) return 'Writing the page as one file'
  return ''
}

async function captureRun(port: chrome.runtime.Port, options: Record<string, unknown>) {
  const count = { done: 0, total: 0 }
  const timeNow = new Date()
  port.postMessage({ type: 'progress', text: options.loadDeferredContent ? 'Scrolling through the page for what loads late' : 'Reading the page' })
  const pageData = await singlefile.getPageData({
    ...options,
    url: location.href,
    saveDate: timeNow,
    visitDate: timeNow,
    onprogress: (event: { type: string } & Record<string, unknown>) => {
      const text = progressTextOf(event, count)
      if (text) {
        try {
          port.postMessage({ type: 'progress', text })
        } catch {
          // the background part is gone: the capture ends on its own
        }
      }
    }
  }, { fetch: fetchResource, frameFetch }) as { content?: unknown, title?: string }
  const content = typeof pageData.content === 'string' ? pageData.content : ''
  if (!content) throw new Error('The engine answered no page')
  const title = pageData.title || document.title || ''
  for (let offset = 0; offset < content.length || offset === 0; offset += CONTENT_CHUNK_CHAR) {
    const isLast = offset + CONTENT_CHUNK_CHAR >= content.length
    port.postMessage({ type: 'content', chunk: content.slice(offset, offset + CONTENT_CHUNK_CHAR), isLast, title, url: location.href })
    if (isLast) break
  }
}

function captureStart(captureKey: string, options: Record<string, unknown>) {
  const port = scope.chrome.runtime.connect({ name: `${PORT_PREFIX}${captureKey}` })
  portCurrent = port
  isCapturing = true
  port.onMessage.addListener((message: FetchResponseMessage) => {
    if (message?.type === 'fetchResponse') fetchResponseTake(message)
  })
  const end = () => {
    isCapturing = false
    if (portCurrent === port) portCurrent = null
    for (const pending of pendingById.values()) pending.reject(new Error('The capture is over'))
    pendingById.clear()
  }
  port.onDisconnect.addListener(end)
  captureRun(port, options)
    .catch((error) => {
      try {
        port.postMessage({ type: 'error', message: errorText(error) })
      } catch {
        // nobody is listening any more
      }
    })
    .finally(() => {
      end()
      try {
        port.disconnect()
      } catch {
        // already closed
      }
    })
}

if (!scope[FLAG_MAIN]) {
  scope[FLAG_MAIN] = true
  // as the SingleFile extension leaves it: a frame of the same site hands its content straight to
  // the top frame through this name
  scope.singlefile = singlefile
  scope.chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.method !== MESSAGE_START) return undefined
    if (isCapturing) {
      sendResponse({ isStarted: false, error: 'This page is already being captured' })
      return undefined
    }
    captureStart(String(message.captureKey ?? ''), message.options ?? {})
    sendResponse({ isStarted: true })
    return undefined
  })
}
