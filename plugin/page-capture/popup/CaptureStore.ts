import { makeAutoObservable, runInAction } from 'mobx'
import { API, type RemoteResult } from '../../../popup/src/remote/RemoteApi'
import { SIGN_IN_FIRST } from '../../../popup/src/remote/signInText'
import type { PluginPopupHost, PluginPopupStore, PluginUploadAsk } from '../../../popup/src/plugin/PluginPopup'
import {
  CHANGE,
  DESTINATION_ID_DOWNLOAD,
  DESTINATION_ID_TAB_CLOUD,
  KIND_HTTP,
  METHOD,
  PLUGIN_ID,
  type CaptureCloudTab,
  type CaptureConfig,
  type CaptureInfo,
  type CaptureJob,
  type CaptureJobTab,
  type CapturePluginState,
  type Destination,
  type DestinationHttpConfig,
  type DestinationKindState,
  type EngineOption,
  type EngineState
} from '../shared/CaptureType'
import { CLOUD_TAB_NONE, downloadConfigNormalize, httpConfigDefault, httpConfigNormalize } from '../shared/CaptureDefault'
import { fileNameOf, sizeText, templateVarsOf, timeText, fileCountText } from '../shared/captureText'
import { rowsOf, type NameValueRow } from './NameValueRows'

// MobX store of the popup part of the Page Capture plugin: the Captures tab and the page a capture
// is read in. Refer to /doc/page_capture.md.
//
// Two things are asked from here, each of who keeps it:
//   the plugin's background part (host.call)   its config, the engines and the destinations, the
//                                              jobs: capturing and sending go on there when the
//                                              popup is closed
//   the tab cloud (host.popup.remote.api)      the captures kept there: listed, read, given to a
//                                              tab or to none, removed
//
// Everything the components draw lives here; they only send change attempts back.

// the modes of the tab Extract this plugin has parts in
export type CaptureMode = 'extract' | 'file' | 'destination' | 'option'
type MessageStatus = 'idle' | 'loading' | 'success' | 'error'

// a capture as the cloud answers it (doc/tab-cloud-data.md)
export interface CloudCapture {
  captureId: string
  state: string
  url: string
  title: string
  timeCaptureMs: number
  zoneMin: number
  tabId: string
  contentType: string
  sizeByte: number
  sizeStoredByte: number
  sha256: string
  engine: string
  note: string
  tab: { tabId: string, title: string, url: string, windowId: string, isTrashed: boolean } | null
}

export interface PickTab {
  tabId: string
  title: string
  url: string
  windowTitle: string
}

// the dialog a tab of the cloud is chosen in: for the captures selected (attach), or for the
// capture about to be made (capture)
export interface TabPickState {
  purpose: 'attach' | 'capture'
  filterText: string
  tabList: PickTab[]
  isLoading: boolean
  tabIdChosen: string
  errorText: string
  isApplying: boolean
}

export interface EndpointDraft {
  // '': a new endpoint
  id: string
  name: string
  config: DestinationHttpConfig
  // the fields and the headers, edited by rows
  fieldRows: NameValueRow[]
  headerRows: NameValueRow[]
  errorText: string
  errorField: string
  action: 'save' | 'test' | null
  testText: string
  testStatus: MessageStatus
}

export interface ViewerState {
  captureId: string
  status: 'loading' | 'ready' | 'error'
  errorText: string
  capture: CloudCapture | null
  // an object address of the page, shown in a frame that runs nothing
  pageUrl: string
}

const captureListPageSize = 2000
const storageKeyUploadOption = 'pageCaptureUploadOptionChecked'

async function gunzipOf(data: ArrayBuffer) {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).blob()
}

// A value of the engine's own options as its row shows it, and as a row typed is read: what
// reads as yes or no (true, false), a number or another json value is that; anything else is the
// text itself. So no row can be left as something the engine cannot be handed.
export function extraValueText(value: unknown) {
  return typeof value === 'string' ? value : JSON.stringify(value)
}

export function extraValueRead(text: string): unknown {
  const trimmed = text.trim()
  if (trimmed === '') return ''
  try {
    return JSON.parse(trimmed)
  } catch {
    return text
  }
}

function captureInfoOf(capture: CloudCapture): CaptureInfo {
  return {
    url: capture.url, title: capture.title, timeCaptureMs: capture.timeCaptureMs, zoneMin: capture.zoneMin,
    contentType: capture.contentType, sizeByte: capture.sizeByte, sha256: capture.sha256, engine: capture.engine
  }
}

