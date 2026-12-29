import { makeAutoObservable, runInAction } from 'mobx'
import type { ComponentType } from 'react'
import type { TabItemBadge } from '@wwf971/tab-manage-frontend-common'
import type { PopupStore } from '../PopupStore'
import { pluginPopupLoaderById } from './pluginPopupList'
import { pluginSubtabId, type PluginAnswer, type PluginPopup, type PluginPopupStore, type PluginSubtabPart, type PluginUploadAsk } from './PluginPopup'

// MobX store of the plugins as the popup sees them (/doc/plugin.md): which the build holds, which
// are on, and the popup parts of those that are on. The background is the source of truth (the
// plugin host, /background/plugin-host.js): this store asks it, and reads the list again when it is
// told of a change.
//
// Turning a plugin on asks the browser for what the plugin needs, from the click itself (the
// browser asks the reader only then); turning it off gives it back.

export interface PluginInfo {
  id: string
  name: string
  says: string
  permission: { permissions: string[], origins: string[] }
  dataCollectionList: string[]
  isEnabled: boolean
  isPermissionGranted: boolean
  isStarted: boolean
  startError: string
}

interface PluginLoaded {
  popup: PluginPopup<any>
  store: PluginPopupStore
}

// a tab of the popup as the plugins that are on make it
export interface PluginSubtabView {
  // among the tabs of the popup
  id: string
  tabId: string
  name: string
  pluginIdList: string[]
  modeList: Array<{ id: string, labelText: string }>
}

// what a permission of the browser means, in words
const permissionTextByName: Record<string, string> = {
  scripting: 'run its script in a page',
  downloads: 'save files to the download folder',
  '<all_urls>': 'read the pages of every site'
}

export function permissionTextList(plugin: PluginInfo) {
  return [...plugin.permission.origins, ...plugin.permission.permissions].map((name) => permissionTextByName[name] ?? name)
}

export class PluginStore {
  popup: PopupStore
  pluginList: PluginInfo[] = []
  isLoaded = false
  // the plugin being turned on or off
  pluginIdBusy: string | null = null
  messageStatus: 'idle' | 'loading' | 'success' | 'error' = 'idle'
  messageText = ''
  // the popup parts loaded: of the plugins that are on
  loadedById = new Map<string, PluginLoaded>()
  loadingIdSet = new Set<string>()
  // the mode each tab of plugins is in, by the id of the tab
  modeIdByTabId: Record<string, string> = {}

  constructor(popup: PopupStore) {
    this.popup = popup
    makeAutoObservable(this, { popup: false, loadingIdSet: false }, { autoBind: true })
  }

  async init() {
    await this.load()
  }

  dispose() {
    for (const loaded of this.loadedById.values()) loaded.store.dispose?.()
    this.loadedById.clear()
  }

  setMessage(status: 'idle' | 'loading' | 'success' | 'error', text: string) {
    this.messageStatus = status
    this.messageText = text
  }

  async load() {
    let result: PluginAnswer<{ pluginList: PluginInfo[] }> | undefined
    try {
      result = await chrome.runtime.sendMessage({ action: 'pluginList' })
    } catch (error) {
      result = { code: -9, message: error instanceof Error ? error.message : String(error) }
    }
    runInAction(() => {
      this.isLoaded = true
      if (result?.code !== 0 || !result.data) {
        this.pluginList = []
        return
      }
      this.pluginList = result.data.pluginList
    })
    await this.popupSync()
  }

  // the popup part of each plugin that is on loaded and started; of one turned off, disposed
  async popupSync() {
    const startedIdSet = new Set(this.pluginList.filter((plugin) => plugin.isStarted).map((plugin) => plugin.id))
    for (const [pluginId, loaded] of [...this.loadedById.entries()]) {
      if (startedIdSet.has(pluginId)) continue
      loaded.store.dispose?.()
      runInAction(() => { this.loadedById.delete(pluginId) })
    }
    for (const pluginId of startedIdSet) {
      const loader = pluginPopupLoaderById[pluginId]
      if (!loader || this.loadedById.has(pluginId) || this.loadingIdSet.has(pluginId)) continue
      this.loadingIdSet.add(pluginId)
      try {
        const module = await loader()
        const popup = module.pluginPopup
        const store = popup.storeMake({
          pluginId,
          popup: this.popup,
          call: (method, params = {}) => this.call(pluginId, method, params),
          subtabShow: (modeId) => {
            if (!popup.subtab) return
            this.popup.setConfigSubtabId(pluginSubtabId(popup.subtab.tabId))
            if (modeId) this.subtabModeSet(popup.subtab.tabId, modeId)
          },
          subtabModeGet: () => (popup.subtab ? this.subtabModeGet(popup.subtab.tabId) : '')
        })
        runInAction(() => { this.loadedById.set(pluginId, { popup, store }) })
        await store.init?.()
      } catch (error) {
        console.error(`The popup part of the plugin ${pluginId} did not load`, error)
      } finally {
        this.loadingIdSet.delete(pluginId)
      }
    }
  }

