// A destination is where a capture is sent once it is made. A KIND is code: one file of this
// folder, added to kindList below. A destination is one configured use of a kind, kept in the
// plugin's config (the built-in ones always; those of the kind http as the reader adds them).
//
//   download    a file of the browser's download folder               DestinationDownload.ts
//   tab-cloud   a capture of the tab cloud, of a tab of it or of none DestinationTabCloud.ts
//   http        one request to an endpoint the reader configures      DestinationHttp.ts
//
// A kind knows nothing of the other kinds, of engines or of jobs: it is handed a capture and its
// bytes, and answers whether they are where they should be.

import type { CaptureCloudTab, CaptureInfo, CaptureJobTab, Destination, DestinationKindState } from '../../shared/CaptureType'
import { kindDownload } from './DestinationDownload'
import { kindTabCloud } from './DestinationTabCloud'
import { kindHttp } from './DestinationHttp'

export interface SendContext {
  capture: CaptureInfo
  // the page as one file
  page: Blob
  // the browser tab it was captured from
  tab: CaptureJobTab
  // what is asked of the tab cloud beside keeping the capture (DestinationTabCloud.ts)
  cloudTab: CaptureCloudTab
  // the tab of the cloud the capture is of, once known ('' when none); a kind that makes it says so
  cloudTabId: string
  cloudTabSet: (tabId: string, windowId: string) => void
  // kept for the jobs started by one ask: the window of the cloud the first of them made
  shared: Record<string, unknown>
  onProgress: (text: string) => void
}

export interface SendResult {
  code: number
  message: string
  // where the capture is, when the destination says an address
  linkUrl?: string
  // tab cloud: the capture kept
  captureId?: string
}

export interface DestinationKind {
  kind: string
  label: string
  says: string
  isAddable: boolean
  send: (destination: Destination, context: SendContext) => Promise<SendResult>
}

export const kindList: DestinationKind[] = [kindDownload, kindTabCloud, kindHttp]

export function kindGet(kind: string) {
  return kindList.find((one) => one.kind === kind) ?? null
}

export function kindStateList(): DestinationKindState[] {
  return kindList.map((one) => ({ kind: one.kind, label: one.label, says: one.says, isAddable: one.isAddable }))
}