export class CaptureStore implements PluginPopupStore {
  host: PluginPopupHost

  // what the background part answers
  config: CaptureConfig | null = null
  engineList: EngineState[] = []
  kindList: DestinationKindState[] = []
  jobList: CaptureJob[] = []
  isStateLoaded = false


  // the Capture mode: what is captured, where it goes
  tabCurrent: CaptureJobTab | null = null
  sourceMode: 'current' | 'selected' = 'current'
  // null: as the config says by default
  destinationIdsChecked: string[] | null = null
  // the capture is of this tab of the cloud (the destination Tab cloud)
  attachTab: { tabId: string, title: string } | null = null
  jobIdsSelected: string[] = []
  action: string | null = null
  messageStatus: MessageStatus = 'idle'
  messageText = ''

  // the In the Cloud mode: the captures the cloud keeps
  captureList: CloudCapture[] = []
  captureIdsSelected: string[] = []
  isCaptureLoading = false
  captureReadAt = 0
  countMax = 0
  byteTotal = 0
  filterText = ''
  // the captures of one tab alone
  filterTab: { tabId: string, title: string } | null = null
  cloudAction: string | null = null
  cloudMessageStatus: MessageStatus = 'idle'
  cloudMessageText = ''
  removeAskIdList: string[] | null = null

  tabPick: TabPickState | null = null
  endpointDraft: EndpointDraft | null = null
  // the endpoint asked to be removed
  endpointRemoveAskId: string | null = null
  optionMessageStatus: MessageStatus = 'idle'
  optionMessageText = ''
  // the upload panel's option "Capture each page", as last left
  isUploadOptionChecked = false

  viewer: ViewerState | null = null

  constructor(host: PluginPopupHost) {
    this.host = host
    makeAutoObservable(this, { host: false }, { autoBind: true })
  }

  get remote() {
    return this.host.popup.remote
  }

  async init() {
    const stored = await chrome.storage.local.get(storageKeyUploadOption)
    runInAction(() => { this.isUploadOptionChecked = stored[storageKeyUploadOption] === true })
    await Promise.all([this.stateLoad(), this.tabCurrentLoad()])
  }

  dispose() {
    if (this.viewer?.pageUrl) URL.revokeObjectURL(this.viewer.pageUrl)
  }

  // a change notice of the background part
  onChanged(what: string) {
    if (what === CHANGE.job || what === CHANGE.config) void this.stateLoad()
  }

  setMessage(status: MessageStatus, text: string) {
    this.messageStatus = status
    this.messageText = text
  }

  setCloudMessage(status: MessageStatus, text: string) {
    this.cloudMessageStatus = status
    this.cloudMessageText = text
  }

  setOptionMessage(status: MessageStatus, text: string) {
    this.optionMessageStatus = status
    this.optionMessageText = text
  }

  async stateLoad() {
    const result = await this.host.call<CapturePluginState>(METHOD.stateGet)
    runInAction(() => {
      if (result.code !== 0 || !result.data) {
        this.setMessage('error', result.message ?? 'The plugin did not answer')
        return
      }
      const jobCountDoneBefore = this.jobList.filter((job) => job.state === 'done').length
      this.config = result.data.config
      this.engineList = result.data.engineList
      this.kindList = result.data.kindList
      this.jobList = result.data.jobList
      this.isStateLoaded = true
      const jobIdSet = new Set(this.jobList.map((job) => job.jobId))
      this.jobIdsSelected = this.jobIdsSelected.filter((id) => jobIdSet.has(id))
      // a job done may have kept a capture in the cloud, and closed its tab: the captures are read
      // again when they are shown, the tab the reader is on now
      if (this.jobList.filter((job) => job.state === 'done').length !== jobCountDoneBefore) {
        this.captureReadAt = 0
        if (this.host.subtabModeGet() === 'file' || this.host.popup.configSubtabId === 'remote_subtab') void this.captureLoad()
        void this.tabCurrentLoad()
      }
      // "running in the background" is said only while something runs
      if (this.messageStatus === 'success' && this.jobCountRunning === 0) this.setMessage('idle', '')
    })
  }

  // the tab Extract was put into a mode
  onSubtabMode(modeId: string) {
    const mode = modeId as CaptureMode
    this.setOptionMessage('idle', '')
    if (mode === 'extract') void this.tabCurrentLoad()
    if (mode === 'file' && !this.captureReadAt && this.remote.isLoggedIn) void this.captureLoad()
  }

