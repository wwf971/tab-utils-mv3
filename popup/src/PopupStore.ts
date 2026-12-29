import { makeAutoObservable, runInAction } from 'mobx'
import type {
  SnapshotDetailData,
  SnapshotListItem,
  SnapshotMessageState,
  SnapshotViewSearchData,
  SnapshotWindowData
} from '@wwf971/tab-manage-frontend-common'
import {
  TabSearchCore,
  createLiveTabQuerySource,
  createWindowsTabQuerySource
} from './TabSearchCore'
import { TabBringCore, type TabBringRef } from './TabBringCore'
import { SIGN_IN_FIRST } from './remote/signInText'
import { RemoteStore, type RemoteUploadTab } from './remote/RemoteStore'
import { DuplicateStore } from './duplicate/DuplicateStore'
import { BookmarkStore } from './bookmark/BookmarkStore'
import { SnapshotCloudStore } from './snapshot-cloud/SnapshotCloudStore'
import { PluginStore } from './plugin/PluginStore'
import { formatDuration, parseDuration } from './durationText'

// Result of a cleaning policy edit, in the shape MetadataKeyValues expects.
export interface EditResult {
  code: number
  message: string
}

// Row id of a cleaning policy tier in the policy editor: its age limit in
// minutes, or this id for the last tier, which has no age limit.
export const retentionRowIdOlder = 'older'

// One tab as the clipboard copy operations see it (refer to copyTabsText).
export interface TabCopyItem {
  tabSourceId: number
  title: string
  url: string
}

export interface RetentionTier {
  ageMaxMinute: number | null
  spacingMinMinute: number
}

export interface SnapshotConfig {
  isSnapshotEnabled: boolean
  isEventLogEnabled: boolean
  snapshotIntervalMinute: number
  cleanIntervalMinute: number
  isPrivateIncluded: boolean
  isTabGroupIncluded: boolean
  isTabSelectionIncluded: boolean
  tabUrlEventIntervalSecond: number
  storageWarningByte: number
  retentionTiers: RetentionTier[]
}

export interface SnapshotMaintenance {
  snapshotCount: number
  eventCount: number
  snapshotStorageByte: number
  eventStorageByte: number
  storageTotalByte: number
  isStorageWarning: boolean
  snapshotLastErrorText: string | null
}

interface SnapshotState {
  config: SnapshotConfig
  snapshots: SnapshotListItem[]
  maintenance: SnapshotMaintenance
}

export interface RecoveryEvent {
  eventId?: string
  eventSequence: number
  eventAtText?: string
  eventType: string
  [key: string]: unknown
}

export interface RecoveryMessage {
  messageId: string
  level: 'log' | 'warning' | 'error'
  code: string
  text: string
  eventSequence: number | null
  eventType: string | null
}

// The recovery source snapshot is the complete stored snapshot object, so it
// also carries the event cutoff used by target-based replay.
export interface RecoverySnapshotData extends SnapshotDetailData {
  eventSequenceCutoff?: number
}

interface RecoveryData {
  snapshot: RecoverySnapshotData
  events: RecoveryEvent[]
  stateRecovered?: SnapshotDetailData
  messages: RecoveryMessage[]
  eventSequenceLast: number
}

// Target-based replay: replay to {offsetStep} step of the (last) {indexNth}-th
// {eventType} event. The two simple modes, replay to last step and replay to
// one selected step, do not use this target; they pass their end sequence to
// replayRecovery directly.
export type RecoveryReplayMode = 'last' | 'selected' | 'target'

export interface RecoveryReplayTarget {
  eventType: string
  isFromLast: boolean
  indexNth: number
  offsetStep: number
}

export const recoveryReplayTargetDefault: RecoveryReplayTarget = {
  eventType: 'windowRemoved',
  isFromLast: true,
  indexNth: 1,
  offsetStep: -1
}

export const tabContextCountSideDefault = 10
export const recoveryEventColCountDefault = 2

export type SearchWorkspaceMode = 'search' | 'all' | 'selected' | 'current'
export type TabSearchViewMode = 'list' | 'window'
export const tabSearchViewModeDefault: TabSearchViewMode = 'list'

const snapshotConfigDefault: SnapshotConfig = {
  isSnapshotEnabled: true,
  isEventLogEnabled: true,
  snapshotIntervalMinute: 5,
  cleanIntervalMinute: 10,
  isPrivateIncluded: false,
  isTabGroupIncluded: true,
  isTabSelectionIncluded: true,
  tabUrlEventIntervalSecond: 10,
  storageWarningByte: 8388608,
  retentionTiers: [
    { ageMaxMinute: 60, spacingMinMinute: 4 },
    { ageMaxMinute: 1440, spacingMinMinute: 55 },
    { ageMaxMinute: 10080, spacingMinMinute: 1380 },
    { ageMaxMinute: 43200, spacingMinMinute: 10020 },
    { ageMaxMinute: null, spacingMinMinute: 43140 }
  ]
}

const maintenanceDefault: SnapshotMaintenance = {
  snapshotCount: 0,
  eventCount: 0,
  snapshotStorageByte: 0,
  eventStorageByte: 0,
  storageTotalByte: 0,
  isStorageWarning: false,
  snapshotLastErrorText: null
}

const snapshotMessageIdle: SnapshotMessageState = {
  status: 'idle',
  messageText: ''
}

const snapshotListColWidthDefault = {
  snapshot: 150,
  pinned: 62,
  windows: 48,
  tabs: 50,
  size: 72
}

export class PopupStore {
  isLoading = true
  isMoveNewTabNextToCurrentEnabled = true
  badgeTabCounts = ['currentWindow', 'total']
  configSubtabId = 'search_subtab'

  snapshotConfig = snapshotConfigDefault
  snapshotMaintenance = maintenanceDefault
  snapshots: SnapshotListItem[] = []
  snapshotIdsSelected: string[] = []
  snapshotAction: string | null = null
  snapshotMessageState: SnapshotMessageState = snapshotMessageIdle
  snapshotDetailIds: string[] = []
  snapshotTabActiveId = 'snapshot-list'
  // Selected row of the cleaning policy editor (refer to retentionRows).
  retentionRowIdSelected: string | null = null
  snapshotById = new Map<string, SnapshotDetailData>()
  snapshotDetailIdLoading = new Set<string>()
  isBatchRestore = true
  windowSourceIdSelectedBySnapshotId = new Map<string, number | null>()
  tabIdsSelectedBySnapshotId = new Map<string, string[]>()
  buttonOffsetLeftById = new Map<string, number>()
  folderColWidthByIdByViewId = new Map<string, Record<string, number>>([
    ['snapshot-list', { ...snapshotListColWidthDefault }]
  ])
  recoverySnapshot: RecoverySnapshotData | null = null
  recoveryEvents: RecoveryEvent[] = []
  recoveryCalculatedSnapshot: SnapshotDetailData | null = null
  recoveryMessages: RecoveryMessage[] = []
  recoveryEventSequenceLast: number | null = null
  recoveryEventSequenceSelected: number | null = null
  recoveryEventColCount = recoveryEventColCountDefault
  recoveryPhase: 'empty' | 'source' | 'replayed' | 'restored' = 'empty'
  // Which end-event rule the first-line radios currently use.
  recoveryReplayMode: RecoveryReplayMode = 'last'
  // Parameters of target-based replay; refer to RecoveryReplayTarget.
  recoveryReplayTarget: RecoveryReplayTarget = { ...recoveryReplayTargetDefault }
  // Config option: replay immediately after the user edits a target parameter.
  isRecoveryReplayRealtime = true
  // The events table can be opened enlarged in an in-popup overlay.
  isRecoveryEventPopupOpen = false
  isRecoveryUpdateListening = false
  recoveryRefreshTimeoutId: ReturnType<typeof setTimeout> | null = null
  recoveryTargetReplayTimeoutId: ReturnType<typeof setTimeout> | null = null
  // Configured tab count on each side of the center tab. Loading more also
  // extends the loaded range by this count.
  tabContextCountSide = tabContextCountSideDefault
  // Top-level panel mode. Full display is separate from search-result views.
  searchWorkspaceMode: SearchWorkspaceMode = 'search'
  // The currently active tab shown by the 'current' mode, loaded when the
  // mode is entered or refreshed.
  tabCurrentActive: {
    tabSourceId: number
    title: string
    url: string
    favIconUrl: string
  } | null = null
  isTabCurrentLoading = false
  // Inside search mode, results can be one list or grouped by window.
  searchViewCurrent: TabSearchViewMode = tabSearchViewModeDefault
  // Configured default view, applied when the popup opens.
  searchViewDefault: TabSearchViewMode = tabSearchViewModeDefault
  // Window chosen in the window-view sidebar of the Search tab.
  searchWindowSourceIdSelected: number | null = null
  // Complete live windows/tabs tree shown by the 'all' view of the Search tab.
  windowsAll: SnapshotWindowData[] = []
  isWindowsAllLoading = false
  windowsAllRefreshTimeoutId: ReturnType<typeof setTimeout> | null = null
  // Entering 'all'/'selected' keeps the heavy windows tree unmounted until the
  // initial load finishes; the panel shows a spinning circle in its place, so
  // the popup never appears frozen (refer to SearchPanel).
  isWindowsAllEnterPending = false
  // Target of an in-flight window switch inside the 'all'/'selected' modes.
  // The switch commits after one painted spinner frame (refer to
  // setWindowSourceIdSelectedAllView).
  windowSourceIdPendingAllView: number | null = null
  // Window and tab rows chosen in the 'all' view.
  windowSourceIdSelectedAllView: number | null = null
  tabIdsSelectedAllView: string[] = []
  // Search over the live browser state, shown in the Search tab.
  tabSearch = new TabSearchCore({
    source: createLiveTabQuerySource(),
    getContextCountSide: () => this.tabContextCountSide,
    searchLimit: 100
  })
  // Search over one loaded snapshot, shown in that snapshot's detail tab.
  snapshotSearchById = new Map<string, TabSearchCore>()
  // Bring-tabs popup, opened from the right-click menu of the Search tab.
  // Refer to TabBringCore for the operation model.
  tabBring: TabBringCore | null = null
  // Raised on every open; the panel is keyed by it so a reopen remounts it.
  tabBringOpenCount = 0
  // The tab cloud (windows of tabs kept away from the browser), in its own store. Refer to
  // doc/tab-cloud.md for the overall design.
  remote = new RemoteStore({
    getContextCountSide: () => this.tabContextCountSide
  })
  // Duplicate tab detection, in its own store. Refer to
  // /doc/tab_duplicate.md.
  duplicate = new DuplicateStore()
  // the Bookmarks tab: this browser's bookmarks and the bookmark trees of the cloud
  bookmark = new BookmarkStore(this.remote)
  // the snapshots this browser keeps in the cloud (a remote backup)
  snapshotCloud = new SnapshotCloudStore(this.remote, () => { void this.refreshSnapshotState() })
  // the plugins: optional parts the reader turns on or off, each with a popup part of its own.
  // Refer to /doc/plugin.md.
  plugin = new PluginStore(this)
  // ended once the address of the cloud and the sign-in were read from storage: what asks the
  // cloud right as the page opens (a page of a plugin) waits for it
  remoteReady: Promise<unknown> = Promise.resolve()

