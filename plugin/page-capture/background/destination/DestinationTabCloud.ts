// The destination kind "tab-cloud": the page kept as a capture of the tab cloud (the template
// "tab-utils" of the backend service subsystem; /doc/tab-cloud-data.md), on the sign-in the popup
// made. A capture of the cloud stands on its own, and may be a capture of one tab of the cloud:
//
//   cloudTab.mode   none     the capture is of no tab
//                   attach   it is of the tab named
//                   create   a tab of the cloud is made for the browser tab first (into the window
//                            named, or a new one: the jobs of one ask go into the same new window),
//                            and the capture is of it
//
// The bytes go as the gzip of the page to a signed address of the cloud's bucket, then the cloud is
// told they are there (captureUploadStart, PUT, captureUploadEnd).

import { API } from '../../../../popup/src/remote/RemoteApi'
import { CloudSession } from '../../../../popup/src/remote/CloudSession'
import { KIND_TAB_CLOUD, type Destination } from '../../shared/CaptureType'
import { errorText, gzipOf } from '../pageBytes'
import type { DestinationKind, SendContext, SendResult } from './Destination'

const sharedWindowKey = 'tabCloudWindowId'

interface CloudTabAnswer {
  tabList: Array<{ tabId: string, windowId: string }>
}

// the tab of the cloud the capture is of -> its id ('' for none); made when asked and not made yet
async function cloudTabEnsure(cloud: CloudSession, context: SendContext): Promise<{ code: number, message: string, tabId: string }> {
  const cloudTab = context.cloudTab
  if (cloudTab.mode === 'none') return { code: 0, message: '', tabId: '' }
  if (cloudTab.mode === 'attach') return { code: 0, message: '', tabId: cloudTab.tabId }
  // made by an earlier try of the same job: not made twice
  if (context.cloudTabId) return { code: 0, message: '', tabId: context.cloudTabId }
  const tabOne = [{ title: context.capture.title || context.tab.title, url: context.capture.url || context.tab.url }]
  const windowId = cloudTab.windowId ?? (context.shared[sharedWindowKey] as string | undefined) ?? null
  const made = windowId
    ? await cloud.api<CloudTabAnswer>(API.tabCreate, { windowId, tabList: tabOne, tagIdList: cloudTab.tagIdList })
    : await cloud.api<CloudTabAnswer>(API.windowCreate, { title: '', tabList: tabOne, tagIdList: cloudTab.tagIdList })
  const tab = made.data?.tabList?.[0]
  if (made.code !== 0 || !tab) return { code: made.code || -1, message: `The tab was not made in the cloud: ${made.message ?? ''}`, tabId: '' }
  context.shared[sharedWindowKey] = tab.windowId
  context.cloudTabSet(tab.tabId, tab.windowId)
  return { code: 0, message: '', tabId: tab.tabId }
}

async function send(_destination: Destination, context: SendContext): Promise<SendResult> {
  const cloud = await CloudSession.load()
  const tab = await cloudTabEnsure(cloud, context)
  if (tab.code !== 0) return { code: tab.code, message: tab.message }
  context.onProgress('Sending the page to the tab cloud')
  const data = await gzipOf(context.page)
  const capture = context.capture
  const started = await cloud.api<{ capture: { captureId: string }, upload: { url: string, method: string, headerMap: Record<string, string> } }>(API.captureUploadStart, {
    url: capture.url, title: capture.title, sizeStoredByte: data.byteLength, sizeByte: capture.sizeByte,
    timeCaptureMs: capture.timeCaptureMs, zoneMin: capture.zoneMin, tabId: tab.tabId || null,
    contentType: capture.contentType, sha256: capture.sha256, engine: capture.engine
  })
  if (started.code !== 0 || !started.data) return { code: started.code || -1, message: started.message ?? 'The cloud did not take the capture' }
  try {
    const put = await fetch(started.data.upload.url, { method: started.data.upload.method || 'PUT', headers: started.data.upload.headerMap, body: data })
    if (!put.ok) return { code: -1, message: `The bytes of the page were not taken (http ${put.status})` }
  } catch (error) {
    return { code: -9, message: `The bytes of the page did not reach the cloud: ${errorText(error)}` }
  }
  const captureId = started.data.capture.captureId
  const ended = await cloud.api(API.captureUploadEnd, { captureId })
  if (ended.code !== 0) return { code: ended.code, message: ended.message ?? 'The cloud did not keep the capture' }
  return { code: 0, message: tab.tabId ? 'Kept in the tab cloud, with its tab' : 'Kept in the tab cloud', captureId }
}

export const kindTabCloud: DestinationKind = {
  kind: KIND_TAB_CLOUD,
  label: 'Tab cloud',
  says: 'Kept in the tab cloud, for the account signed in (Common tab): with a tab of the cloud, or on its own.',
  isAddable: false,
  send
}
