// What the three parts of the Page Capture plugin say to each other: the background part (jobs,
// engines, destinations), the content part (the engine in the page) and the popup part (the
// Captures tab). No code here but types and names. Refer to /doc/page_capture.md.

export const PLUGIN_ID = 'page-capture'

// what a capture is, without its bytes: the page as it was at one time
export interface CaptureInfo {
  url: string
  title: string
  // when it was captured, and the zone it was captured in, in minutes (+09:00 = 540)
  timeCaptureMs: number
  zoneMin: number
  // the page as one file
  contentType: string
  sizeByte: number
  // sha-256 of the file, hex
  sha256: string
  // what captured it, with its version: "single-file-core 1.33.2"
  engine: string
}

// ---------------------------------------------------------------------------- engines

// what an engine is told. The switches are the plugin's own words; `extra` is handed to the engine
// as it is (an option of single-file-core by its own name), so an option the plugin does not know
// is still reachable.
export interface EngineOption {
  // a page that draws only the part of a long list on the screen is scrolled from its start to its
  // end first, and captured whole (background/PageWhole.ts: the plugin's own step, before any engine)
  isWholeRead: boolean
  // the page is told all of it is on the screen, so pictures loaded on scroll are in the capture
  // (the engine's way: nothing is scrolled)
  isLazyLoaded: boolean
  // leave out what the page hides
  isHiddenRemoved: boolean
  // keep the frames of the page (their content, inside the one file)
  isFrameKept: boolean
  // hook every page as it loads (fonts made by scripts are then known); off: a page is touched
  // only when it is captured
  isPageHooked: boolean
  extra: Record<string, unknown>
}

export interface EngineState {
  id: string
  label: string
  says: string
  isAvailable: boolean
  // why it is not, or what it is (its version)
  note: string
}

// ----------------------------------------------------------------------- destinations

// where a capture is sent. A kind is code (download, tab-cloud, http); a destination is one
// configured use of a kind. The built-in ones (download, tab-cloud) are always there.
export interface Destination {
  id: string
  kind: string
  name: string
  config: Record<string, unknown>
}

export const DESTINATION_ID_DOWNLOAD = 'download'
export const DESTINATION_ID_TAB_CLOUD = 'tab-cloud'
export const KIND_DOWNLOAD = 'download'
export const KIND_TAB_CLOUD = 'tab-cloud'
export const KIND_HTTP = 'http'

export interface DestinationDownloadConfig {
  // the name of the file, of the words of captureText.ts (templateVarsOf)
  fileNameTemplate: string
  // a folder inside the browser's download folder; empty: the download folder itself
  folder: string
  // ask where to save each time
  isSaveAsShown: boolean
}

export interface NameValue {
  name: string
  value: string
}

// an endpoint of the reader's own: one http request carrying the page
export interface DestinationHttpConfig {
  url: string
  method: 'POST' | 'PUT'
  // multipart: a form with the page as a file and the fields beside it
  // raw:       the page as the body (the fields go nowhere: say them in the address or the headers)
  // json:      a json mapping of the fields, the page as a text under fileField
  bodyKind: 'multipart' | 'raw' | 'json'
  fileField: string
  fieldList: NameValue[]
  headerList: NameValue[]
  // the page sent as its gzip
  isGzip: boolean
  // a path into the json the endpoint answers that must hold a true value ("is_success",
  // "data.ok"); empty: any 2xx answer is a success
  successPath: string
  // where the page is seen afterwards, of the words of the capture and of {response.path} of the
  // json answered; empty: nothing is shown
  resultUrl: string
  timeoutSec: number
}

export interface DestinationKindState {
  kind: string
  label: string
  says: string
  // a kind the reader adds destinations of (http); the others have one built-in destination
  isAddable: boolean
}

// ----------------------------------------------------------------------------- config

export interface CaptureConfig {
  engineId: string
  engineOption: EngineOption
  destinationList: Destination[]
  // what a capture started without a choice goes to (the menu of the page, the shortcut), and
  // what the Capture panel starts with
  destinationIdListDefault: string[]
  // the installed SingleFile extension the engine "single-file-extension" asks; empty: the one of
  // the browser's store
  singleFileExtensionId: string
}

// ------------------------------------------------------------------------------- jobs

// what a job does with the tab cloud beside sending the capture there:
//   none     the capture is of no tab
//   attach   the capture is of the tab named (tabId)
//   create   a tab of the cloud is made for the browser tab first (into windowId, or a new window),
//            and the capture is of it
export interface CaptureCloudTab {
  mode: 'none' | 'attach' | 'create'
  tabId: string
  windowId: string | null
  tagIdList: string[]
}

export type CaptureJobState = 'queued' | 'capturing' | 'sending' | 'done' | 'failed'
export type CaptureResultState = 'pending' | 'sending' | 'done' | 'failed'

export interface CaptureJobResult {
  destinationId: string
  destinationName: string
  state: CaptureResultState
  message: string
  // where the capture is, when the destination says one (a file, an address)
  linkUrl: string
  // tab cloud: the capture kept
  captureId: string
}

export interface CaptureJobTab {
  tabSourceId: number
  url: string
  title: string
  favIconUrl: string
}

export interface CaptureJob {
  jobId: string
  // the jobs started by one ask; those that make tabs of the cloud go into one window of it
  batchId: string
  timeStartMs: number
  timeEndMs: number
  tab: CaptureJobTab
  destinationIdList: string[]
  cloudTab: CaptureCloudTab
  // the browser tab is closed once everything asked of the job is done
  isTabClosed: boolean
  state: CaptureJobState
  progressText: string
  errorText: string
  // what is said of the page itself when it is done: read to its end, or a part of it missing
  pageText: string
  isPagePartly: boolean
  capture: CaptureInfo | null
  resultList: CaptureJobResult[]
  // the tab of the cloud the capture is of (made for it, or named)
  cloudTabId: string
  cloudWindowId: string
  isTabClosedDone: boolean
}

export interface CaptureStartParams {
  tabList: CaptureJobTab[]
  destinationIdList: string[]
  cloudTab: CaptureCloudTab
  isTabClosed: boolean
}

// what the background part answers to stateGet
export interface CapturePluginState {
  config: CaptureConfig
  engineList: EngineState[]
  kindList: DestinationKindState[]
  jobList: CaptureJob[]
}

// ---------------------------------------------------------------------------- methods

// the calls an extension page makes ({ action: 'pluginCall', pluginId, method, params })
export const METHOD = Object.freeze({
  stateGet: 'stateGet',
  configSet: 'configSet',
  destinationSave: 'destinationSave',
  destinationRemove: 'destinationRemove',
  destinationTest: 'destinationTest',
  captureStart: 'captureStart',
  jobRetry: 'jobRetry',
  jobDismiss: 'jobDismiss',
  jobWait: 'jobWait'
})

// what the change notice names ({ action: 'pluginChanged', pluginId, what })
export const CHANGE = Object.freeze({
  job: 'job',
  config: 'config'
})

export interface PluginAnswer<T = Record<string, unknown>> {
  code: number
  message?: string
  data?: T
}