  constructor() {
    makeAutoObservable(this, { remote: false, duplicate: false, bookmark: false, snapshotCloud: false, plugin: false, remoteReady: false }, { autoBind: true })
  }

  get isSnapshotBusy() {
    return this.snapshotAction !== null
  }

  async initialize() {
    this.startRecoveryUpdates()
    this.remoteReady = this.remote.init().catch(() => undefined)
    void this.duplicate.init()
    void this.plugin.init()
    try {
      const [settingsResult, snapshotResponse] = await Promise.all([
        chrome.storage.sync.get([
          'enable_move_new_tab_next_to_current',
          'enable_badge_show_current_window_tab_count',
          'enable_badge_show_total_tab_count',
          'search_context_tab_count_side',
          'search_view_default',
          'recovery_event_column_count',
          'enable_recovery_replay_realtime'
        ]),
        chrome.runtime.sendMessage({ action: 'snapshotGetState' })
      ])
      runInAction(() => {
        this.isMoveNewTabNextToCurrentEnabled =
          settingsResult.enable_move_new_tab_next_to_current ?? true
        this.tabContextCountSide = getTabContextCountSideValid(
          settingsResult.search_context_tab_count_side
        )
        this.searchViewDefault = getSearchViewModeValid(settingsResult.search_view_default)
        this.searchViewCurrent = this.searchViewDefault
        this.recoveryEventColCount = getRecoveryEventColCountValid(
          settingsResult.recovery_event_column_count
        )
        this.isRecoveryReplayRealtime =
          settingsResult.enable_recovery_replay_realtime ?? true
        this.badgeTabCounts = []
        if (settingsResult.enable_badge_show_current_window_tab_count ?? true) {
          this.badgeTabCounts.push('currentWindow')
        }
        if (settingsResult.enable_badge_show_total_tab_count ?? true) {
          this.badgeTabCounts.push('total')
        }
        if (snapshotResponse?.success) this.applySnapshotState(snapshotResponse.state)
      })
    } catch (error) {
      runInAction(() => {
        this.setSnapshotMessage('error', getErrorText(error))
      })
    } finally {
      runInAction(() => {
        this.isLoading = false
      })
    }
    void this.loadRecoverySource()
  }

  applySnapshotState(state: SnapshotState) {
    if (JSON.stringify(this.snapshotConfig) !== JSON.stringify(state.config)) {
      this.snapshotConfig = state.config
      const isRowSelectedPresent = state.config.retentionTiers.some(
        (tier) => getRetentionRowId(tier) === this.retentionRowIdSelected
      )
      if (!isRowSelectedPresent) this.retentionRowIdSelected = null
    }
    if (
      this.snapshotMaintenance.snapshotCount !== state.maintenance.snapshotCount ||
      this.snapshotMaintenance.eventCount !== state.maintenance.eventCount ||
      this.snapshotMaintenance.snapshotStorageByte !== state.maintenance.snapshotStorageByte ||
      this.snapshotMaintenance.eventStorageByte !== state.maintenance.eventStorageByte ||
      this.snapshotMaintenance.storageTotalByte !== state.maintenance.storageTotalByte ||
      this.snapshotMaintenance.isStorageWarning !== state.maintenance.isStorageWarning ||
      this.snapshotMaintenance.snapshotLastErrorText !== state.maintenance.snapshotLastErrorText
    ) {
      this.snapshotMaintenance = state.maintenance
    }
    if (JSON.stringify(this.snapshots) !== JSON.stringify(state.snapshots)) {
      this.snapshots = state.snapshots
    }
    const snapshotIdSet = new Set(state.snapshots.map((snapshot) => snapshot.snapshotId))
    this.snapshotIdsSelected = this.snapshotIdsSelected.filter((id) => snapshotIdSet.has(id))
    const detailIdsRemoved = this.snapshotDetailIds.filter((id) => !snapshotIdSet.has(id))
    if (detailIdsRemoved.length > 0) {
      this.closeSnapshotDetailTabs(detailIdsRemoved)
    }
    this.snapshotDetailIds = this.snapshotDetailIds.filter((id) => snapshotIdSet.has(id))
  }

  setConfigSubtabId(subtabId: string) {
    this.configSubtabId = subtabId
    // the duplicate check runs and follows browser changes only while shown
    this.duplicate.setVisible(subtabId === 'duplicate_subtab')
  }

  setSnapshotTabActiveId(tabId: string) {
    this.snapshotTabActiveId = tabId
  }

  setBatchRestore(isBatchRestore: boolean) {
    this.isBatchRestore = isBatchRestore
  }

  startRecoveryUpdates() {
    if (this.isRecoveryUpdateListening) return
    chrome.runtime.onMessage.addListener(this.handleRuntimeMessage)
    this.isRecoveryUpdateListening = true
  }

  handleRuntimeMessage(message: { action?: string }) {
    if (message?.action === 'snapshotRecoveryChanged') {
      this.queueRecoveryRefresh()
    }
    if (message?.action === 'pluginChanged') this.plugin.handleRuntimeMessage(message)
    if (message?.action === 'browserStateChanged') {
      this.tabSearch.queueSearchRefresh()
      this.tabSearch.queueContextRefresh()
      this.tabBring?.search.queueSearchRefresh()
      if (this.isWindowsAllUsed) this.queueWindowsAllRefresh()
      this.duplicate.handleBrowserStateChanged()
    }
    return false
  }

  queueRecoveryRefresh() {
    if (this.recoveryRefreshTimeoutId !== null) {
      clearTimeout(this.recoveryRefreshTimeoutId)
    }
    this.recoveryRefreshTimeoutId = setTimeout(() => {
      this.recoveryRefreshTimeoutId = null
      if (this.isSnapshotBusy) {
        this.queueRecoveryRefresh()
        return
      }
      this.loadRecoverySource()
      this.refreshSnapshotState()
    }, 150)
  }

  dispose() {
    if (this.isRecoveryUpdateListening) {
      chrome.runtime.onMessage.removeListener(this.handleRuntimeMessage)
      this.isRecoveryUpdateListening = false
    }
    if (this.recoveryRefreshTimeoutId !== null) {
      clearTimeout(this.recoveryRefreshTimeoutId)
      this.recoveryRefreshTimeoutId = null
    }
    if (this.recoveryTargetReplayTimeoutId !== null) {
      clearTimeout(this.recoveryTargetReplayTimeoutId)
      this.recoveryTargetReplayTimeoutId = null
    }
    if (this.windowsAllRefreshTimeoutId !== null) {
      clearTimeout(this.windowsAllRefreshTimeoutId)
      this.windowsAllRefreshTimeoutId = null
    }
    this.tabSearch.dispose()
    for (const searchCore of this.snapshotSearchById.values()) {
      searchCore.dispose()
    }
    this.snapshotSearchById.clear()
    this.closeTabBring()
    this.remote.dispose()
    this.duplicate.dispose()
    this.plugin.dispose()
  }

  // Upload panel in the Search tab: openers resolve the local tabs to upload;
  // the apply result lands in the search message line.
  openRemoteUploadForTabs(tabs: RemoteUploadTab[], sourceText = 'selected tabs') {
    if (tabs.length === 0) {
      this.tabSearch.setMessage('error', 'Select at least one tab to upload')
      return
    }
    if (!this.remote.isLoggedIn) {
      this.tabSearch.setMessage('error', SIGN_IN_FIRST)
      return
    }
    this.remote.openUploadPanel(tabs, sourceText)
  }

  async openRemoteUploadForWindow(windowSourceId: number) {
    if (!this.remote.isLoggedIn) {
      this.tabSearch.setMessage('error', SIGN_IN_FIRST)
      return
    }
    await this.remote.openUploadPanelForWindow(windowSourceId)
  }

  // The active tab of the 'Current Tab' mode. Opening the popup clears the
  // focused flags, so lastFocusedWindow points at the browser window the user
  // was in before the popup opened (same as loadWindowsAll).
  async loadTabCurrentActive() {
    if (this.isTabCurrentLoading) return
    this.isTabCurrentLoading = true
    const tabsActive = await chrome.tabs.query(
      { active: true, lastFocusedWindow: true }).catch(() => [])
    runInAction(() => {
      this.isTabCurrentLoading = false
      const tabActive = tabsActive[0]
      this.tabCurrentActive = Number.isInteger(tabActive?.id)
        ? {
          tabSourceId: tabActive.id as number,
          title: tabActive.title ?? '',
          url: tabActive.url ?? '',
          favIconUrl: tabActive.favIconUrl ?? ''
        }
        : null
    })
  }