  async call<T = Record<string, unknown>>(pluginId: string, method: string, params: Record<string, unknown> = {}): Promise<PluginAnswer<T>> {
    try {
      const result = await chrome.runtime.sendMessage({ action: 'pluginCall', pluginId, method, params }) as PluginAnswer<T> | undefined
      return result && typeof result.code === 'number' ? result : { code: -9, message: 'The background of the extension answered nothing' }
    } catch (error) {
      return { code: -9, message: error instanceof Error ? error.message : String(error) }
    }
  }

  // Called from a click: the browser asks the reader for a permission only then, so the question is
  // put before anything is awaited.
  async enableSet(pluginId: string, isEnabled: boolean) {
    const plugin = this.pluginList.find((one) => one.id === pluginId)
    if (!plugin || this.pluginIdBusy !== null) return false
    let grantPromise: Promise<boolean> = Promise.resolve(true)
    if (isEnabled && (plugin.permission.permissions.length > 0 || plugin.permission.origins.length > 0)) {
      // plain lists: what the store holds is observed, and the browser takes arrays alone
      const asked: Record<string, unknown> = { permissions: [...plugin.permission.permissions], origins: [...plugin.permission.origins] }
      // Firefox: the data the plugin sends away is asked with it, when the manifest says it may be
      const gecko = (chrome.runtime.getManifest() as unknown as {
        browser_specific_settings?: { gecko?: { data_collection_permissions?: { optional?: string[] } } }
      }).browser_specific_settings?.gecko
      const dataList = plugin.dataCollectionList.filter((one) => gecko?.data_collection_permissions?.optional?.includes(one))
      if (dataList.length > 0) asked.data_collection = dataList
      try {
        grantPromise = Promise.resolve(chrome.permissions.request(asked as chrome.permissions.Permissions)).catch(() => false)
      } catch (error) {
        console.error(`The browser did not take the question for ${plugin.name}`, error)
        grantPromise = Promise.resolve(false)
      }
    }
    this.pluginIdBusy = pluginId
    this.setMessage('loading', isEnabled ? `Turning ${plugin.name} on...` : `Turning ${plugin.name} off...`)
    const isGranted = await grantPromise
    if (!isGranted) {
      runInAction(() => {
        this.pluginIdBusy = null
        this.setMessage('error', `${plugin.name} stays off: the browser was not allowed to ${permissionTextList(plugin).join(', ')}`)
      })
      return false
    }
    let result: PluginAnswer<{ plugin: PluginInfo }>
    try {
      result = await chrome.runtime.sendMessage({ action: 'pluginEnableSet', pluginId, isEnabled })
    } catch (error) {
      result = { code: -9, message: error instanceof Error ? error.message : String(error) }
    }
    await this.load()
    return runInAction(() => {
      this.pluginIdBusy = null
      if (result?.code !== 0) {
        this.setMessage('error', result?.message ?? `${plugin.name} was not turned ${isEnabled ? 'on' : 'off'}`)
        return false
      }
      const isAsking = plugin.permission.permissions.length > 0 || plugin.permission.origins.length > 0
      this.setMessage('success', isEnabled
        ? `${plugin.name} is on`
        : `${plugin.name} is off${isAsking ? ': the browser took back what it had granted' : ''}`)
      // a tab no other plugin has a part in is gone with it
      if (!isEnabled && this.popup.configSubtabId.startsWith('plugin_') && !this.subtabList.some((one) => one.id === this.popup.configSubtabId)) {
        this.popup.setConfigSubtabId('common_subtab')
      }
      return true
    })
  }

  handleRuntimeMessage(message: { action?: string, pluginId?: string, what?: string, data?: unknown }) {
    if (message?.action !== 'pluginChanged') return
    // the host itself: a permission was given or taken in the browser's own settings
    if (!message.pluginId) {
      void this.load()
      return
    }
    this.loadedById.get(message.pluginId)?.store.onChanged?.(String(message.what ?? ''), message.data)
  }

  storeGet(pluginId: string) {
    return this.loadedById.get(pluginId)?.store ?? null
  }

  // the tab of a plugin shown (from the Plugins list: where a plugin that is on is found)
  subtabShow(subtabId: string) {
    this.popup.setConfigSubtabId(subtabId)
  }

  // what the plugins that are on put into tabs of the popup, in its order
  get subtabPartAll() {
    const partAll: Array<{ pluginId: string, tabId: string, tabName: string, store: PluginPopupStore, part: PluginSubtabPart<any> }> = []
    for (const [pluginId, loaded] of this.loadedById.entries()) {
      const subtab = loaded.popup.subtab
      if (!subtab) continue
      for (const part of subtab.partList) partAll.push({ pluginId, tabId: subtab.tabId, tabName: subtab.name, store: loaded.store, part })
    }
    return partAll.sort((one, other) => one.part.order - other.part.order)
  }