  // -------------------------------------------------------------------------
  // the Capture mode
  // -------------------------------------------------------------------------

  // the tab the reader was on before the popup opened
  async tabCurrentLoad() {
    const tabList = await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => [])
    runInAction(() => {
      const tab = tabList[0]
      this.tabCurrent = Number.isInteger(tab?.id)
        ? { tabSourceId: tab.id as number, url: tab.url ?? '', title: tab.title ?? '', favIconUrl: tab.favIconUrl ?? '' }
        : null
    })
  }

  // the tabs selected in the Search tab, in the order they were selected
  get tabsSelectedSearch(): CaptureJobTab[] {
    return this.host.popup.tabSearch.visibleSelectedItemsSelectOrder.map((tab) => ({
      tabSourceId: tab.tabSourceId, url: tab.url, title: tab.title, favIconUrl: ''
    }))
  }

  get tabsSource(): CaptureJobTab[] {
    if (this.sourceMode === 'selected') return this.tabsSelectedSearch
    return this.tabCurrent ? [this.tabCurrent] : []
  }

  setSourceMode(sourceMode: unknown) {
    if (sourceMode === 'current' || sourceMode === 'selected') this.sourceMode = sourceMode
  }

  get destinationList(): Destination[] {
    return this.config?.destinationList ?? []
  }

  get destinationIdsEffective() {
    const idSet = new Set(this.destinationList.map((one) => one.id))
    return (this.destinationIdsChecked ?? this.config?.destinationIdListDefault ?? []).filter((id) => idSet.has(id))
  }

  get isCloudChecked() {
    return this.destinationIdsEffective.includes(DESTINATION_ID_TAB_CLOUD)
  }

  destinationToggle(destinationId: string) {
    const idList = this.destinationIdsEffective
    this.destinationIdsChecked = idList.includes(destinationId)
      ? idList.filter((id) => id !== destinationId)
      : [...idList, destinationId]
  }

  setAttachTab(tab: { tabId: string, title: string } | null) {
    this.attachTab = tab
  }

  // why the Capture button cannot be pressed ('' when it can)
  get captureWhyNot() {
    if (!this.isStateLoaded) return 'Reading the plugin...'
    if (this.action) return 'Wait until the running action is done'
    if (this.tabsSource.length === 0) {
      return this.sourceMode === 'selected' ? 'Select tabs in the Search tab first' : 'No tab is open in the window you came from'
    }
    if (this.destinationIdsEffective.length === 0) return 'Choose where the file is sent'
    if (this.isCloudChecked && !this.remote.isLoggedIn) return 'Sign in first, or leave the Tab cloud out'
    return ''
  }

  async captureStart() {
    if (this.captureWhyNot) return false
    const cloudTab: CaptureCloudTab = this.isCloudChecked && this.attachTab
      ? { mode: 'attach', tabId: this.attachTab.tabId, windowId: null, tagIdList: [] }
      : { ...CLOUD_TAB_NONE }
    return this.jobsStart(this.tabsSource, this.destinationIdsEffective, cloudTab, false)
  }

  async jobsStart(tabList: CaptureJobTab[], destinationIdList: string[], cloudTab: CaptureCloudTab, isTabClosed: boolean) {
    this.action = 'start'
    this.setMessage('loading', tabList.length === 1 ? 'Starting...' : `Starting ${tabList.length} pages...`)
    const result = await this.host.call<{ jobList: CaptureJob[] }>(METHOD.captureStart, { tabList, destinationIdList, cloudTab, isTabClosed })
    await this.stateLoad()
    return runInAction(() => {
      this.action = null
      if (result.code !== 0) {
        this.setMessage('error', result.message ?? 'The page was not extracted')
        return false
      }
      this.setMessage('success', `${tabList.length === 1 ? 'The page is' : `${tabList.length} pages are`} being extracted in the background: this window may be closed`)
      return true
    })
  }

  // the newest first
  get jobListShown() {
    return [...this.jobList].reverse()
  }

  get jobCountRunning() {
    return this.jobList.filter((job) => job.state !== 'done' && job.state !== 'failed').length
  }

  get jobCountEnded() {
    return this.jobList.length - this.jobCountRunning
  }

  setJobIdsSelected(jobIds: string[]) {
    this.jobIdsSelected = jobIds
  }

  get jobsSelected() {
    const idSet = new Set(this.jobIdsSelected)
    return this.jobList.filter((job) => idSet.has(job.jobId))
  }

  async jobsRetry() {
    const failedList = this.jobsSelected.filter((job) => job.state === 'failed')
    for (const job of failedList) await this.host.call(METHOD.jobRetry, { jobId: job.jobId })
    await this.stateLoad()
  }

  // jobs that ended taken from the list: those selected, or all of them
  async jobsDismiss(isEvery: boolean) {
    await this.host.call(METHOD.jobDismiss, isEvery ? {} : { jobIdList: this.jobIdsSelected })
    await this.stateLoad()
  }

  // -------------------------------------------------------------------------
  // the upload panel's option "Capture each page"
  // -------------------------------------------------------------------------

  setUploadOptionChecked(isChecked: boolean) {
    this.isUploadOptionChecked = isChecked
    void chrome.storage.local.set({ [storageKeyUploadOption]: isChecked })
  }

  // the tabs asked to be uploaded are kept by jobs instead: each makes its tab of the cloud,
  // captures the page as a capture of that tab, and closes the browser tab when all of it is done
  async uploadRun(ask: PluginUploadAsk) {
    const isStarted = await this.jobsStart(
      ask.tabList.map((tab) => ({ tabSourceId: tab.tabSourceId, url: tab.url, title: tab.title, favIconUrl: '' })),
      [DESTINATION_ID_TAB_CLOUD],
      { mode: 'create', tabId: '', windowId: ask.windowId, tagIdList: ask.tagIdList },
      ask.isCloseOnSuccess
    )
    if (!isStarted) return { isOk: false, messageText: this.messageText }
    this.host.subtabShow('extract')
    return { isOk: true, messageText: `${ask.tabList.length} tab(s) are being kept in the cloud, each with a single HTML file: the Extract tab shows how far they are` }
  }

  // -------------------------------------------------------------------------
  // the In the Cloud mode
  // -------------------------------------------------------------------------

  async captureLoad() {
    if (this.isCaptureLoading) return false
    if (!this.remote.isLoggedIn) {
      this.setCloudMessage('error', SIGN_IN_FIRST)
      return false
    }
    this.isCaptureLoading = true
    const captureList: CloudCapture[] = []
    let cursor = ''
    let last: RemoteResult<{ captureList: CloudCapture[], cursor: string, countMax: number, byteTotal: number }>
    do {
      last = await this.remote.api(API.captureList, { cursor: cursor || null, limit: captureListPageSize })
      if (last.code !== 0 || !last.data) break
      captureList.push(...last.data.captureList)
      cursor = last.data.cursor
    } while (cursor)
    return runInAction(() => {
      this.isCaptureLoading = false
      if (last.code !== 0 || !last.data) {
        this.setCloudMessage('error', last.message ?? 'The files of the cloud were not read')
        return false
      }
      this.captureList = captureList
      this.countMax = last.data.countMax
      this.byteTotal = last.data.byteTotal
      this.captureReadAt = Date.now()
      const idSet = new Set(captureList.map((one) => one.captureId))
      this.captureIdsSelected = this.captureIdsSelected.filter((id) => idSet.has(id))
      if (this.cloudMessageStatus !== 'success') {
        this.setCloudMessage('idle', `${fileCountText(captureList.length)} in the cloud, ${sizeText(this.byteTotal)} (it keeps ${this.countMax} at most)`)
      }
      return true
    })
  }

  // read once, when something first needs it (the words on the tabs of the Remote tab)
  captureEnsure() {
    if (!this.captureReadAt && !this.isCaptureLoading && this.remote.isLoggedIn) void this.captureLoad()
  }

  get captureListVisible() {
    const text = this.filterText.trim().toLocaleLowerCase()
    const tabId = this.filterTab?.tabId ?? ''
    return this.captureList.filter((capture) => (
      (!tabId || capture.tabId === tabId) &&
      (!text || capture.title.toLocaleLowerCase().includes(text) || capture.url.toLocaleLowerCase().includes(text))
    ))
  }

  get captureCountByTabId() {
    const countByTabId = new Map<string, number>()
    for (const capture of this.captureList) {
      if (capture.tabId) countByTabId.set(capture.tabId, (countByTabId.get(capture.tabId) ?? 0) + 1)
    }
    return countByTabId
  }

  get capturesSelected() {
    const idSet = new Set(this.captureIdsSelected)
    return this.captureListVisible.filter((capture) => idSet.has(capture.captureId))
  }

  setFilterText(text: string) {
    this.filterText = text
  }

  setFilterTab(tab: { tabId: string, title: string } | null) {
    this.filterTab = tab
    this.captureIdsSelected = []
  }

  setCaptureIdsSelected(captureIds: string[]) {
    this.captureIdsSelected = captureIds
  }

  // the Captures tab shown on the captures of one tab of the cloud (the menu of the Remote tab)
  showCapturesOfTab(tabId: string) {
    const tab = this.remote.visibleItems.find((item) => item.id === tabId)
    this.filterTab = { tabId, title: tab?.title || tab?.url || tabId }
    this.captureIdsSelected = []
    this.host.subtabShow('file')
    void this.captureLoad()
  }

  async cloudRun(actionName: string, loadingText: string, work: () => Promise<{ code: number, message?: string }>, successText: () => string) {
    if (this.cloudAction) return false
    this.cloudAction = actionName
    this.setCloudMessage('loading', loadingText)
    let result: { code: number, message?: string }
    try {
      result = await work()
    } catch (error) {
      result = { code: -1, message: error instanceof Error ? error.message : String(error) }
    }
    // the list is read again before the action is said done: what is shown is what the cloud holds
    if (result.code === 0) await this.captureLoad()
    return runInAction(() => {
      this.cloudAction = null
      if (result.code !== 0) {
        this.setCloudMessage('error', result.message ?? `${actionName} failed`)
        return false
      }
      this.setCloudMessage('success', successText())
      return true
    })
  }

  // the bytes of a capture read from the cloud -> the page as one file
  async capturePageGet(captureId: string): Promise<RemoteResult<{ capture: CloudCapture, page: Blob }>> {
    const got = await this.remote.api<{ capture: CloudCapture, url: string }>(API.captureGet, { captureId })
    if (got.code !== 0 || !got.data) return { code: got.code, message: got.message }
    try {
      const read = await fetch(got.data.url)
      if (!read.ok) return { code: -1, message: `The page was not read (http ${read.status})` }
      const page = await gunzipOf(await read.arrayBuffer())
      return { code: 0, data: { capture: got.data.capture, page: new Blob([page], { type: `${got.data.capture.contentType || 'text/html'};charset=utf-8` }) } }
    } catch (error) {
      return { code: -9, message: `The page was not read: ${error instanceof Error ? error.message : String(error)}` }
    }
  }

  // a capture opened in a page of its own
  async captureOpen(captureId: string) {
    await chrome.tabs.create({ url: chrome.runtime.getURL(`popup/build/index.html?view=capture&captureId=${encodeURIComponent(captureId)}`) })
  }

  fileNameOfCapture(capture: CloudCapture) {
    const download = this.destinationList.find((one) => one.id === DESTINATION_ID_DOWNLOAD)
    return fileNameOf(downloadConfigNormalize(download?.config).fileNameTemplate, templateVarsOf(captureInfoOf(capture), { tabId: capture.tabId }))
  }

  // captures of the cloud saved as files of this machine, one after another
  async captureDownload(captureIdList: string[]) {
    let count = 0
    return this.cloudRun('download', 'Reading the pages from the cloud...', async () => {
      for (const captureId of captureIdList) {
        const got = await this.capturePageGet(captureId)
        if (got.code !== 0 || !got.data) return { code: got.code, message: got.message }
        const url = URL.createObjectURL(got.data.page)
        const link = document.createElement('a')
        link.href = url
        link.download = this.fileNameOfCapture(got.data.capture)
        document.body.appendChild(link)
        link.click()
        link.remove()
        setTimeout(() => URL.revokeObjectURL(url), 60000)
        count += 1
      }
      return { code: 0 }
    }, () => `${fileCountText(count)} downloaded`)
  }

  // captures given to a tab of the cloud, or to none
  async captureAttach(captureIdList: string[], tabId: string | null, tabTitle = '') {
    return this.cloudRun('attach', tabId ? 'Giving the files to the tab...' : 'Taking the files from their tabs...',
      () => this.remote.api(API.captureAttach, { captureIdList, tabId }),
      () => (tabId ? `${fileCountText(captureIdList.length)} now kept with the tab "${tabTitle}"` : `${fileCountText(captureIdList.length)} now kept on its own`))
  }

  async captureAddressCopy(captureList: CloudCapture[]) {
    const isCopied = await navigator.clipboard.writeText(captureList.map((capture) => capture.url).join('\n')).then(() => true, () => false)
    if (isCopied) this.setCloudMessage('success', captureList.length === 1 ? 'Its address was copied' : `${captureList.length} addresses were copied`)
    else this.setCloudMessage('error', 'The browser did not let the address be copied')
  }

  setRemoveAsk(captureIdList: string[] | null) {
    this.removeAskIdList = captureIdList
  }

  async captureRemove() {
    const idList = this.removeAskIdList
    if (!idList || idList.length === 0) return false
    const isOk = await this.cloudRun('remove', 'Removing...', () => this.remote.api(API.captureRemove, { captureIdList: idList }),
      () => `${fileCountText(idList.length)} removed from the cloud`)
    if (isOk) runInAction(() => { this.removeAskIdList = null })
    return isOk
  }

  // -------------------------------------------------------------------------
  // choosing a tab of the cloud
  // -------------------------------------------------------------------------

  tabPickOpen(purpose: 'attach' | 'capture') {
    this.tabPick = { purpose, filterText: '', tabList: [], isLoading: true, tabIdChosen: '', errorText: '', isApplying: false }
    void this.tabPickLoad()
  }

  tabPickClose() {
    if (this.tabPick?.isApplying) return
    this.tabPick = null
  }

  async tabPickLoad() {
    const [windowResult, tabResult] = await Promise.all([
      this.remote.api<{ windowList: Array<{ windowId: string, title: string }> }>(API.windowList),
      this.remote.api<{ tabList: Array<{ tabId: string, windowId: string, title: string, url: string }> }>(API.tabList, { limit: 2000 })
    ])
    runInAction(() => {
      if (!this.tabPick) return
      this.tabPick.isLoading = false
      if (tabResult.code !== 0 || !tabResult.data) {
        this.tabPick.errorText = tabResult.message ?? 'The tabs of the cloud were not read'
        return
      }
      const titleByWindowId = new Map((windowResult.data?.windowList ?? []).map((window) => [window.windowId, window.title]))
      this.tabPick.tabList = tabResult.data.tabList.map((tab) => ({
        tabId: tab.tabId, title: tab.title, url: tab.url, windowTitle: titleByWindowId.get(tab.windowId) ?? ''
      }))
    })
  }

  setTabPickFilterText(text: string) {
    if (this.tabPick) this.tabPick.filterText = text
  }

  // choosing is not doing: the tab is marked, the button of the dialog does it
  tabPickChoose(tabId: string) {
    if (this.tabPick && !this.tabPick.isApplying) this.tabPick.tabIdChosen = tabId
  }

  get tabPickListVisible() {
    const pick = this.tabPick
    if (!pick) return []
    const text = pick.filterText.trim().toLocaleLowerCase()
    return pick.tabList.filter((tab) => !text || tab.title.toLocaleLowerCase().includes(text) || tab.url.toLocaleLowerCase().includes(text))
  }

  get tabPickChosen() {
    return this.tabPick?.tabList.find((tab) => tab.tabId === this.tabPick?.tabIdChosen) ?? null
  }

  async tabPickApply() {
    const pick = this.tabPick
    const chosen = this.tabPickChosen
    if (!pick || !chosen || pick.isApplying) return false
    if (pick.purpose === 'capture') {
      this.attachTab = { tabId: chosen.tabId, title: chosen.title || chosen.url }
      this.tabPick = null
      return true
    }
    pick.isApplying = true
    const isOk = await this.captureAttach([...this.captureIdsSelected], chosen.tabId, chosen.title || chosen.url)
    runInAction(() => {
      if (!this.tabPick) return
      if (isOk) this.tabPick = null
      else {
        this.tabPick.isApplying = false
        this.tabPick.errorText = this.cloudMessageText
      }
    })
    return isOk
  }

  // -------------------------------------------------------------------------
  // the destinations
  // -------------------------------------------------------------------------

  kindLabel(kind: string) {
    return this.kindList.find((one) => one.kind === kind)?.label ?? kind
  }

  // what a destination is, in a line
  destinationSummary(destination: Destination) {
    if (destination.kind === KIND_HTTP) {
      const http = httpConfigNormalize(destination.config)
      return `${http.method} ${http.url} (${http.bodyKind === 'multipart' ? `a form, the page under "${http.fileField}"` : http.bodyKind === 'raw' ? 'the page as the body' : `json, the page under "${http.fileField}"`}${http.isGzip ? ', gzip' : ''})`
    }
    if (destination.id === DESTINATION_ID_DOWNLOAD) {
      const download = downloadConfigNormalize(destination.config)
      return `${download.folder ? `${download.folder}/` : ''}${download.fileNameTemplate}${download.isSaveAsShown ? ' (asks where each time)' : ''}`
    }
    return this.remote.isLoggedIn ? `the cloud of ${this.remote.loginDisplayName}` : SIGN_IN_FIRST
  }

  async configSet(patch: Partial<CaptureConfig>, successText = 'Saved') {
    const result = await this.host.call<{ config: CaptureConfig }>(METHOD.configSet, { patch: patch as Record<string, unknown> })
    return runInAction(() => {
      if (result.code !== 0 || !result.data) {
        this.setOptionMessage('error', result.message ?? 'The options were not saved')
        return false
      }
      this.config = result.data.config
      this.setOptionMessage('success', successText)
      return true
    })
  }

  async engineOptionSet(patch: Partial<EngineOption>) {
    if (!this.config) return false
    return this.configSet({ engineOption: { ...this.config.engineOption, ...patch } })
  }

  // what a capture started without a choice goes to (the menu of a page, the shortcut)
  async defaultToggle(destinationId: string) {
    if (!this.config) return false
    const idList = this.config.destinationIdListDefault
    return this.configSet({
      destinationIdListDefault: idList.includes(destinationId) ? idList.filter((id) => id !== destinationId) : [...idList, destinationId]
    })
  }

  async downloadConfigSet(patch: Record<string, unknown>) {
    const download = this.destinationList.find((one) => one.id === DESTINATION_ID_DOWNLOAD)
    if (!download) return false
    const result = await this.host.call<{ config: CaptureConfig }>(METHOD.destinationSave, {
      destination: { ...download, config: { ...download.config, ...patch } }
    })
    return runInAction(() => {
      if (result.code !== 0 || !result.data) {
        this.setOptionMessage('error', result.message ?? 'Not saved')
        return false
      }
      this.config = result.data.config
      this.setOptionMessage('success', 'Saved')
      return true
    })
  }

  // the engine's own options, a row each: its name (the row's id) and its value as a text
  get extraRows(): NameValueRow[] {
    return Object.entries(this.config?.engineOption.extra ?? {}).map(([name, value]) => ({ id: name, name, value: extraValueText(value) }))
  }

  // the rows as they would be, saved: each is one option of the engine by its own name
  async extraRowsSave(rows: NameValueRow[]) {
    const extra: Record<string, unknown> = {}
    for (const row of rows) extra[row.name] = row.value === '' && !(row.name in (this.config?.engineOption.extra ?? {})) ? true : extraValueRead(row.value)
    const isOk = await this.engineOptionSet({ extra })
    return { code: isOk ? 0 : -1, message: isOk ? '' : this.optionMessageText }
  }

  endpointDraftOpen(destination: Destination | null) {
    const config = destination ? httpConfigNormalize(destination.config) : httpConfigDefault()
    this.endpointDraft = {
      id: destination?.id ?? '',
      name: destination?.name ?? '',
      config,
      fieldRows: rowsOf(config.fieldList),
      headerRows: rowsOf(config.headerList),
      errorText: '',
      errorField: '',
      action: null,
      testText: '',
      testStatus: 'idle'
    }
  }

  endpointDraftClose() {
    if (this.endpointDraft?.action) return
    this.endpointDraft = null
  }

  setEndpointName(name: string) {
    if (this.endpointDraft) this.endpointDraft.name = name
  }

  setEndpointConfig(patch: Partial<DestinationHttpConfig>) {
    if (this.endpointDraft) this.endpointDraft.config = { ...this.endpointDraft.config, ...patch }
  }

  setEndpointRows(which: 'fieldRows' | 'headerRows', rows: NameValueRow[]) {
    if (this.endpointDraft) this.endpointDraft[which] = rows
    return { code: 0, message: '' }
  }

  // the draft as it would be saved
  endpointDestinationOf(draft: EndpointDraft): Destination {
    const listOf = (rows: NameValueRow[]) => rows.map((row) => ({ name: row.name, value: row.value }))
    const config = httpConfigNormalize({ ...draft.config, fieldList: listOf(draft.fieldRows), headerList: listOf(draft.headerRows) })
    return { id: draft.id, kind: KIND_HTTP, name: draft.name.trim(), config: { ...config } }
  }

  async endpointSave() {
    const draft = this.endpointDraft
    if (!draft || draft.action) return false
    draft.action = 'save'
    draft.errorText = ''
    draft.errorField = ''
    const result = await this.host.call<{ config: CaptureConfig, field?: string }>(METHOD.destinationSave, {
      destination: this.endpointDestinationOf(draft) as unknown as Record<string, unknown>
    })
    return runInAction(() => {
      if (!this.endpointDraft) return false
      this.endpointDraft.action = null
      if (result.code !== 0 || !result.data?.config) {
        this.endpointDraft.errorText = result.message ?? 'The endpoint was not saved'
        this.endpointDraft.errorField = String(result.data?.field ?? '')
        return false
      }
      this.config = result.data.config
      this.endpointDraft = null
      this.setOptionMessage('success', 'The endpoint is saved')
      return true
    })
  }

  // the endpoint as it is typed, tried with a test page of a few lines
  async endpointTest() {
    const draft = this.endpointDraft
    if (!draft || draft.action) return false
    draft.action = 'test'
    draft.testStatus = 'loading'
    draft.testText = 'Sending a test page...'
    const result = await this.host.call<{ status: number, answerText: string, linkUrl: string }>(METHOD.destinationTest, {
      destination: this.endpointDestinationOf(draft) as unknown as Record<string, unknown>
    })
    return runInAction(() => {
      if (!this.endpointDraft) return false
      this.endpointDraft.action = null
      const answerText = result.data?.answerText ? ` It answered: ${result.data.answerText}` : ''
      const linkText = result.data?.linkUrl ? ` The page would be at ${result.data.linkUrl}.` : ''
      this.endpointDraft.testStatus = result.code === 0 ? 'success' : 'error'
      this.endpointDraft.testText = `${result.message ?? ''}.${linkText}${answerText}`
      return result.code === 0
    })
  }

  setEndpointRemoveAsk(destinationId: string | null) {
    this.endpointRemoveAskId = destinationId
  }

  async endpointRemove() {
    const destinationId = this.endpointRemoveAskId
    if (!destinationId) return false
    const result = await this.host.call<{ config: CaptureConfig }>(METHOD.destinationRemove, { destinationId })
    return runInAction(() => {
      this.endpointRemoveAskId = null
      if (result.code !== 0 || !result.data) {
        this.setOptionMessage('error', result.message ?? 'The endpoint was not removed')
        return false
      }
      this.config = result.data.config
      this.destinationIdsChecked = null
      this.setOptionMessage('success', 'The endpoint is removed')
      return true
    })
  }

  // -------------------------------------------------------------------------
  // the page a capture is read in (?view=capture&captureId=...)
  // -------------------------------------------------------------------------

  async viewerLoad(captureId: string) {
    if (this.viewer?.pageUrl) URL.revokeObjectURL(this.viewer.pageUrl)
    this.viewer = { captureId, status: 'loading', errorText: '', capture: null, pageUrl: '' }
    // the page was just opened: the address of the cloud and the sign-in are being read
    await this.host.popup.remoteReady
    if (!this.remote.authInfo) await this.remote.authInfoFetch()
    const got = this.remote.isLoggedIn
      ? await this.capturePageGet(captureId)
      : { code: -7, message: 'Sign in to the tab cloud first (the Common tab of the popup of Tab Utils)' } as RemoteResult<{ capture: CloudCapture, page: Blob }>
    runInAction(() => {
      if (!this.viewer || this.viewer.captureId !== captureId) return
      if (got.code !== 0 || !got.data) {
        this.viewer.status = 'error'
        this.viewer.errorText = got.message ?? 'The page was not read'
        return
      }
      this.viewer.capture = got.data.capture
      this.viewer.pageUrl = URL.createObjectURL(got.data.page)
      this.viewer.status = 'ready'
      document.title = `${got.data.capture.title || got.data.capture.url} (extracted ${timeText(got.data.capture.timeCaptureMs, got.data.capture.zoneMin)})`
    })
  }

  viewerDownload() {
    const viewer = this.viewer
    if (!viewer?.capture || !viewer.pageUrl) return
    const link = document.createElement('a')
    link.href = viewer.pageUrl
    link.download = this.fileNameOfCapture(viewer.capture)
    document.body.appendChild(link)
    link.click()
    link.remove()
  }
}