  // Upload of the 'Current Tab' mode: the upload panel opens with just the
  // active tab; tags and the target window are picked inside the panel.
  openRemoteUploadForCurrentTab() {
    const tab = this.tabCurrentActive
    if (!tab) {
      this.tabSearch.setMessage('error', 'No active tab found. Use Refresh')
      return
    }
    this.openRemoteUploadForTabs([{
      tabSourceId: tab.tabSourceId,
      title: tab.title,
      url: tab.url
    }], 'the current tab')
  }

  async applyRemoteUpload() {
    const result = await this.remote.applyUpload()
    runInAction(() => {
      this.tabSearch.setMessage(result.isOk ? 'success' : 'error', result.messageText)
      // a partially failed or stopped run keeps the panel open, showing which
      // tabs failed and offering a retry of exactly those tabs
      if (result.isOk) this.remote.closeUploadPanel()
    })
    // tabs may have been closed even when the run was stopped or partially
    // failed, so the views refresh in every outcome
    if (this.tabSearch.isContextMode) await this.tabSearch.refreshContexts()
    if (this.tabSearch.textCommitted) await this.tabSearch.search(true)
    if (this.isWindowsAllUsed) this.queueWindowsAllRefresh()
    return result.isOk
  }

  // The upload panel with an option of a plugin checked: the tabs still to upload are handed to
  // the plugin with what the panel says (the window, the tags, whether to close), instead of being
  // uploaded by the panel.
  async applyRemoteUploadByPlugin(pluginId: string) {
    const panel = this.remote.uploadPanel
    if (!panel || panel.isApplying) return false
    const tabList = panel.tabList
      .filter((tab) => tab.status !== 'success')
      .map((tab) => ({ tabSourceId: tab.tabSourceId, title: tab.title, url: tab.url }))
    if (tabList.length === 0) return false
    panel.isApplying = true
    const result = await this.plugin.uploadOptionRun(pluginId, {
      tabList,
      windowId: panel.windowIdSelected,
      tagIdList: [...panel.tagIdsSelected],
      isCloseOnSuccess: panel.isCloseOnSuccess
    })
    runInAction(() => {
      if (this.remote.uploadPanel) this.remote.uploadPanel.isApplying = false
      this.tabSearch.setMessage(result.isOk ? 'success' : 'error', result.messageText)
      if (result.isOk) this.remote.closeUploadPanel()
    })
    return result.isOk
  }

  setSearchButtonOffsetLeft(offsetLeft: number) {
    this.buttonOffsetLeftById.set('tab-search', offsetLeft)
  }

  // Windows that contain matches of the live search, in window order.
  get searchWindowItems() {
    const windowById = new Map<number, {
      windowSourceId: number
      windowIndex: number
      matchCount: number
    }>()
    for (const item of this.tabSearch.items) {
      const windowItem = windowById.get(item.windowSourceId)
      if (windowItem) {
        windowItem.matchCount += 1
      } else {
        windowById.set(item.windowSourceId, {
          windowSourceId: item.windowSourceId,
          windowIndex: item.windowIndex,
          matchCount: 1
        })
      }
    }
    return [...windowById.values()].sort(
      (itemA, itemB) => itemA.windowIndex - itemB.windowIndex
    )
  }

  // The chosen sidebar window when it still has matches, otherwise the first
  // window with matches.
  get searchWindowSourceIdEffective() {
    const windowItems = this.searchWindowItems
    const isSelectedPresent = windowItems.some(
      (windowItem) => windowItem.windowSourceId === this.searchWindowSourceIdSelected
    )
    if (isSelectedPresent) return this.searchWindowSourceIdSelected
    return windowItems[0]?.windowSourceId ?? null
  }

  setSearchViewCurrent(viewMode: unknown) {
    this.searchViewCurrent = getSearchViewModeValid(viewMode)
    // Entering the window view while a context is open selects the context's
    // window in the sidebar, so the context slice stays visible.
    const context = this.tabSearch.contextSingle
    if (this.searchViewCurrent === 'window' && context) {
      this.searchWindowSourceIdSelected = context.windowSourceId
    }
  }

  // The 'all' and 'selected' modes both render the live windows tree loaded
  // into windowsAll; 'selected' only shows the browser-selected (highlighted)
  // tabs of each window.
  get isWindowsAllUsed() {
    return this.searchWorkspaceMode === 'all' || this.searchWorkspaceMode === 'selected'
  }

  // Windows of the 'selected' mode: each window reduced to its selected tabs.
  // The active tab of a window is always selected (refer to
  // /doc/browser_state.md, Multi-tab selection), so normally every window
  // shows at least its active tab.
  get windowsSelectedTabs(): SnapshotWindowData[] {
    return this.windowsAll
      .map((windowItem) => ({
        ...windowItem,
        tabs: windowItem.tabs.filter((tab) => tab.isSelected)
      }))
      .filter((windowItem) => windowItem.tabs.length > 0)
  }

  // The windows tree the current panel mode displays.
  get windowsWorkspaceVisible(): SnapshotWindowData[] {
    return this.searchWorkspaceMode === 'selected' ? this.windowsSelectedTabs : this.windowsAll
  }

  setSearchWorkspaceMode(mode: unknown) {
    this.searchWorkspaceMode = mode === 'all'
      ? 'all'
      : mode === 'selected'
        ? 'selected'
        : mode === 'current' ? 'current' : 'search'
    if (this.searchWorkspaceMode === 'current') {
      void this.loadTabCurrentActive()
    }
    // Entering full display selects the window that currently holds the
    // focused tab, so the sidebar starts on the window the user was in.
    if (this.isWindowsAllUsed) {
      // The heavy windows tree mounts only after this load finishes. The load
      // is an async round trip to the background, so the spinner shown in the
      // meantime is painted before the blocking mount starts.
      this.isWindowsAllEnterPending = true
      void this.loadWindowsAll({ isSelectFocusedWindow: true }).finally(() => {
        runInAction(() => {
          this.isWindowsAllEnterPending = false
        })
      })
    }
  }

  // The 'selected' mode exists to upload or act on the browser-selected tabs
  // in one run, so entering the mode and switching windows there selects
  // every shown tab instead of clearing the selection.
  selectAllTabsSelectedMode() {
    const windowShown = this.windowsSelectedTabs.find(
      (windowItem) => windowItem.windowSourceId === this.windowSourceIdSelectedAllView
    ) ?? this.windowsSelectedTabs[0]
    this.tabIdsSelectedAllView = (windowShown?.tabs ?? []).map(
      (tab) => String(tab.tabSourceId)
    )
  }

  queueWindowsAllRefresh() {
    if (this.windowsAllRefreshTimeoutId !== null) return
    this.windowsAllRefreshTimeoutId = setTimeout(() => {
      this.windowsAllRefreshTimeoutId = null
      if (this.isWindowsAllLoading) {
        this.queueWindowsAllRefresh()
        return
      }
      void this.loadWindowsAll()
    }, 150)
  }