  // the tabs the plugins that are on add to the popup
  get subtabList() {
    const list: PluginSubtabView[] = []
    for (const { pluginId, tabId, tabName, store, part } of this.subtabPartAll) {
      let subtab = list.find((one) => one.tabId === tabId)
      if (!subtab) {
        subtab = { id: pluginSubtabId(tabId), tabId, name: tabName, pluginIdList: [], modeList: [] }
        list.push(subtab)
      }
      if (!subtab.pluginIdList.includes(pluginId)) subtab.pluginIdList.push(pluginId)
      const labelText = part.modeLabel?.(store) ?? ''
      const mode = subtab.modeList.find((one) => one.id === part.modeId)
      if (!mode) subtab.modeList.push({ id: part.modeId, labelText: labelText || part.modeId })
      else if (labelText && mode.labelText === mode.id) mode.labelText = labelText
    }
    return list
  }

  subtabGet(tabId: string) {
    return this.subtabList.find((one) => one.tabId === tabId) ?? null
  }

  // the mode a tab is in: the one chosen, else its first (a mode of a plugin turned off is no more)
  subtabModeGet(tabId: string) {
    const modeList = this.subtabGet(tabId)?.modeList ?? []
    const chosen = this.modeIdByTabId[tabId]
    return modeList.some((mode) => mode.id === chosen) ? chosen : modeList[0]?.id ?? ''
  }

  subtabModeSet(tabId: string, modeId: string) {
    this.modeIdByTabId = { ...this.modeIdByTabId, [tabId]: modeId }
    for (const loaded of this.loadedById.values()) {
      if (loaded.popup.subtab?.tabId === tabId) loaded.store.onSubtabMode?.(modeId)
    }
  }

  subtabPartList(tabId: string, modeId: string) {
    return this.subtabPartAll
      .filter((one) => one.tabId === tabId && one.part.modeId === modeId)
      .map((one) => ({ key: `${one.pluginId}:${one.part.order}`, store: one.store, Comp: one.part.Comp as ComponentType<{ store: unknown, isFirst: boolean }> }))
  }

  // a page of a plugin (?view=name) -> its component and the plugin's store
  viewGet(viewName: string): { Comp: ComponentType<{ store: unknown }>, store: PluginPopupStore } | null {
    for (const loaded of this.loadedById.values()) {
      const Comp = loaded.popup.viewByName?.[viewName]
      if (Comp) return { Comp: Comp as ComponentType<{ store: unknown }>, store: loaded.store }
    }
    return null
  }

  // the options the plugins add to the upload panel
  get uploadOptionList() {
    const list: Array<{ pluginId: string, id: string, labelText: string, isChecked: boolean, whyNot: string, buttonText: (count: number) => string }> = []
    for (const [pluginId, loaded] of this.loadedById.entries()) {
      const option = loaded.popup.uploadOption
      if (!option) continue
      const whyNot = option.whyNot(loaded.store)
      list.push({
        pluginId, id: option.id, labelText: option.labelText, isChecked: option.isChecked(loaded.store) && !whyNot, whyNot, buttonText: option.buttonText
      })
    }
    return list
  }

  uploadOptionCheck(pluginId: string, isChecked: boolean) {
    const loaded = this.loadedById.get(pluginId)
    loaded?.popup.uploadOption?.onCheck(loaded.store, isChecked)
  }

  async uploadOptionRun(pluginId: string, ask: PluginUploadAsk) {
    const loaded = this.loadedById.get(pluginId)
    if (!loaded?.popup.uploadOption) return { isOk: false, messageText: 'The plugin is not on any more' }
    return loaded.popup.uploadOption.run(loaded.store, ask)
  }

  // the entries the plugins add to the menu of a tab of the cloud
  remoteTabMenuList(tabId: string) {
    const list: Array<{ id: string, label: string, onClick: () => void }> = []
    for (const [pluginId, loaded] of this.loadedById.entries()) {
      for (const menu of loaded.popup.remoteTabMenuList ?? []) {
        list.push({
          id: `plugin:${pluginId}:${menu.id}`,
          label: menu.labelText(loaded.store, tabId),
          onClick: () => menu.onClick(loaded.store, tabId)
        })
      }
    }
    return list
  }

  remoteTabBadgeList(tabId: string): TabItemBadge[] {
    const list: TabItemBadge[] = []
    for (const loaded of this.loadedById.values()) {
      list.push(...(loaded.popup.remoteTabBadgeList?.(loaded.store, tabId) ?? []))
    }
    return list
  }
}
