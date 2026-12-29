// The destination kind "download": the page saved as a file of the browser's download folder,
// named from a template (captureText.ts), in a folder of that folder when one is said.

import {
  KIND_DOWNLOAD,
  type Destination
} from '../../shared/CaptureType'
import { downloadConfigNormalize } from '../../shared/CaptureDefault'
import { fileNameOf, folderClean, templateVarsOf } from '../../shared/captureText'
import { base64Of, errorText } from '../pageBytes'
import type { DestinationKind, SendContext, SendResult } from './Destination'

const downloadWaitMs = 120 * 1000

// an address the browser downloads the page from: an object address where the background has
// pages' means (Firefox), else the page written into the address itself (a service worker)
async function pageUrlMake(page: Blob) {
  if (typeof URL.createObjectURL === 'function') {
    const url = URL.createObjectURL(page)
    return { url, release: () => URL.revokeObjectURL(url) }
  }
  const bytes = new Uint8Array(await page.arrayBuffer())
  return { url: `data:${page.type || 'text/html'};base64,${base64Of(bytes)}`, release: () => undefined }
}

// the download ended (or was refused), or the wait is over
function downloadEnd(downloadId: number) {
  return new Promise<chrome.downloads.DownloadItem | null>((resolve) => {
    let timeoutId: ReturnType<typeof setTimeout> | null = null
    const finish = async () => {
      chrome.downloads.onChanged.removeListener(onChanged)
      if (timeoutId) clearTimeout(timeoutId)
      const found = await chrome.downloads.search({ id: downloadId }).catch(() => [])
      resolve(found[0] ?? null)
    }
    const onChanged = (delta: chrome.downloads.DownloadDelta) => {
      if (delta.id !== downloadId) return
      const state = delta.state?.current
      if (state === 'complete' || state === 'interrupted') void finish()
    }
    chrome.downloads.onChanged.addListener(onChanged)
    timeoutId = setTimeout(() => { void finish() }, downloadWaitMs)
    // a small file may have ended before the listener stood
    void chrome.downloads.search({ id: downloadId }).then((found) => {
      const state = found[0]?.state
      if (state === 'complete' || state === 'interrupted') void finish()
    }).catch(() => undefined)
  })
}

async function send(destination: Destination, context: SendContext): Promise<SendResult> {
  if (!chrome.downloads?.download) return { code: -4, message: 'The browser has not granted downloads to the plugin' }
  const config = downloadConfigNormalize(destination.config)
  const fileName = fileNameOf(config.fileNameTemplate, templateVarsOf(context.capture, { tabId: context.cloudTabId }))
  const folder = folderClean(config.folder)
  const made = await pageUrlMake(context.page)
  try {
    const downloadId = await chrome.downloads.download({
      url: made.url,
      filename: folder ? `${folder}/${fileName}` : fileName,
      saveAs: config.isSaveAsShown,
      conflictAction: 'uniquify'
    })
    const item = await downloadEnd(downloadId)
    if (!item) return { code: 0, message: `Saved as ${fileName}` }
    if (item.state === 'interrupted') {
      return { code: -1, message: item.error === 'USER_CANCELED' ? 'The download was cancelled' : `The download was interrupted (${item.error ?? 'unknown'})` }
    }
    return { code: 0, message: `Saved as ${item.filename || fileName}` }
  } catch (error) {
    return { code: -1, message: `The download did not start: ${errorText(error)}` }
  } finally {
    made.release()
  }
}

export const kindDownload: DestinationKind = {
  kind: KIND_DOWNLOAD,
  label: 'Download',
  says: 'The page as a file of the download folder of this browser.',
  isAddable: false,
  send
}