  // Load the complete live browser state for the 'all' view. Loading is
  // silent; only a failure lands in the search message line.
  async loadWindowsAll(options: { isSelectFocusedWindow?: boolean } = {}) {
    if (this.isWindowsAllLoading) return false
    this.isWindowsAllLoading = true
    try {
      // Opening the popup clears chrome.windows focused flags, so isFocused on
      // the live tree is often false for every window. lastFocusedWindow still
      // points at the browser window the user was in before the popup opened.
      const [stateResponse, tabsLastFocused] = await Promise.all([
        chrome.runtime.sendMessage({ action: 'browserStateGet' }),
        chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => [])
      ])
      if (!stateResponse?.success) {
        throw new Error(stateResponse?.error ?? 'Browser state loading failed')
      }
      const windowSourceIdLastFocused = Number(tabsLastFocused[0]?.windowId)
      runInAction(() => {
        this.windowsAll = (stateResponse.result?.windows ?? []) as SnapshotWindowData[]
        const tabIdSet = new Set(this.windowsAll.flatMap((windowItem) => (
          windowItem.tabs.map((tab) => String(tab.tabSourceId))
        )))
        this.tabIdsSelectedAllView = this.tabIdsSelectedAllView.filter(
          (tabId) => tabIdSet.has(tabId)
        )
        const windowFocused = this.windowsAll.find((windowItem) => windowItem.isFocused)
        const windowFocusedSourceId = (
          Number.isInteger(windowSourceIdLastFocused) &&
          this.windowsAll.some(
            (windowItem) => windowItem.windowSourceId === windowSourceIdLastFocused
          )
            ? windowSourceIdLastFocused
            : windowFocused?.windowSourceId
              ?? this.windowsAll[0]?.windowSourceId
              ?? null
        )
        if (options.isSelectFocusedWindow === true) {
          this.windowSourceIdSelectedAllView = windowFocusedSourceId
          this.tabIdsSelectedAllView = []
          if (this.searchWorkspaceMode === 'selected') this.selectAllTabsSelectedMode()
          return
        }
        const isSelectedPresent = this.windowsAll.some(
          (windowItem) => windowItem.windowSourceId === this.windowSourceIdSelectedAllView
        )
        if (!isSelectedPresent) {
          this.windowSourceIdSelectedAllView = windowFocusedSourceId
          this.tabIdsSelectedAllView = []
          if (this.searchWorkspaceMode === 'selected') this.selectAllTabsSelectedMode()
        }
      })
      return true
    } catch (error) {
      runInAction(() => {
        this.tabSearch.setMessage('error', getErrorText(error))
      })
      return false
    } finally {
      runInAction(() => {
        this.isWindowsAllLoading = false
      })
    }
  }

  // A window switch first paints one spinner frame, then commits: rendering a
  // large window's tab list can block the popup for a while, and the painted
  // spinner (a composited animation) keeps spinning through that block.
  setWindowSourceIdSelectedAllView(windowSourceId: number) {
    if (
      this.windowSourceIdPendingAllView === null &&
      this.windowSourceIdSelectedAllView === windowSourceId
    ) return
    this.windowSourceIdPendingAllView = windowSourceId
    // Double rAF: the first callback runs before the spinner frame is painted,
    // the second runs one frame later, after that paint.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        this.commitWindowSwitchAllView()
      })
    })
  }

  commitWindowSwitchAllView() {
    const windowSourceId = this.windowSourceIdPendingAllView
    if (windowSourceId === null) return
    this.windowSourceIdPendingAllView = null
    if (this.windowSourceIdSelectedAllView === windowSourceId) return
    this.windowSourceIdSelectedAllView = windowSourceId
    if (this.searchWorkspaceMode === 'selected') {
      this.selectAllTabsSelectedMode()
      return
    }
    // Same rule as the snapshot window sidebar: a window switch drops the tab
    // selection, so the selection never refers to tabs that are not visible.
    this.tabIdsSelectedAllView = []
  }

  setTabIdsSelectedAllView(tabIds: string[]) {
    this.tabIdsSelectedAllView = [...tabIds].map(String)
  }

  // Copy every tab of one window into the clipboard as '{url} | {title}'
  // lines. The window is read from the live state at copy time, so the copied
  // text reflects the current tabs even if the shown view is behind.
  async copyWindowTabsText(windowSourceId: number) {
    try {
      const response = await chrome.runtime.sendMessage({ action: 'browserStateGet' })
      if (!response?.success) throw new Error(response?.error ?? 'Browser state loading failed')
      const windows = (response.result?.windows ?? []) as SnapshotWindowData[]
      const windowItem = windows.find((item) => item.windowSourceId === windowSourceId)
      if (!windowItem) throw new Error('The window no longer exists')
      await navigator.clipboard.writeText(getTabsClipboardText(windowItem.tabs))
      this.tabSearch.setMessage(
        'success',
        `Copied ${windowItem.tabs.length} tab${windowItem.tabs.length === 1 ? '' : 's'} of Window ${windowItem.windowIndex + 1}`
      )
      return true
    } catch (error) {
      this.tabSearch.setMessage('error', getErrorText(error))
      return false
    }
  }

  // Copy the given tabs into the clipboard, one '{url} | {title}' line per
  // tab, the same line format as the window-menu copy (refer to
  // /doc/import_export.md).
  async copyTabsText(tabs: TabCopyItem[]) {
    try {
      if (tabs.length === 0) throw new Error('Select at least one tab to copy')
      await navigator.clipboard.writeText(getTabsClipboardText(tabs))
      this.tabSearch.setMessage(
        'success',
        `Copied ${tabs.length} tab${tabs.length === 1 ? '' : 's'}`
      )
      return true
    } catch (error) {
      this.tabSearch.setMessage('error', getErrorText(error))
      return false
    }
  }

  // Copy the given tabs, then close exactly the copied tabs. The close runs
  // only after the clipboard write succeeded, so a failed copy never loses
  // tabs.
  async copyTabsTextThenClose(tabs: TabCopyItem[]) {
    const isCopied = await this.copyTabsText(tabs)
    if (!isCopied) return false
    const isClosed = await this.runTabSearchAction(
      'close',
      tabs.map((tab) => tab.tabSourceId)
    )
    if (isClosed) {
      this.tabSearch.setMessage(
        'success',
        `Copied and closed ${tabs.length} tab${tabs.length === 1 ? '' : 's'}`
      )
    }
    return isClosed
  }

  // Close one entire window with all of its tabs.
  async closeBrowserWindow(windowSourceId: number) {
    this.tabSearch.setMessage('loading', 'Closing window...')
    try {
      const response = await chrome.runtime.sendMessage({
        action: 'browserWindowAction',
        operation: 'close',
        windowSourceId
      })
      if (!response?.success) throw new Error(response?.error ?? 'Window closing failed')
      this.tabSearch.setMessage('success', 'Window closed')
      if (this.isWindowsAllUsed) this.queueWindowsAllRefresh()
      if (this.tabSearch.isContextMode) await this.tabSearch.refreshContexts()
      if (this.tabSearch.textCommitted) await this.tabSearch.search(true)
      return true
    } catch (error) {
      this.tabSearch.setMessage('error', getErrorText(error))
      return false
    }
  }

  setSearchWindowSourceIdSelected(windowSourceId: number) {
    if (this.searchWindowSourceIdSelected === windowSourceId) return
    this.searchWindowSourceIdSelected = windowSourceId
    const context = this.tabSearch.contextSingle
    if (context && context.windowSourceId !== windowSourceId) {
      // The context belongs to the previously shown window. Leaving that
      // window exits the context, like committing a new search text does.
      this.tabSearch.exitContextAll()
      this.tabSearch.setSelectedIds([])
      return
    }
    if (!context) {
      // Same rule as the snapshot window sidebar: a window switch drops the
      // selection, so actions never act on tabs that are no longer visible.
      this.tabSearch.setSelectedIds([])
    }
  }

  // Entering a context in the window view also selects the context's window
  // in the sidebar, so the context slice is visible right away.
  async enterTabSearchContext(tabSourceId: number | null | undefined) {
    const isEntered = await this.tabSearch.enterContext(tabSourceId)
    if (isEntered) {
      runInAction(() => {
        const context = this.tabSearch.contextSingle
        if (context) this.searchWindowSourceIdSelected = context.windowSourceId
      })
    }
    return isEntered
  }

  async runTabSearchAction(
    operation: 'activate' | 'close' | 'moveLeft' | 'moveRight' | 'duplicateLeft' | 'duplicateRight',
    tabSourceIdInput?: number | number[]
  ) {
    const search = this.tabSearch
    // Close acts on every selected tab in one run. Other operations act on one tab.
    const tabSourceIds = Array.isArray(tabSourceIdInput)
      ? [...tabSourceIdInput]
      : tabSourceIdInput !== undefined
        ? [tabSourceIdInput]
        : [...search.visibleSelectedIds]
    const tabSourceId = tabSourceIds[0]
    if (!Number.isInteger(tabSourceId) || search.isBusy) return false
    search.setSearchAction(operation)
    search.setMessage('loading', getTabActionLoadingText(operation, tabSourceIds.length))
    try {
      const response = await chrome.runtime.sendMessage(
        operation === 'close'
          ? { action: 'browserTabAction', operation, tabSourceIds }
          : { action: 'browserTabAction', operation, tabSourceId }
      )
      if (!response?.success) throw new Error(response?.error ?? 'Tab action failed')
      runInAction(() => {
        search.setMessage('success', getTabActionSuccessText(operation, tabSourceIds.length))
      })
      if (operation !== 'activate') {
        runInAction(() => {
          search.setSearchAction(null)
        })
        if (search.isContextMode) await search.refreshContexts()
        await search.search(true)
        if (this.isWindowsAllUsed) this.queueWindowsAllRefresh()
      }
      return true
    } catch (error) {
      runInAction(() => {
        search.setMessage('error', getErrorText(error))
      })
      return false
    } finally {
      runInAction(() => {
        search.setSearchAction(null)
      })
    }
  }

  // The current tab is resolved once at open time, so the panel can show it
  // as the special "current tab" option and apply on a concrete tab ID.
  async openTabBring(options: {
    pickSide: 'source' | 'target'
    tabTargetFixed?: TabBringRef
    tabsSourceFixed?: TabBringRef[]
    isTabCurrentPicked?: boolean
  }) {
    let tabCurrent: TabBringRef | null = null
    try {
      const tabsActive = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
      const tabActive = tabsActive[0]
      if (Number.isInteger(tabActive?.id)) {
        tabCurrent = {
          tabSourceId: tabActive.id as number,
          titleText: tabActive.title ?? ''
        }
      }
    } catch {
      tabCurrent = null
    }
    runInAction(() => {
      this.closeTabBring()
      this.tabBring = new TabBringCore({
        pickSide: options.pickSide,
        tabTargetFixed: options.tabTargetFixed ?? null,
        tabsSourceFixed: options.tabsSourceFixed ?? [],
        tabCurrent,
        isTabCurrentPicked: options.isTabCurrentPicked === true && tabCurrent !== null,
        getContextCountSide: () => this.tabContextCountSide
      })
      this.tabBringOpenCount += 1
    })
  }

  closeTabBring() {
    this.tabBring?.dispose()
    this.tabBring = null
  }

  async applyTabBring() {
    const bring = this.tabBring
    if (!bring || bring.isApplying || !bring.isApplyReady) return false
    const placement = bring.placement
    const tabTargetSourceId = bring.tabTarget?.tabSourceId as number
    const tabSourceIds = bring.tabSourceIdsApply
    bring.setApplying(true)
    bring.search.setMessage('loading', 'Bringing tabs...')
    try {
      const response = await chrome.runtime.sendMessage({
        action: 'browserTabAction',
        operation: 'bringTabs',
        tabTargetSourceId,
        tabSourceIds,
        placement
      })
      if (!response?.success) throw new Error(response?.error ?? 'Tab bring failed')
      runInAction(() => {
        this.tabSearch.setMessage(
          'success',
          tabSourceIds.length === 1
            ? `Tab brought ${placement} the target tab`
            : `${tabSourceIds.length} tabs brought ${placement} the target tab`
        )
        this.closeTabBring()
      })
      if (this.tabSearch.isContextMode) await this.tabSearch.refreshContexts()
      if (this.tabSearch.textCommitted) await this.tabSearch.search(true)
      return true
    } catch (error) {
      runInAction(() => {
        bring.search.setMessage('error', getErrorText(error))
        bring.setApplying(false)
      })
      return false
    }
  }

  clearRecovery() {
    this.recoverySnapshot = null
    this.recoveryEvents = []
    this.recoveryCalculatedSnapshot = null
    this.recoveryMessages = []
    this.recoveryEventSequenceLast = null
    this.recoveryEventSequenceSelected = null
    this.recoveryPhase = 'empty'
  }

  setRecoveryEventSequenceSelected(eventSequence: number) {
    this.recoveryEventSequenceSelected = eventSequence
    if (this.recoveryReplayMode === 'selected' && this.isRecoveryReplayRealtime) {
      this.queueRecoveryReplay()
    }
  }

  setRecoveryReplayMode(mode: RecoveryReplayMode) {
    if (this.recoveryReplayMode === mode) return
    this.recoveryReplayMode = mode
    if (this.isRecoveryReplayRealtime) this.queueRecoveryReplay()
  }

  async setRecoveryEventColCount(colCountInput: number) {
    const colCount = getRecoveryEventColCountValid(colCountInput)
    this.recoveryEventColCount = colCount
    await chrome.runtime.sendMessage({
      action: 'updateSettings',
      settings: { recovery_event_column_count: colCount }
    })
  }

  setRecoveryEventPopupOpen(isOpen: boolean) {
    this.isRecoveryEventPopupOpen = isOpen
  }

  // Event types offered by the replay-target type dropdown: every type present
  // in the loaded events, plus the default type so it is always selectable.
  get recoveryEventTypes() {
    const eventTypeSet = new Set([recoveryReplayTargetDefault.eventType])
    for (const eventItem of this.recoveryEvents) {
      eventTypeSet.add(eventItem.eventType)
    }
    return [...eventTypeSet].sort()
  }

  // The event sequence where target-based replay ends. Returns the snapshot
  // cutoff when the end lands before the first event (replay zero events), and
  // null when the target matches no recorded event.
  get recoveryEventSequenceTargetEnd(): number | null {
    const target = this.recoveryReplayTarget
    const events = this.recoveryEvents
    const eventsMatched = events.filter(
      (eventItem) => eventItem.eventType === target.eventType
    )
    if (target.indexNth < 1 || eventsMatched.length < target.indexNth) return null
    const eventMatched = target.isFromLast
      ? eventsMatched[eventsMatched.length - target.indexNth]
      : eventsMatched[target.indexNth - 1]
    const indexMatched = events.indexOf(eventMatched)
    const indexEnd = indexMatched + target.offsetStep
    if (indexEnd < 0) return this.recoverySnapshot?.eventSequenceCutoff ?? null
    if (indexEnd >= events.length) return events[events.length - 1].eventSequence
    return events[indexEnd].eventSequence
  }

  setRecoveryReplayTarget(changes: Partial<RecoveryReplayTarget>) {
    this.recoveryReplayTarget = { ...this.recoveryReplayTarget, ...changes }
    if (this.recoveryReplayMode === 'target' && this.isRecoveryReplayRealtime) {
      this.queueRecoveryReplay()
    }
  }

  async setRecoveryReplayRealtime(isRealtime: boolean) {
    this.isRecoveryReplayRealtime = isRealtime
    if (isRealtime) this.queueRecoveryReplay()
    await chrome.runtime.sendMessage({
      action: 'updateSettings',
      settings: { enable_recovery_replay_realtime: isRealtime }
    })
  }

  // Replay using the first-line radio mode. Last step, given step, and the
  // advanced target all go through this one entry.
  async replayRecoveryByMode() {
    if (this.recoveryReplayMode === 'last') {
      return this.replayRecovery()
    }
    if (this.recoveryReplayMode === 'selected') {
      if (this.recoveryEventSequenceSelected === null) {
        this.setSnapshotMessage('error', 'Select an event to replay to')
        return false
      }
      return this.replayRecovery(this.recoveryEventSequenceSelected)
    }
    return this.replayRecoveryToTarget()
  }

  // Rapid parameter edits are debounced, and a replay attempt while another
  // snapshot action runs is retried instead of dropped.
  queueRecoveryReplay() {
    if (this.recoveryTargetReplayTimeoutId !== null) {
      clearTimeout(this.recoveryTargetReplayTimeoutId)
    }
    this.recoveryTargetReplayTimeoutId = setTimeout(() => {
      this.recoveryTargetReplayTimeoutId = null
      if (this.isSnapshotBusy) {
        this.queueRecoveryReplay()
        return
      }
      void this.replayRecoveryByMode()
    }, 200)
  }

  async replayRecoveryToTarget() {
    const eventSequenceEnd = this.recoveryEventSequenceTargetEnd
    if (eventSequenceEnd === null) {
      this.setSnapshotMessage(
        'error',
        `No recorded event matches the replay target (${this.recoveryReplayTarget.eventType})`
      )
      return false
    }
    return this.replayRecovery(eventSequenceEnd)
  }

  // Effective widths of the events table columns. The index column follows the
  // digit count of the largest sequence, so a large index stays fully visible
  // without manual resizing. A width set by dragging the header border wins.
  get recoveryEventColWidthById() {
    const colWidthSet = this.folderColWidthByIdByViewId.get('recovery-events') ?? {}
    const sequenceMax = this.recoveryEvents.length > 0
      ? this.recoveryEvents[this.recoveryEvents.length - 1].eventSequence
      : 0
    const seqWidthAuto = Math.max(30, String(sequenceMax).length * 7 + 12)
    return {
      seq: colWidthSet.seq ?? seqWidthAuto,
      type: colWidthSet.type ?? 108
    }
  }

  setRecoveryEventColWidth(colId: 'seq' | 'type', width: number) {
    const colWidthSet = {
      ...(this.folderColWidthByIdByViewId.get('recovery-events') ?? {})
    }
    colWidthSet[colId] = width
    this.folderColWidthByIdByViewId.set('recovery-events', colWidthSet)
  }

  setSnapshotIdsSelected(snapshotIds: string[]) {
    this.snapshotIdsSelected = [...snapshotIds].map(String)
  }

  setTabIdsSelected(snapshotId: string, tabIds: string[]) {
    this.tabIdsSelectedBySnapshotId.set(snapshotId, [...tabIds].map(String))
  }

  getTabIdsSelected(snapshotId: string) {
    return this.tabIdsSelectedBySnapshotId.get(snapshotId) ?? []
  }

  setButtonOffsetLeft(groupId: string, offsetLeft: number) {
    this.buttonOffsetLeftById.set(groupId, offsetLeft)
  }

  getButtonOffsetLeft(groupId: string) {
    return this.buttonOffsetLeftById.get(groupId) ?? 0
  }

  setFolderColWidthById(viewId: string, colWidthById: Record<string, number>) {
    this.folderColWidthByIdByViewId.set(viewId, colWidthById)
  }

  getFolderColWidthById(viewId: string) {
    return this.folderColWidthByIdByViewId.get(viewId)
  }

  setWindowSourceIdSelected(snapshotId: string, windowSourceId: number) {
    this.windowSourceIdSelectedBySnapshotId.set(snapshotId, windowSourceId)
    this.tabIdsSelectedBySnapshotId.set(snapshotId, [])
  }

  setSnapshotMessage(status: SnapshotMessageState['status'], messageText: string) {
    this.snapshotMessageState = { status, messageText }
  }

  dismissSnapshotMessage() {
    if (this.isSnapshotBusy) return
    this.snapshotMessageState = snapshotMessageIdle
  }

  async updateCommonSetting(valueId: string, valueNext: unknown) {
    if (valueId === 'enable_move_new_tab_next_to_current') {
      const isEnabledNext = Boolean(valueNext)
      this.isMoveNewTabNextToCurrentEnabled = isEnabledNext
      await chrome.runtime.sendMessage({
        action: 'updateSettings',
        settings: { enable_move_new_tab_next_to_current: isEnabledNext }
      })
      return
    }
    if (valueId === 'search_context_tab_count_side') {
      const countNext = getTabContextCountSideValid(valueNext)
      this.tabContextCountSide = countNext
      await chrome.runtime.sendMessage({
        action: 'updateSettings',
        settings: { search_context_tab_count_side: countNext }
      })
      return
    }
    if (valueId === 'search_view_default') {
      const viewNext = getSearchViewModeValid(valueNext)
      this.searchViewDefault = viewNext
      await chrome.runtime.sendMessage({
        action: 'updateSettings',
        settings: { search_view_default: viewNext }
      })
      return
    }
    if (valueId === 'badge_tab_counts') {
      const valueList = Array.isArray(valueNext) ? valueNext.map(String) : []
      this.badgeTabCounts = valueList
      await chrome.runtime.sendMessage({
        action: 'updateSettings',
        settings: {
          enable_badge_show_current_window_tab_count: valueList.includes('currentWindow'),
          enable_badge_show_total_tab_count: valueList.includes('total')
        }
      })
    }
  }

  async updateSnapshotConfig(changes: Partial<SnapshotConfig>) {
    await this.runSnapshotAction('config', {
      action: 'snapshotUpdateConfig',
      changes
    }, {
      loadingText: 'Saving snapshot settings...',
      successText: 'Snapshot settings saved'
    })
  }

  async createSnapshot() {
    await this.runSnapshotAction(
      'create',
      { action: 'snapshotCreate' },
      {
        loadingText: 'Creating snapshot...',
        successText: 'Snapshot created'
      }
    )
  }

  async toggleSnapshotsPinned(snapshotIdsInput: string[]) {
    const snapshotIdSet = new Set(snapshotIdsInput.map(String))
    const snapshotsSelected = this.snapshots.filter((snapshot) => (
      snapshotIdSet.has(snapshot.snapshotId)
    ))
    if (snapshotsSelected.length === 0) {
      this.setSnapshotMessage('error', 'Select at least one snapshot to pin or unpin')
      return
    }
    const isPinned = !snapshotsSelected.every((snapshot) => snapshot.isPinned === true)
    await this.runSnapshotAction(
      'pin',
      {
        action: 'snapshotSetPinned',
        snapshotIds: [...snapshotIdSet],
        isPinned
      },
      {
        loadingText: isPinned ? 'Pinning snapshots...' : 'Unpinning snapshots...',
        successText: isPinned ? 'Snapshot pin updated' : 'Snapshot pin removed'
      }
    )
  }

  async deleteSnapshots(snapshotIdsInput: string[]) {
    const snapshotIds = [...snapshotIdsInput].map(String)
    if (snapshotIds.length === 0) {
      this.setSnapshotMessage('error', 'Select at least one snapshot to delete')
      return
    }
    const snapshotIdSet = new Set(snapshotIds)
    const countBefore = this.snapshots.length
    const isSuccess = await this.runSnapshotAction(
      'delete',
      { action: 'snapshotDelete', snapshotIds },
      {
        loadingText: snapshotIds.length === 1
          ? 'Deleting snapshot...'
          : `Deleting ${snapshotIds.length} snapshots...`,
        successText: ''
      }
    )
    if (!isSuccess) return
    runInAction(() => {
      const countDeleted = countBefore - this.snapshots.length
      this.closeSnapshotDetailTabs(snapshotIds)
      if (countDeleted === 0) {
        this.setSnapshotMessage('error', 'No matching snapshot was deleted')
        return
      }
      this.setSnapshotMessage(
        'success',
        countDeleted === 1
          ? 'Snapshot deleted'
          : `${countDeleted} snapshots deleted`
      )
    })
  }

  async restoreSnapshot(snapshotId: string) {
    await this.runSnapshotAction(
      'restore',
      {
        action: 'snapshotRestore',
        snapshotId,
        isBatchRestore: this.isBatchRestore
      },
      {
        loadingText: 'Restoring snapshot...',
        successText: 'Snapshot restored in new windows'
      }
    )
  }

  async loadRecoverySource() {
    if (this.isSnapshotBusy) return false
    this.snapshotAction = 'recovery-load'
    try {
      const response = await chrome.runtime.sendMessage({
        action: 'snapshotGetRecoverySource'
      })
      if (!response?.success) throw new Error(response?.error ?? 'Recovery source loading failed')
      runInAction(() => {
        this.applyRecoveryData(response.recovery as RecoveryData, false)
      })
      return true
    } catch (error) {
      runInAction(() => {
        this.clearRecovery()
        this.recoveryMessages = [{
          messageId: 'recovery-source-error',
          level: 'error',
          code: 'recovery-source-error',
          text: getErrorText(error),
          eventSequence: null,
          eventType: null
        }]
      })
      return false
    } finally {
      runInAction(() => {
        this.snapshotAction = null
      })
    }
  }

  async refreshSnapshotState(isStorageUsageRefresh = false) {
    try {
      const response = await chrome.runtime.sendMessage({
        action: isStorageUsageRefresh ? 'snapshotRefreshState' : 'snapshotGetState'
      })
      if (!response?.success) throw new Error(response?.error ?? 'Snapshot state loading failed')
      runInAction(() => {
        this.applySnapshotState(response.state as SnapshotState)
      })
      return true
    } catch (error) {
      runInAction(() => {
        this.setSnapshotMessage('error', getErrorText(error))
      })
      return false
    }
  }

  async replayRecovery(eventSequenceEnd: number | null = null) {
    const snapshotId = this.recoverySnapshot?.snapshotId
    if (!snapshotId || this.isSnapshotBusy) return false
    this.snapshotAction = 'recovery-replay'
    this.setSnapshotMessage('loading', 'Applying recorded events...')
    try {
      const response = await chrome.runtime.sendMessage({
        action: 'snapshotReplayRecovery',
        snapshotId,
        eventSequenceEnd
      })
      if (!response?.success) throw new Error(response?.error ?? 'Recovery replay failed')
      runInAction(() => {
        this.applyRecoveryData(response.recovery as RecoveryData, true)
        const warningCount = this.recoveryMessages.filter(
          (message) => message.level !== 'log'
        ).length
        this.setSnapshotMessage(
          warningCount > 0 ? 'error' : 'success',
          warningCount > 0
            ? `Replay completed with ${warningCount} warning${warningCount === 1 ? '' : 's'}`
            : 'Replay completed'
        )
      })
      return true
    } catch (error) {
      runInAction(() => {
        this.recoveryCalculatedSnapshot = null
        this.recoveryPhase = 'source'
        this.recoveryMessages = [{
          messageId: 'recovery-replay-error',
          level: 'error',
          code: 'recovery-replay-error',
          text: getErrorText(error),
          eventSequence: null,
          eventType: null
        }]
        this.setSnapshotMessage('error', getErrorText(error))
      })
      return false
    } finally {
      runInAction(() => {
        this.snapshotAction = null
      })
    }
  }

  async restoreRecovery() {
    const snapshotId = this.recoverySnapshot?.snapshotId
    const eventSequenceLast = this.recoveryEventSequenceLast
    if (!snapshotId || eventSequenceLast === null || !this.recoveryCalculatedSnapshot) return false
    if (this.isSnapshotBusy) return false
    this.snapshotAction = 'recovery-restore'
    this.setSnapshotMessage('loading', 'Restoring calculated windows...')
    try {
      const response = await chrome.runtime.sendMessage({
        action: 'snapshotRestoreRecovery',
        snapshotId,
        eventSequenceLast,
        isBatchRestore: this.isBatchRestore
      })
      if (!response?.success) throw new Error(response?.error ?? 'Calculated snapshot restoration failed')
      runInAction(() => {
        this.applySnapshotState(response.state)
        const restoreErrors = Array.isArray(response.restoreResult?.errors)
          ? response.restoreResult.errors
          : []
        this.recoveryMessages = [
          ...this.recoveryMessages,
          ...restoreErrors.map((errorItem: { errorText?: string }, errorIndex: number) => ({
            messageId: `restore-error:${errorIndex}`,
            level: 'error' as const,
            code: 'restore-item-error',
            text: errorItem.errorText ?? 'One restored item could not be created',
            eventSequence: null,
            eventType: null
          }))
        ]
        this.recoveryPhase = 'restored'
        this.setSnapshotMessage(
          restoreErrors.length > 0 ? 'error' : 'success',
          restoreErrors.length > 0
            ? `Restore completed with ${restoreErrors.length} error${restoreErrors.length === 1 ? '' : 's'}`
            : 'Calculated snapshot restored in new windows'
        )
      })
      return true
    } catch (error) {
      runInAction(() => {
        this.recoveryMessages = [
          ...this.recoveryMessages,
          {
            messageId: `restore-error:${this.recoveryMessages.length}`,
            level: 'error',
            code: 'restore-error',
            text: getErrorText(error),
            eventSequence: null,
            eventType: null
          }
        ]
        this.setSnapshotMessage('error', getErrorText(error))
      })
      return false
    } finally {
      runInAction(() => {
        this.snapshotAction = null
      })
    }
  }

  applyRecoveryData(recovery: RecoveryData, isReplayed: boolean) {
    const eventSequenceSet = new Set(recovery.events.map((event) => event.eventSequence))
    this.recoverySnapshot = recovery.snapshot
    this.recoveryEvents = recovery.events
    if (
      this.recoveryEventSequenceSelected !== null &&
      !eventSequenceSet.has(this.recoveryEventSequenceSelected)
    ) {
      this.recoveryEventSequenceSelected = null
    }
    this.recoveryCalculatedSnapshot = isReplayed
      ? recovery.stateRecovered ?? null
      : null
    this.recoveryMessages = recovery.messages
    this.recoveryEventSequenceLast = recovery.eventSequenceLast
    this.recoveryPhase = isReplayed ? 'replayed' : 'source'
  }

  async cleanSnapshots() {
    const countBefore = this.snapshots.length
    const isSuccess = await this.runSnapshotAction(
      'clean',
      { action: 'snapshotClean' },
      {
        loadingText: 'Cleaning snapshots...',
        successText: ''
      }
    )
    if (!isSuccess) return
    runInAction(() => {
      const countDeleted = countBefore - this.snapshots.length
      this.setSnapshotMessage(
        'success',
        countDeleted === 0
          ? 'Cleaning finished. No snapshots removed'
          : `Cleaning finished. Removed ${countDeleted} snapshot${countDeleted === 1 ? '' : 's'}`
      )
    })
  }

  // --- Cleaning policy editor ---
  // The tiers of snapshotConfig.retentionTiers are shown as key/value rows:
  // key = age limit ('Older' for the last tier), value = minimum spacing. The
  // rows are always ordered by age; the background keeps the tiers sorted, and
  // every edit here re-sorts before saving. The editor's own message line is
  // hidden: the popup message bar already shows a save's outcome, and the
  // results that never reach a save are reported there too.

  get retentionRows() {
    return this.snapshotConfig.retentionTiers.map((tier) => ({
      id: getRetentionRowId(tier),
      key: tier.ageMaxMinute === null ? 'Older' : formatDuration(tier.ageMaxMinute),
      value: formatDuration(tier.spacingMinMinute)
    }))
  }

  setRetentionRowIdSelected(rowId: string | null) {
    this.retentionRowIdSelected = rowId
  }

  async updateRetentionTierCell(
    rowId: string,
    field: 'key' | 'value',
    text: string
  ): Promise<EditResult> {
    const tiers = this.snapshotConfig.retentionTiers
    const index = tiers.findIndex((tier) => getRetentionRowId(tier) === rowId)
    if (index < 0) return this.reportRetentionEdit(-1, 'The row no longer exists')
    const tier = tiers[index]
    if (field === 'key' && tier.ageMaxMinute === null) {
      return this.reportRetentionEdit(
        -1,
        'The Older row covers every snapshot beyond the previous age; it has no age limit'
      )
    }
    const minuteNext = parseDuration(text)
    if (minuteNext === null) {
      return this.reportRetentionEdit(
        -1,
        `"${text.trim()}" is not a duration. Examples: 55 minutes, 23 hours, 6 days 23 hours, 30d`
      )
    }
    const tierNext = field === 'key'
      ? { ...tier, ageMaxMinute: minuteNext }
      : { ...tier, spacingMinMinute: minuteNext }
    const tiersNext = tiers.map((tierCurrent, indexCurrent) => (
      indexCurrent === index ? tierNext : tierCurrent
    ))
    return this.saveRetentionTiers(tiersNext, getRetentionRowId(tierNext))
  }

  // A new tier goes between two neighbors: 'end' between the last limited tier
  // and Older, 'above'/'below' next to the selected row. Its age limit and
  // spacing are the midpoints of the neighbors; before Older the age doubles.
  async addRetentionTier(
    position: 'end' | 'above' | 'below',
    rowIdSelected: string | null
  ): Promise<EditResult> {
    const tiers = this.snapshotConfig.retentionTiers
    let tierBefore: RetentionTier | null
    let tierAfter: RetentionTier | null
    if (position === 'end') {
      tierBefore = tiers.length >= 2 ? tiers[tiers.length - 2] : null
      tierAfter = tiers[tiers.length - 1] ?? null
    } else {
      const index = tiers.findIndex((tier) => getRetentionRowId(tier) === rowIdSelected)
      if (index < 0) return this.reportRetentionEdit(-1, 'Select a row first')
      if (position === 'above') {
        tierBefore = tiers[index - 1] ?? null
        tierAfter = tiers[index]
      } else {
        tierBefore = tiers[index]
        tierAfter = tiers[index + 1] ?? null
      }
    }
    if (tierBefore?.ageMaxMinute === null) {
      return this.reportRetentionEdit(-1, 'No row can come after Older')
    }
    const ageBefore = tierBefore?.ageMaxMinute ?? 0
    const ageAfter = tierAfter?.ageMaxMinute ?? null
    const ageMaxNew = ageAfter === null
      ? (ageBefore > 0 ? ageBefore * 2 : 60)
      : Math.round((ageBefore + ageAfter) / 2)
    if (ageMaxNew <= ageBefore || (ageAfter !== null && ageMaxNew >= ageAfter)) {
      return this.reportRetentionEdit(
        -1,
        `No room for a new age between ${formatDuration(ageBefore)} and ${formatDuration(ageAfter ?? ageBefore)}`
      )
    }
    const spacingBefore = tierBefore?.spacingMinMinute ?? null
    const spacingAfter = tierAfter?.spacingMinMinute ?? null
    const spacingNew = spacingBefore !== null && spacingAfter !== null
      ? Math.round((spacingBefore + spacingAfter) / 2)
      : Math.max(1, Math.round((spacingBefore ?? spacingAfter ?? 1) / 2))
    const tierNew: RetentionTier = { ageMaxMinute: ageMaxNew, spacingMinMinute: spacingNew }
    return this.saveRetentionTiers([...tiers, tierNew], getRetentionRowId(tierNew))
  }

  async deleteRetentionTier(rowId: string | null): Promise<EditResult> {
    if (rowId === null) return this.reportRetentionEdit(-1, 'Select a row first')
    if (rowId === retentionRowIdOlder) {
      return this.reportRetentionEdit(
        -1,
        'The Older row cannot be deleted; it covers every snapshot beyond the previous age'
      )
    }
    const tiers = this.snapshotConfig.retentionTiers
    const tiersNext = tiers.filter((tier) => getRetentionRowId(tier) !== rowId)
    if (tiersNext.length === tiers.length) return this.reportRetentionEdit(-1, 'The row no longer exists')
    return this.saveRetentionTiers(tiersNext, null)
  }

  async resetRetentionTiers(): Promise<EditResult> {
    return this.saveRetentionTiers(
      snapshotConfigDefault.retentionTiers.map((tier) => ({ ...tier })),
      null,
      'Default cleaning policy restored'
    )
  }

  async saveRetentionTiers(
    tiersInput: RetentionTier[],
    rowIdSelectNext: string | null,
    successText = 'Cleaning policy saved'
  ): Promise<EditResult> {
    const tiersSorted = [...tiersInput].sort((tierA, tierB) => {
      if (tierA.ageMaxMinute === null) return 1
      if (tierB.ageMaxMinute === null) return -1
      return tierA.ageMaxMinute - tierB.ageMaxMinute
    })
    for (let index = 0; index < tiersSorted.length; index += 1) {
      const tier = tiersSorted[index]
      if (!(tier.spacingMinMinute > 0)) {
        return this.reportRetentionEdit(-1, 'The spacing must be longer than zero')
      }
      if (tier.ageMaxMinute !== null && !(tier.ageMaxMinute > 0)) {
        return this.reportRetentionEdit(-1, 'The age must be longer than zero')
      }
      const tierPrevious = tiersSorted[index - 1]
      if (tierPrevious && tierPrevious.ageMaxMinute === tier.ageMaxMinute) {
        return this.reportRetentionEdit(
          -1,
          `Two rows have the same age (${formatDuration(tier.ageMaxMinute ?? 0)})`
        )
      }
    }
    if (tiersSorted.length === 0 || tiersSorted[tiersSorted.length - 1].ageMaxMinute !== null) {
      return this.reportRetentionEdit(-1, 'The policy must end with the Older row')
    }
    const isSaved = await this.runSnapshotAction(
      'config',
      { action: 'snapshotUpdateConfig', changes: { retentionTiers: tiersSorted } },
      { loadingText: 'Saving cleaning policy...', successText }
    )
    // A failed save already set the popup message bar inside runSnapshotAction.
    if (!isSaved) return { code: -1, message: this.snapshotMessageState.messageText }
    // The background validates again and falls back to the defaults on an
    // invalid policy; the saved config is compared so that fallback is noticed.
    const isApplied = JSON.stringify(this.snapshotConfig.retentionTiers) === JSON.stringify(tiersSorted)
    runInAction(() => {
      this.retentionRowIdSelected = isApplied ? rowIdSelectNext : null
    })
    if (!isApplied) {
      return this.reportRetentionEdit(-1, 'The background rejected the policy and restored the defaults')
    }
    // runSnapshotAction already showed successText on the popup message bar.
    return { code: 0, message: successText }
  }

  // Shows an edit result on the popup message bar. A save goes through
  // runSnapshotAction, which sets the bar itself, so this is for the results
  // that stop before a save.
  reportRetentionEdit(code: number, message: string): EditResult {
    this.setSnapshotMessage(code === 0 ? 'success' : 'error', message)
    return { code, message }
  }

  // --- Snapshot detail menu actions ---

  // Open the given snapshot tabs as new browser tabs in the current window.
  async openSnapshotTabs(tabs: TabCopyItem[]) {
    if (tabs.length === 0) {
      this.setSnapshotMessage('error', 'Select at least one tab to open')
      return false
    }
    this.setSnapshotMessage('loading', tabs.length === 1 ? 'Opening tab...' : `Opening ${tabs.length} tabs...`)
    try {
      for (const tab of tabs) {
        await chrome.tabs.create({ url: tab.url, active: false })
      }
      this.setSnapshotMessage(
        'success',
        tabs.length === 1 ? 'Tab opened' : `${tabs.length} tabs opened`
      )
      return true
    } catch (error) {
      this.setSnapshotMessage('error', getErrorText(error))
      return false
    }
  }

  // Copy snapshot tabs into the clipboard, one '{url} | {title}' line per tab
  // (refer to /doc/import_export.md), like the Search tab menus.
  async copySnapshotTabsText(tabs: TabCopyItem[], sourceText = '') {
    try {
      if (tabs.length === 0) throw new Error('Select at least one tab to copy')
      await navigator.clipboard.writeText(getTabsClipboardText(tabs))
      this.setSnapshotMessage(
        'success',
        `Copied ${tabs.length} tab${tabs.length === 1 ? '' : 's'}${sourceText ? ` of ${sourceText}` : ''}`
      )
      return true
    } catch (error) {
      this.setSnapshotMessage('error', getErrorText(error))
      return false
    }
  }

  async openSnapshotDetail(snapshotIdInput?: string) {
    const snapshotId = snapshotIdInput ?? this.snapshotIdsSelected[0]
    if (!snapshotId) {
      this.setSnapshotMessage('error', 'Select one snapshot to view detail')
      return
    }
    if (!this.snapshotDetailIds.includes(snapshotId)) this.snapshotDetailIds.push(snapshotId)
    this.snapshotTabActiveId = `snapshot:${snapshotId}`
    this.ensureSnapshotSearch(snapshotId)
    if (this.snapshotById.has(snapshotId) || this.snapshotDetailIdLoading.has(snapshotId)) return
    await this.loadSnapshotDetail(snapshotId, 'Snapshot detail loaded')
  }

  ensureSnapshotSearch(snapshotId: string) {
    let searchCore = this.snapshotSearchById.get(snapshotId)
    if (!searchCore) {
      searchCore = new TabSearchCore({
        source: createWindowsTabQuerySource(
          () => this.snapshotById.get(snapshotId)?.windows ?? []
        ),
        getContextCountSide: () => this.tabContextCountSide,
        // A snapshot is searched locally and completely; no paging is needed.
        searchLimit: 100000
      })
      this.snapshotSearchById.set(snapshotId, searchCore)
    }
    return searchCore
  }

  getSnapshotSearch(snapshotId: string) {
    return this.snapshotSearchById.get(snapshotId) ?? null
  }

  // Data for the search bar, window match counts, and per-window context views
  // rendered inside one snapshot detail.
  getSnapshotSearchViewData(snapshotId: string): SnapshotViewSearchData | null {
    const searchCore = this.getSnapshotSearch(snapshotId)
    if (!searchCore) return null
    const windowSourceIdSelected =
      this.windowSourceIdSelectedBySnapshotId.get(snapshotId) ?? null
    const isActive = searchCore.textCommitted.trim().length > 0
    const context = windowSourceIdSelected !== null
      ? searchCore.contextByWindowId.get(windowSourceIdSelected) ?? null
      : null
    const itemsMatched = searchCore.items.filter(
      (item) => item.windowSourceId === windowSourceIdSelected
    )
    const tabIdSelectedSet = new Set(this.getTabIdsSelected(snapshotId))
    const isContextEnterEnabled = (
      isActive &&
      context === null &&
      itemsMatched.some((item) => tabIdSelectedSet.has(String(item.tabSourceId)))
    )
    const matchCountByWindowId: Record<string, number> = {}
    for (const [windowSourceId, matchCount] of searchCore.matchCountByWindowId) {
      matchCountByWindowId[String(windowSourceId)] = matchCount
    }
    return {
      textInput: searchCore.textInput,
      matchText: searchCore.textCommitted,
      isActive,
      isBusy: searchCore.isBusy,
      messageStatus: searchCore.messageStatus,
      messageText: searchCore.messageText,
      matchCountByWindowId,
      windowIdsInContext: [...searchCore.contextByWindowId.keys()],
      itemsMatched,
      context: context === null ? null : {
        tabCenterSourceId: context.tabCenterSourceId,
        items: context.items,
        isMoreBefore: context.isMoreBefore,
        isMoreAfter: context.isMoreAfter,
        isLoadingBefore: context.action === 'loadBefore',
        isLoadingAfter: context.action === 'loadAfter',
        countLoad: this.tabContextCountSide,
        scrollRequestCount: context.scrollRequestCount
      },
      isContextEnterEnabled
    }
  }

  setSnapshotSearchTextInput(snapshotId: string, text: string) {
    this.ensureSnapshotSearch(snapshotId).setTextInput(text)
  }

  // Enter the context view of the selected window, centered on the first
  // selected tab among that window's matched tabs.
  async enterSnapshotContext(snapshotId: string) {
    const searchCore = this.getSnapshotSearch(snapshotId)
    if (!searchCore) return false
    const windowSourceIdSelected =
      this.windowSourceIdSelectedBySnapshotId.get(snapshotId) ?? null
    if (windowSourceIdSelected === null) return false
    const tabIdSelectedSet = new Set(this.getTabIdsSelected(snapshotId))
    const tabCenter = searchCore.items.find((item) => (
      item.windowSourceId === windowSourceIdSelected &&
      tabIdSelectedSet.has(String(item.tabSourceId))
    ))
    if (!tabCenter) return false
    return searchCore.enterContext(tabCenter.tabSourceId)
  }

  exitSnapshotContext(snapshotId: string) {
    const searchCore = this.getSnapshotSearch(snapshotId)
    const windowSourceIdSelected =
      this.windowSourceIdSelectedBySnapshotId.get(snapshotId) ?? null
    if (!searchCore || windowSourceIdSelected === null) return
    searchCore.exitContext(windowSourceIdSelected)
  }

  async loadMoreSnapshotContext(snapshotId: string, direction: 'before' | 'after') {
    const searchCore = this.getSnapshotSearch(snapshotId)
    const windowSourceIdSelected =
      this.windowSourceIdSelectedBySnapshotId.get(snapshotId) ?? null
    if (!searchCore || windowSourceIdSelected === null) return false
    return searchCore.loadMoreContext(windowSourceIdSelected, direction)
  }

  async refreshSnapshotDetail(snapshotId: string) {
    if (!snapshotId) return
    if (!this.snapshotDetailIds.includes(snapshotId)) this.snapshotDetailIds.push(snapshotId)
    this.snapshotTabActiveId = `snapshot:${snapshotId}`
    await this.loadSnapshotDetail(snapshotId, 'Snapshot detail refreshed')
  }

  async loadSnapshotDetail(snapshotId: string, successText: string) {
    if (this.snapshotDetailIdLoading.has(snapshotId)) return
    this.snapshotDetailIdLoading.add(snapshotId)
    this.setSnapshotMessage('loading', 'Loading snapshot detail...')
    try {
      const response = await chrome.runtime.sendMessage({
        action: 'snapshotGet',
        snapshotId
      })
      if (!response?.success) throw new Error(response?.error ?? 'Snapshot loading failed')
      runInAction(() => {
        const snapshot = response.snapshot as SnapshotDetailData
        this.snapshotById.set(snapshotId, snapshot)
        // A reloaded snapshot body replaces the searched tree. The committed
        // search and the loaded context ranges are recomputed on it.
        const searchCore = this.ensureSnapshotSearch(snapshotId)
        if (searchCore.textCommitted) {
          void searchCore.search(true)
          void searchCore.refreshContexts()
        }
        const windowSourceIdSelected =
          this.windowSourceIdSelectedBySnapshotId.get(snapshotId)
        const isWindowStillPresent = snapshot.windows.some(
          (windowItem) => windowItem.windowSourceId === windowSourceIdSelected
        )
        this.windowSourceIdSelectedBySnapshotId.set(
          snapshotId,
          isWindowStillPresent
            ? windowSourceIdSelected ?? null
            : snapshot.windows[0]?.windowSourceId ?? null
        )
        const tabIdsSelected = this.getTabIdsSelected(snapshotId)
        const tabIdSet = new Set(
          snapshot.windows.flatMap((windowItem) => (
            windowItem.tabs.map((tab) => String(tab.tabSourceId))
          ))
        )
        this.tabIdsSelectedBySnapshotId.set(
          snapshotId,
          tabIdsSelected.filter((tabId) => tabIdSet.has(tabId))
        )
        this.setSnapshotMessage('success', successText)
      })
    } catch (error) {
      runInAction(() => {
        this.setSnapshotMessage('error', getErrorText(error))
      })
    } finally {
      runInAction(() => {
        this.snapshotDetailIdLoading.delete(snapshotId)
      })
    }
  }

  closeSnapshotDetailTab(tabId: string) {
    if (tabId === 'snapshot-list') return
    const snapshotId = tabId.replace('snapshot:', '')
    this.closeSnapshotDetailTabs([snapshotId])
  }

  closeSnapshotDetailTabs(snapshotIds: string[]) {
    const snapshotIdSet = new Set(snapshotIds.map(String))
    if (snapshotIdSet.size === 0) return
    const activeSnapshotId = this.snapshotTabActiveId.startsWith('snapshot:')
      ? this.snapshotTabActiveId.slice('snapshot:'.length)
      : ''
    this.snapshotDetailIds = this.snapshotDetailIds.filter((id) => !snapshotIdSet.has(id))
    snapshotIdSet.forEach((id) => {
      this.snapshotById.delete(id)
      this.windowSourceIdSelectedBySnapshotId.delete(id)
      this.tabIdsSelectedBySnapshotId.delete(id)
      this.snapshotDetailIdLoading.delete(id)
      this.snapshotSearchById.get(id)?.dispose()
      this.snapshotSearchById.delete(id)
    })
    if (activeSnapshotId && snapshotIdSet.has(activeSnapshotId)) {
      this.snapshotTabActiveId = 'snapshot-list'
    }
  }

  async runSnapshotAction(
    actionName: string,
    message: Record<string, unknown>,
    texts: { loadingText: string, successText: string }
  ) {
    if (this.isSnapshotBusy) return false
    this.snapshotAction = actionName
    this.setSnapshotMessage('loading', texts.loadingText)
    try {
      const response = await chrome.runtime.sendMessage(toPlainClone(message))
      if (!response?.success) throw new Error(response?.error ?? 'Snapshot operation failed')
      runInAction(() => {
        this.applySnapshotState(response.state)
        if (texts.successText) {
          this.setSnapshotMessage('success', texts.successText)
        }
      })
      return true
    } catch (error) {
      runInAction(() => {
        this.setSnapshotMessage('error', getErrorText(error))
      })
      return false
    } finally {
      runInAction(() => {
        this.snapshotAction = null
      })
    }
  }
}

function toPlainClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function getErrorText(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

// One clipboard line per tab, the format documented in /doc/import_export.md.
// Shared by the window-menu copy and the tab-menu copy.
function getTabsClipboardText(tabs: Array<{ url: string, title: string }>) {
  return tabs.map((tab) => `${tab.url} | ${tab.title}`).join('\n')
}

function getRetentionRowId(tier: RetentionTier) {
  return tier.ageMaxMinute === null ? retentionRowIdOlder : String(tier.ageMaxMinute)
}

function getSearchViewModeValid(value: unknown): TabSearchViewMode {
  if (value === 'window') return value
  return tabSearchViewModeDefault
}

function getTabContextCountSideValid(value: unknown) {
  const countValue = Math.round(Number(value))
  if (!Number.isFinite(countValue) || countValue < 1) return tabContextCountSideDefault
  return Math.min(100, countValue)
}

function getRecoveryEventColCountValid(value: unknown) {
  const countValue = Math.round(Number(value))
  if (!Number.isFinite(countValue) || countValue < 1) {
    return recoveryEventColCountDefault
  }
  return Math.min(8, countValue)
}

function getTabActionLoadingText(operation: string, tabCount: number) {
  if (operation === 'activate') return 'Opening tab...'
  if (operation === 'close') {
    return tabCount === 1 ? 'Closing tab...' : `Closing ${tabCount} tabs...`
  }
  if (operation.startsWith('duplicate')) return 'Duplicating tab...'
  return 'Moving tab...'
}

function getTabActionSuccessText(operation: string, tabCount: number) {
  if (operation === 'activate') return 'Tab activated'
  if (operation === 'close') {
    return tabCount === 1 ? 'Tab closed' : `${tabCount} tabs closed`
  }
  if (operation.startsWith('duplicate')) return 'Tab duplicated'
  return 'Tab moved'
}
