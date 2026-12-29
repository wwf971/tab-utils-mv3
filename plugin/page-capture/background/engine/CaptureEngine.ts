// A capture engine turns the page of a browser tab into one file. The plugin knows engines by
// this shape alone; which one runs is the reader's choice (CaptureConfig.engineId). An engine is
// one file of this folder, added to engineList below.
//
//   single-file-core        the engine of SingleFile, bundled with the plugin (EngineSingleFileCore.ts)
//   single-file-extension   the SingleFile extension installed in the browser, asked through its
//                           external capture API (EngineSingleFileExtension.ts): nothing of it is
//                           in this extension

import type { CaptureConfig, CaptureJobTab, EngineState } from '../../shared/CaptureType'
import { engineSingleFileCore } from './EngineSingleFileCore'
import { engineSingleFileExtension } from './EngineSingleFileExtension'

export interface CaptureContent {
  // the page as one file
  page: Blob
  contentType: string
  title: string
  url: string
  // the engine with its version: "single-file-core 1.33.2"
  engine: string
}

export interface CaptureEngine {
  id: string
  label: string
  says: string
  // whether it can run here, and why not
  stateGet: (config: CaptureConfig) => Promise<EngineState>
  capture: (tab: CaptureJobTab, config: CaptureConfig, onProgress: (text: string) => void) => Promise<CaptureContent>
  // the plugin started, stopped, or its config changed: what the engine keeps in the browser
  // (scripts given to every page as it loads) follows
  configApply?: (config: CaptureConfig, isPluginOn: boolean) => Promise<void>
}

export const engineList: CaptureEngine[] = [engineSingleFileCore, engineSingleFileExtension]

export function engineGet(engineId: string) {
  return engineList.find((engine) => engine.id === engineId) ?? null
}

// a page an extension is not let into, said in words: the browser's own pages, the stores
export function pageClosedWhy(url: string) {
  if (!url) return 'The tab has no page yet'
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return 'The address of the tab does not read as one'
  }
  if (!['http:', 'https:', 'file:'].includes(parsed.protocol)) {
    return `A page of the browser itself (${parsed.protocol}) is closed to extensions`
  }
  const host = parsed.host
  if (host === 'chromewebstore.google.com' || (host === 'chrome.google.com' && parsed.pathname.startsWith('/webstore')) ||
    host === 'addons.mozilla.org' || host === 'microsoftedge.microsoft.com') {
    return 'The pages of an extension store are closed to extensions'
  }
  return ''
}
