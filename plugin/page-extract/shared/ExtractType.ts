// What the parts of the Page Extract plugin say to each other: the background part, the popup part
// (the Extract tab) and the page of the plugin (the workbench of /extract, which asks the
// background by the same messages: /extract/comp-mdx/host/extension-host.js). No code here but
// types and names. Refer to /doc/page_extract.md.

export const PLUGIN_ID = 'page-extract'
// the plugin that captures a page: a page is extracted from its capture
export const PLUGIN_ID_CAPTURE = 'page-capture'

// the page of the plugin, in the package: the workbench, built by build.mjs
export const PAGE_PATH = 'plugin/page-extract/build/page/index.html'
// the portal of that page (the one portal of its name)
export const PORTAL_NAME = 'extract'

// the calls an extension page makes ({ action: 'pluginCall', pluginId, method, params })
export const METHOD = Object.freeze({
  // whether the tab cloud can be asked now, and as whom
  cloudState: 'cloudState',
  // an api of the tab cloud asked with the sign-in of the popup: { api, params }
  cloudApi: 'cloudApi',
  // the page of the plugin opened in a browser tab: { tabId? } (extract that tab), { at? } (a place)
  pageOpen: 'pageOpen'
})

// why the cloud cannot be asked ('' when it can)
export type CloudReason = '' | 'signedOut' | 'down'

export interface CloudState {
  isReady: boolean
  reason: CloudReason
  // who is signed in ('' for a backend that asks nobody to sign in)
  userName: string
  endpointUrl: string
  message: string
}

export interface PluginAnswer<T = Record<string, unknown>> {
  code: number
  message?: string
  data?: T
}
