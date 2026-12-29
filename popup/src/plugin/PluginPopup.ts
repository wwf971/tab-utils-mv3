// What the popup part of a plugin gives the popup. A plugin is an optional part of the extension
// the reader turns on or off (/doc/plugin.md): its background part is known to the plugin host
// (/background/plugin-host.js), its popup part is one module of plugin/{id}/popup, loaded only
// while the plugin is on (pluginPopupList.ts names it).
//
// The popup knows a plugin by this shape alone. Everything a plugin adds stands in a place the
// popup offers:
//   subtab             parts of a tab of the popup: plugins that name one tab share it
//   viewByName         a page of its own, opened in a browser tab: popup/build/index.html?view={name}
//   uploadOption       an option of the upload panel (Search tab): checked, the tabs asked to be
//                      uploaded are handed to the plugin instead
//   remoteTabMenuList  entries of the menu of a tab of the cloud (Remote tab)
//   remoteTabBadgeList words shown on a tab of the cloud

import type { ComponentType } from 'react'
import type { TabItemBadge } from '@wwf971/tab-manage-frontend-common'
import type { PopupStore } from '../PopupStore'
import type { RemoteUploadTab } from '../remote/RemoteStore'

export interface PluginAnswer<T = Record<string, unknown>> {
  code: number
  message?: string
  data?: T
}

// what the popup hands the popup part of a plugin
export interface PluginPopupHost {
  pluginId: string
  // the stores of the popup: the tab cloud (popup.remote), the open tabs (popup.tabSearch), ...
  popup: PopupStore
  // a call of the plugin's background part
  call: <T = Record<string, unknown>>(method: string, params?: Record<string, unknown>) => Promise<PluginAnswer<T>>
  // the tab the plugin has its parts in shown, in a mode of it (the one it was in, when none is named)
  subtabShow: (modeId?: string) => void
  // the mode that tab is in
  subtabModeGet: () => string
}

// the store of a plugin's popup part: made when the plugin is on, disposed when it is turned off
export interface PluginPopupStore {
  init?: () => Promise<void> | void
  dispose?: () => void
  // a change notice of its background part ({ action: 'pluginChanged', pluginId, what, data })
  onChanged?: (what: string, data: unknown) => void
  // the tab the plugin has its parts in was put into a mode
  onSubtabMode?: (modeId: string) => void
}

// What a plugin puts into one mode of a tab. The parts of every plugin that names the tab stand in
// one order: a mode is where its first part is, and the parts of a mode are under one another.
export interface PluginSubtabPart<Store> {
  modeId: string
  // the words of the mode, said by one of its parts
  modeLabel?: (store: Store) => string
  order: number
  // isFirst: nothing stands over it in the mode
  Comp: ComponentType<{ store: Store, isFirst: boolean }>
}

export interface PluginUploadAsk {
  tabList: RemoteUploadTab[]
  // the window of the cloud the tabs go into; null: a new one
  windowId: string | null
  tagIdList: string[]
  isCloseOnSuccess: boolean
}

export interface PluginUploadOption<Store> {
  id: string
  labelText: string
  // the plugin keeps whether it is checked (as the reader last left it)
  isChecked: (store: Store) => boolean
  onCheck: (store: Store, isChecked: boolean) => void
  // why it cannot be checked now ('' when it can)
  whyNot: (store: Store) => string
  // the label of the upload button while the option is checked
  buttonText: (count: number) => string
  run: (store: Store, ask: PluginUploadAsk) => Promise<{ isOk: boolean, messageText: string }>
}

export interface PluginRemoteTabMenu<Store> {
  id: string
  labelText: (store: Store, tabId: string) => string
  onClick: (store: Store, tabId: string) => void
}

export interface PluginPopup<Store extends PluginPopupStore = PluginPopupStore> {
  id: string
  storeMake: (host: PluginPopupHost) => Store
  subtab?: {
    // the tab: the same id and name in every plugin that shares it
    tabId: string
    name: string
    partList: Array<PluginSubtabPart<Store>>
  }
  viewByName?: Record<string, ComponentType<{ store: Store }>>
  uploadOption?: PluginUploadOption<Store>
  remoteTabMenuList?: Array<PluginRemoteTabMenu<Store>>
  remoteTabBadgeList?: (store: Store, tabId: string) => TabItemBadge[]
}

// the id of a tab of plugins among the tabs of the popup
export function pluginSubtabId(tabId: string) {
  return `plugin_${tabId}_subtab`
}
