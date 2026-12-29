// The engine "the SingleFile extension installed in the browser": the capture is asked of that
// extension through its external capture API, and nothing of SingleFile is in this extension.
//
//   chrome.runtime.sendMessage(extensionId, { method: 'capture-page', tabId, config, displayName })
//     -> the page data, with its html in `content`
//
// The reader installs SingleFile, and approves Tab Utils the first time it asks (SingleFile opens
// its options page for it). Its own settings apply; only the options that define the content of the
// page are taken from here. The whole page comes back in one message, so a very large page (tens
// of MiB) may not come through: the bundled engine sends a page in parts.

import type { CaptureConfig, CaptureJobTab, EngineState } from '../../shared/CaptureType'
import { ENGINE_ID_EXTENSION, singleFileOptionOf } from '../../shared/CaptureDefault'
import { pageClosedWhy, type CaptureContent, type CaptureEngine } from './CaptureEngine'

// the ids SingleFile has in the stores (its README)
const extensionIdChrome = 'mpiodijhokgodhhofbcjdecpffjipkle'
const extensionIdEdge = 'efnbkdcfmcmnhlkaijjjmhjjgladedno'
const extensionIdFirefox = '{531906d3-e22f-4a6c-a102-8057b88a1a63}'
const contentType = 'text/html'
const displayName = 'Tab Utils'

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

export function singleFileExtensionIdOf(config: CaptureConfig) {
  if (config.singleFileExtensionId) return config.singleFileExtensionId
  const agent = globalThis.navigator?.userAgent ?? ''
  if (agent.includes('Firefox/')) return extensionIdFirefox
  if (agent.includes('Edg/')) return extensionIdEdge
  return extensionIdChrome
}

async function capture(tab: CaptureJobTab, config: CaptureConfig, onProgress: (text: string) => void): Promise<CaptureContent> {
  const why = pageClosedWhy(tab.url)
  if (why) throw new Error(why)
  const extensionId = singleFileExtensionIdOf(config)
  onProgress('Asking the SingleFile extension (the first time, approve Tab Utils on the page it opens)')
  let pageData: { content?: unknown, title?: string, mimeType?: string } | boolean | undefined
  try {
    pageData = await chrome.runtime.sendMessage(extensionId, {
      method: 'capture-page', tabId: tab.tabSourceId, displayName, config: singleFileOptionOf(config.engineOption)
    })
  } catch (error) {
    const text = errorText(error)
    throw new Error(text.includes('Receiving end does not exist') || text.includes('Could not establish connection')
      ? `The SingleFile extension (${extensionId}) is not installed, or is turned off, or has no capture API yet`
      : `The SingleFile extension refused: ${text}`)
  }
  if (!pageData || typeof pageData !== 'object' || typeof pageData.content !== 'string' || !pageData.content) {
    throw new Error('The SingleFile extension answered no page (an older version has no capture API)')
  }
  return {
    page: new Blob([pageData.content], { type: `${contentType};charset=utf-8` }),
    contentType,
    title: pageData.title || tab.title,
    url: tab.url,
    engine: 'single-file-extension'
  }
}

export const engineSingleFileExtension: CaptureEngine = {
  id: ENGINE_ID_EXTENSION,
  label: 'SingleFile extension (installed)',
  says: 'The SingleFile extension you installed does it, with its own settings; nothing of it is in this extension.',
  async stateGet(config: CaptureConfig): Promise<EngineState> {
    // whether it is installed is known only by asking: said when a capture is tried
    return {
      id: ENGINE_ID_EXTENSION,
      label: this.label,
      says: this.says,
      isAvailable: true,
      note: `asks the extension ${singleFileExtensionIdOf(config)}`
    }
  },
  capture
}
