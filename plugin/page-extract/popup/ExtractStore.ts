import { makeAutoObservable, runInAction } from 'mobx'
import type { PluginPopupHost, PluginPopupStore } from '../../../popup/src/plugin/PluginPopup'
import { STORAGE_ENDPOINT, STORAGE_SESSION } from '../../../popup/src/remote/RemoteSessionStorage'
import { SIGN_IN_FIRST } from '../../../popup/src/remote/signInText'
import { METHOD, PLUGIN_ID_CAPTURE, type CloudState } from '../shared/ExtractType'

// MobX store of the Extract tab of the popup (ExtractPanel.tsx): the tab the reader came from,
// whether everything a page is extracted with is there (the plugin Page Capture on, the tab cloud
// signed in), and the press that opens the page of the plugin on that tab. The work itself is the
// page's: the popup may close.

export interface ExtractTab {
  tabId: number
  title: string
  url: string
  favIconUrl: string
}

export class ExtractStore implements PluginPopupStore {
  host: PluginPopupHost
  tabCurrent: ExtractTab | null = null
  cloud: CloudState | null = null
  action: 'extract' | 'open' | null = null
  messageStatus: 'idle' | 'loading' | 'success' | 'error' = 'idle'
  messageText = ''

  constructor(host: PluginPopupHost) {
    this.host = host
    makeAutoObservable(this, { host: false }, { autoBind: true })
  }

  async init() {
    chrome.storage?.onChanged?.addListener(this.onStorageChanged)
    await Promise.all([this.tabCurrentLoad(), this.cloudLoad()])
  }

  dispose() {
    chrome.storage?.onChanged?.removeListener(this.onStorageChanged)
  }

  // signed in or out, or another cloud, in this popup or another page: asked again
  onStorageChanged(changes: Record<string, chrome.storage.StorageChange>, area: string) {
    if (area === 'local' && (STORAGE_SESSION in changes || STORAGE_ENDPOINT in changes)) void this.cloudLoad()
  }

  get isSignInNeeded() {
    return this.cloud?.isReady === false && this.cloud.reason === 'signedOut'
  }

  // the tab the reader was on before the popup opened
  async tabCurrentLoad() {
    const tabList = await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => [])
    runInAction(() => {
      const tab = tabList[0]
      this.tabCurrent = Number.isInteger(tab?.id)
        ? { tabId: tab.id as number, title: tab.title ?? '', url: tab.url ?? '', favIconUrl: tab.favIconUrl ?? '' }
        : null
    })
  }

  async cloudLoad() {
    const result = await this.host.call<CloudState>(METHOD.cloudState)
    runInAction(() => {
      this.cloud = result.code === 0 && result.data ? result.data : { isReady: false, reason: 'down', userName: '', endpointUrl: '', message: result.message ?? '' }
    })
  }

  // Page Capture is what captures the page of a tab
  get capturePlugin() {
    return this.host.popup.plugin.pluginList.find((plugin) => plugin.id === PLUGIN_ID_CAPTURE) ?? null
  }

  get isCaptureOn() {
    return Boolean(this.capturePlugin?.isStarted)
  }

  // why the page of the tab cannot be extracted now ('' when it can)
  get extractWhyNot() {
    if (!this.tabCurrent) return 'No tab is open in the window you came from'
    if (!/^https?:/i.test(this.tabCurrent.url)) return 'Only a page of the web is extracted: this tab shows a page of the browser itself'
    if (!this.capturePlugin) return 'This build cannot read a page: it holds no plugin that does'
    if (!this.isCaptureOn) return 'Allow extracting pages first'
    if (this.cloud && !this.cloud.isReady) {
      return this.cloud.reason === 'signedOut'
        ? SIGN_IN_FIRST
        : `The tab cloud was not reached${this.cloud.message ? `: ${this.cloud.message}` : ''}`
    }
    return ''
  }

  setMessage(status: ExtractStore['messageStatus'], text: string) {
    this.messageStatus = status
    this.messageText = text
  }

  // the page of the plugin opened on the tab: there the tab is captured and its recipes are run
  async extractCurrent() {
    if (this.extractWhyNot || !this.tabCurrent || this.action) return false
    this.action = 'extract'
    this.setMessage('loading', 'Opening the page...')
    const result = await this.host.call(METHOD.pageOpen, { tabId: this.tabCurrent.tabId })
    return runInAction(() => {
      this.action = null
      if (result.code !== 0) this.setMessage('error', result.message ?? 'The page was not opened')
      else this.setMessage('success', 'Opened beside the tab: the page is extracted there')
      return result.code === 0
    })
  }

  // the workbench as a whole: captures, extract tasks, recipes, results
  async workbenchOpen() {
    if (this.action) return false
    this.action = 'open'
    const result = await this.host.call(METHOD.pageOpen, {})
    return runInAction(() => {
      this.action = null
      if (result.code !== 0) this.setMessage('error', result.message ?? 'The page was not opened')
      return result.code === 0
    })
  }

  // Called from a click: the browser asks for what Page Capture needs only then
  async captureTurnOn() {
    const isOn = await this.host.popup.plugin.enableSet(PLUGIN_ID_CAPTURE, true)
    if (!isOn) this.setMessage('error', 'The browser was not allowed what it needs: nothing is extracted')
    else this.setMessage('idle', '')
    return isOn
  }

  // the tab Extract was put into a mode: the tab the reader is on now
  onSubtabMode(modeId: string) {
    if (modeId === 'extract') void this.tabCurrentLoad()
  }

  // a change of a plugin (Page Capture turned on or off) is read by the popup's own list
  onChanged() {
    void this.cloudLoad()
  }
}
