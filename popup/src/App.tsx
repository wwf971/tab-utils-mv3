import { useEffect, useState, type ComponentType } from 'react'
import { observer } from 'mobx-react-lite'
import { ExternalLink } from 'lucide-react'
import {
  ConfigPanel,
  MessageBar,
  MetadataKeyValues,
  NumValue,
  SegmentedControl,
  TabsOnTop,
  TabsOnTopTab,
  TabsOnTopTabLabel,
  type ConfigCustomControlProps
} from '@wwf971/react-comp-misc'
import { SnapshotList } from '@wwf971/tab-manage-frontend-common'
import {
  PopupStore,
  type SnapshotMaintenance
} from './PopupStore'
import { SearchPanel } from './SearchPanel'
import { isPageView, isPluginView, pageViewOpen, viewName } from './viewMode'
import { PluginListPanel } from './plugin/PluginListPanel'
import { PluginSubtabMode, PluginSubtabWorkspace } from './plugin/PluginSubtab'
import { RecoveryPanel } from './RecoveryPanel'
import { RemotePanel } from './remote/RemotePanel'
import { RemoteAccountPanel } from './remote/RemoteAccountPanel'
import { RemoteDialogs } from './remote/RemoteSettingsPanel'
import { SignInHint } from './remote/SignInHint'
import { SIGN_IN_FIRST } from './remote/signInText'
import { BookmarkPanel } from './bookmark/BookmarkPanel'
import type { SnapshotCloudStore } from './snapshot-cloud/SnapshotCloudStore'
import { SnapshotDetailPanel } from './SnapshotDetailPanel'
import { DuplicateGroupsPanel } from './duplicate/DuplicateGroupsPanel'
import { DuplicateRulesPanel } from './duplicate/DuplicateRulesPanel'
import { duplicateKeepPolicyDefault, duplicateMatchModeList } from './duplicate/DuplicateStore'
import iconUrl from '../../icon/icon-48x48.png'
import './App.css'

const badgeCurrentWindowValue = 'currentWindow'
const badgeTotalValue = 'total'

const SearchWorkspaceControl = observer(function SearchWorkspaceControl({
  value
}: ConfigCustomControlProps) {
  const store = value as PopupStore | null
  if (!store) return <div className="search-workspace-loading">Loading tab search...</div>
  return <SearchPanel store={store} />
})

const SearchWorkspaceModeControl = observer(function SearchWorkspaceModeControl({
  value
}: ConfigCustomControlProps) {
  const store = value as PopupStore | null
  if (!store) return null
  return (
    <div className="search-workspace-mode-control">
      <SegmentedControl
        data={{
          valueSelected: store.searchWorkspaceMode,
          segList: [
            { value: 'search', labelText: 'Search' },
            { value: 'all', labelText: 'All Windows' },
            { value: 'selected', labelText: 'Selected Tabs' },
            { value: 'current', labelText: 'Current Tab' }
          ]
        }}
        config={{ isDisabled: store.tabSearch.isBusy || store.isWindowsAllLoading }}
        onEvent={(eventType: string, eventData: Record<string, unknown>) => {
          if (eventType === 'valueSelectedChange') {
            store.setSearchWorkspaceMode(eventData.valueSelected)
          }
        }}
      />
    </div>
  )
})

// Modes of the Duplicates tab: the groups found in the open tabs, the key
// rules deciding which addresses are the same, and the closing options.
const DuplicateModeControl = observer(function DuplicateModeControl({
  value
}: ConfigCustomControlProps) {
  const store = value as PopupStore | null
  if (!store) return null
  const duplicate = store.duplicate
  const matchModeItem = duplicateMatchModeList.find((item) => item.value === duplicate.matchMode)
  return (
    <div className="search-workspace-mode-control duplicate-mode-control">
      <SegmentedControl
        data={{
          valueSelected: duplicate.mode,
          segList: [
            { value: 'groups', labelText: 'Duplicate Groups' },
            { value: 'rules', labelText: 'Key Rules' },
            { value: 'options', labelText: 'Options' }
          ]
        }}
        config={{ isDisabled: duplicate.isBusy }}
        onEvent={(eventType: string, eventData: Record<string, unknown>) => {
          if (eventType === 'valueSelectedChange') duplicate.setMode(eventData.valueSelected)
        }}
      />
      <div
        className="duplicate-match-mode"
        title={duplicate.isBusy
          ? 'Wait until the running action finishes'
          : `Same ${matchModeItem?.labelText ?? ''}: ${matchModeItem?.titleText ?? ''}`}
      >
        <span className="duplicate-match-mode-label">Same</span>
        <SegmentedControl
          data={{
            valueSelected: duplicate.matchMode,
            segList: duplicateMatchModeList.map(({ value, labelText }) => ({ value, labelText }))
          }}
          config={{ isDisabled: duplicate.isBusy }}
          onEvent={(eventType: string, eventData: Record<string, unknown>) => {
            if (eventType === 'valueSelectedChange') {
              void duplicate.updateSetting('duplicate_match_mode', eventData.valueSelected)
            }
          }}
        />
      </div>
    </div>
  )
})

const DuplicateWorkspaceControl = observer(function DuplicateWorkspaceControl({
  value
}: ConfigCustomControlProps) {
  const store = value as PopupStore | null
  if (!store) return <div className="search-workspace-loading">Loading duplicate tabs...</div>
  return store.duplicate.mode === 'rules'
    ? <DuplicateRulesPanel store={store.duplicate} />
    : <DuplicateGroupsPanel store={store.duplicate} />
})

const BookmarkWorkspaceControl = observer(function BookmarkWorkspaceControl({
  value
}: ConfigCustomControlProps) {
  const store = value as PopupStore | null
  if (!store) return <div className="search-workspace-loading">Loading bookmarks...</div>
  return <BookmarkPanel store={store.bookmark} />
})

// the tabs of the cloud; in the page of its own (viewMode.ts), this browser's tabs beside them:
// what is selected on the left is uploaded with the Search tab's own actions
const RemoteWorkspaceControl = observer(function RemoteWorkspaceControl({
  value
}: ConfigCustomControlProps) {
  const store = value as PopupStore | null
  if (!store) return <div className="search-workspace-loading">Loading remote tabs...</div>
  if (!isPageView) return <RemotePanel store={store.remote} plugin={store.plugin} />
  return (
    <div className="remote-page-sides">
      <div className="remote-page-side">
        <div className="remote-page-side-title">This browser</div>
        <SearchPanel store={store} />
      </div>
      <div className="remote-page-side">
        <div className="remote-page-side-title">Cloud</div>
        <RemotePanel store={store.remote} plugin={store.plugin} />
      </div>
    </div>
  )
})

// the account of the tab cloud: signing in and out, its settings
const RemoteAccountControl = observer(function RemoteAccountControl({ value }: ConfigCustomControlProps) {
  const store = value as PopupStore | null
  return store ? <RemoteAccountPanel store={store.remote} /> : null
})

// the plugins of the build, each on or off (doc/plugin.md)
const PluginListControl = observer(function PluginListControl({
  value
}: ConfigCustomControlProps) {
  const store = value as PopupStore | null
  if (!store) return null
  return <PluginListPanel store={store.plugin} />
})

// A tab the plugins that are on add to the popup: a row of its modes and its workspace
// (plugin/PluginSubtab.tsx). One control per tab and part, made once, so the tab keeps its state
// while the popup draws again.
const pluginSubtabControlByName = new Map<string, ComponentType<ConfigCustomControlProps>>()

function pluginSubtabControlGet(tabId: string, part: 'mode' | 'workspace') {
  const name = `${part}:${tabId}`
  let Control = pluginSubtabControlByName.get(name)
  if (!Control) {
    const Comp = part === 'mode' ? PluginSubtabMode : PluginSubtabWorkspace
    Control = observer(function PluginSubtabControl({ value }: ConfigCustomControlProps) {
      const store = value as PopupStore | null
      return store ? <Comp store={store.plugin} tabId={tabId} /> : null
    })
    pluginSubtabControlByName.set(name, Control)
  }
  return Control
}

function BadgeTabCountControl({
  value,
  item,
  isDisabled,
  onValueChange
}: ConfigCustomControlProps) {
  const valueList = Array.isArray(value) ? value : []
  const labelByValue: Record<string, string> = {
    [badgeCurrentWindowValue]: 'Current Window',
    [badgeTotalValue]: 'All Windows'
  }
  return (
    <div className="popup-chip-row">
      {(item.options ?? []).map((option) => {
        const optionValue = typeof option === 'string'
          ? option
          : String(option.value ?? option.id ?? '')
        const optionLabel = typeof option === 'string'
          ? labelByValue[option] ?? option
          : option.labelText ?? option.label ?? optionValue
        const isSelected = valueList.includes(optionValue)
        return (
          <button
            key={optionValue}
            type="button"
            className={`popup-chip${isSelected ? ' popup-chip-on' : ''}`}
            aria-pressed={isSelected}
            disabled={isDisabled}
            onClick={() => {
              const valueNext = isSelected
                ? valueList.filter((valueItem) => valueItem !== optionValue)
                : [...valueList, optionValue]
              onValueChange?.(valueNext)
            }}
          >
            {optionLabel}
          </button>
        )
      })}
    </div>
  )
}

// a tab of the Snapshots tab that is never closed (the list of this browser, the list in the cloud)
function SnapshotFixedTabLabel({
  isActive,
  onClick,
  text
}: {
  isActive?: boolean
  onClick?: () => void
  text: string
}) {
  return (
    <button
      type="button"
      className={`tab-on-top-btn snapshot-main-tab-button ${isActive ? 'active' : ''}`}
      onClick={onClick}
    >
      {text}
    </button>
  )
}

function SnapshotListTabLabel(props: { isActive?: boolean, onClick?: () => void }) {
  return <SnapshotFixedTabLabel {...props} text="Snapshots" />
}

function SnapshotCloudTabLabel(props: { isActive?: boolean, onClick?: () => void }) {
  return <SnapshotFixedTabLabel {...props} text="In the Cloud" />
}

const RecoveryWorkspaceControl = observer(function RecoveryWorkspaceControl({
  value
}: ConfigCustomControlProps) {
  const store = value as PopupStore | null
  if (!store) return <div className="recovery-empty">Loading recovery data...</div>
  return <RecoveryPanel store={store} />
})

const RetentionPolicyControl = observer(function RetentionPolicyControl({
  value,
  isDisabled
}: ConfigCustomControlProps) {
  const store = value as PopupStore | null
  if (!store) return <div className="snapshot-workspace-loading">Loading cleaning policy...</div>
  const isLocked = isDisabled === true || store.isSnapshotBusy
  const maintenance = store.snapshotMaintenance

  // The tiers are rows of a key/value editor (refer to /doc/snapshot.md
  // "Cleaning policy editor"): the key is the age limit of the tier, the value
  // its minimum spacing. The store sorts the tiers by age after every edit.
  // The editor's message line stays hidden; the popup message bar shows the
  // outcome, including a save it already reports.
  return (
    <div className="retention-panel">
      <div className="retention-description">
        Snapshots are thinned out as they age. Each row sets how far apart the
        kept snapshots must be for snapshots up to that age; the Older row covers
        everything beyond the last age. The newest snapshot and pinned
        snapshots are always kept.
      </div>
      <MetadataKeyValues
        data={{
          headerKeyText: 'Snapshot age up to',
          headerValueText: 'Keep one snapshot every',
          rows: store.retentionRows,
          selectedRowId: store.retentionRowIdSelected
        }}
        config={{
          isLocked,
          isTitleVisible: false,
          isMessageVisible: false,
          isMoveVisible: false,
          labelTextByButtonId: { addAtEnd: 'Add' },
          keyColWidth: '140px'
        }}
        compActionsAfter={(
          <>
            <button
              type="button"
              className="control-bar-button"
              disabled={isLocked}
              title="Replace the policy with the built-in default tiers"
              onClick={() => { void store.resetRetentionTiers() }}
            >
              Restore Default Policy
            </button>
            <button
              type="button"
              className="control-bar-button"
              disabled={isLocked}
              title="Apply the policy to the stored snapshots now"
              onClick={() => store.cleanSnapshots()}
            >
              Run Cleaning Now
            </button>
          </>
        )}
        onEvent={(eventType, eventData) => {
          if (eventType === 'selectedRowIdChange') {
            store.setRetentionRowIdSelected((eventData.selectedRowId as string | null) ?? null)
            return undefined
          }
          if (eventType === 'cellUpdate') {
            return store.updateRetentionTierCell(
              String(eventData.rowId),
              eventData.field as 'key' | 'value',
              String(eventData.nextValue ?? '')
            )
          }
          if (eventType === 'addAtEnd') return store.addRetentionTier('end', null)
          if (eventType === 'addAbove') {
            return store.addRetentionTier('above', (eventData.selectedRowId as string | null) ?? null)
          }
          if (eventType === 'addBelow') {
            return store.addRetentionTier('below', (eventData.selectedRowId as string | null) ?? null)
          }
          if (eventType === 'delete') {
            return store.deleteRetentionTier((eventData.selectedRowId as string | null) ?? null)
          }
          return undefined
        }}
      />
      {maintenance.snapshotLastErrorText ? (
        <div className="snapshot-error-text">{maintenance.snapshotLastErrorText}</div>
      ) : null}
    </div>
  )
})

function NumValueConfigControl({
  value,
  isDisabled,
  onValueChange,
  unitText,
  min,
  max,
  step
}: ConfigCustomControlProps & {
  unitText: string
  min: number
  max: number
  step: number
}) {
  return (
    <NumValue
      data={{ value: Number(value) }}
      config={{
        min,
        max,
        step,
        isDisabled,
        unitText
      }}
      onEvent={(eventType, eventData) => {
        if (eventType === 'valueChangeAttempt') {
          onValueChange?.(Number(eventData.value))
        }
      }}
    />
  )
}

function UrlEventIntervalControl(props: ConfigCustomControlProps) {
  return (
    <NumValueConfigControl
      {...props}
      unitText="seconds"
      min={1}
      max={3600}
      step={1}
    />
  )
}

function SnapshotIntervalControl(props: ConfigCustomControlProps) {
  return (
    <NumValueConfigControl
      {...props}
      unitText="minutes"
      min={0.5}
      max={1440}
      step={0.5}
    />
  )
}

function CleanIntervalControl(props: ConfigCustomControlProps) {
  return (
    <NumValueConfigControl
      {...props}
      unitText="minutes"
      min={1}
      max={1440}
      step={1}
    />
  )
}

function ContextTabCountControl(props: ConfigCustomControlProps) {
  return (
    <NumValueConfigControl
      {...props}
      unitText="tabs"
      min={1}
      max={100}
      step={1}
    />
  )
}

function StorageUsageControl({ value }: ConfigCustomControlProps) {
  const maintenance = (value ?? {}) as SnapshotMaintenance
  return (
    <div className={`snapshot-storage-usage ${maintenance.isStorageWarning ? 'snapshot-storage-warning' : ''}`}>
      <span>Snapshots {formatByteCount(Number(maintenance.snapshotStorageByte ?? 0))}</span>
      <span>Events {formatByteCount(Number(maintenance.eventStorageByte ?? 0))}</span>
      <span>Total {formatByteCount(Number(maintenance.storageTotalByte ?? 0))}</span>
    </div>
  )
}

const LocalStorageOverviewControl = observer(function LocalStorageOverviewControl({
  value,
  isDisabled
}: ConfigCustomControlProps) {
  const store = value as PopupStore | null
  if (!store) return <div className="local-storage-overview-loading">Loading storage usage...</div>
  const maintenance = store.snapshotMaintenance
  const snapshotCount = Number(maintenance.snapshotCount ?? store.snapshots.length)
  const eventCount = Number(maintenance.eventCount ?? 0)

  return (
    <div className="local-storage-overview">
      <div className="local-storage-overview-header">
        <div>Data</div>
        <div className="local-storage-overview-value">Stored items</div>
        <div className="local-storage-overview-value">Space used</div>
      </div>
      <div className="local-storage-overview-row">
        <div className="local-storage-overview-name">Snapshots</div>
        <div className="local-storage-overview-value">{formatItemCount(snapshotCount, 'snapshot')}</div>
        <div className="local-storage-overview-value">
          {formatByteCount(Number(maintenance.snapshotStorageByte ?? 0))}
        </div>
      </div>
      <div className="local-storage-overview-row">
        <div className="local-storage-overview-name">Events</div>
        <div className="local-storage-overview-value">{formatItemCount(eventCount, 'event')}</div>
        <div className="local-storage-overview-value">
          {formatByteCount(Number(maintenance.eventStorageByte ?? 0))}
        </div>
      </div>
      <div className="local-storage-overview-total">
        <div>Total extension local storage</div>
        <div className="local-storage-overview-value">
          {formatByteCount(Number(maintenance.storageTotalByte ?? 0))}
        </div>
      </div>
      <button
        type="button"
        className="control-bar-button local-storage-refresh-button"
        disabled={isDisabled === true || store.isSnapshotBusy}
        onClick={() => store.refreshSnapshotState(true)}
      >
        Refresh usage
      </button>
    </div>
  )
})

// the snapshots this browser keeps in the cloud (SnapshotCloudStore): read when shown
const SnapshotCloudPanel = observer(function SnapshotCloudPanel({ store }: { store: SnapshotCloudStore }) {
  const isLoggedIn = store.remote.isLoggedIn
  useEffect(() => {
    if (!store.readAt && isLoggedIn) void store.load()
  }, [store, isLoggedIn])
  const isSelected = store.snapshotIdsSelected.length > 0
  if (!isLoggedIn) {
    return (
      <div className="snapshot-list-panel">
        <SignInHint store={store.remote} says="The snapshots you keep in the cloud are listed here" />
      </div>
    )
  }
  return (
    <div className="snapshot-list-panel">
      <div className={`snapshot-cloud-message tab-search-message-${store.messageStatus}`}>
        {store.messageText || 'Snapshots kept in the cloud'}
        {store.progressText ? ` (${store.progressText})` : ''}
      </div>
      <SnapshotList
        data={{ snapshots: store.listItems, snapshotIdsSelected: store.snapshotIdsSelected }}
        config={{
          isBusy: store.isBusy,
          bodyHeight: 168,
          isDefaultButtonShown: false,
          buttonExtraList: [
            { id: 'cloud-get', labelText: 'Bring into This Browser', titleText: 'Copy the selected snapshots into this browser (pinned); restore one from the Restore tab', isDisabled: store.isBusy || !isSelected, onClick: () => void store.download([...store.snapshotIdsSelected]) },
            { id: 'cloud-pin', labelText: store.isEverySelectedPinned ? 'Unpin Selected' : 'Pin Selected', titleText: 'A pinned snapshot is never removed to make room', isDisabled: store.isBusy || !isSelected, onClick: () => void store.pinToggle() },
            { id: 'cloud-remove', labelText: 'Remove Selected', isDisabled: store.isBusy || !isSelected, onClick: () => void store.remove() },
            { id: 'cloud-read', labelText: 'Read Again', isDisabled: store.isBusy, onClick: () => void store.load() }
          ]
        }}
        onEvent={(eventType, eventData) => {
          if (eventType === 'snapshotIdsSelectedChange') store.setSelected([...(eventData.snapshotIds as string[] ?? [])].map(String))
        }}
      />
    </div>
  )
})

const SnapshotWorkspaceControl = observer(function SnapshotWorkspaceControl({
  value,
  isDisabled
}: ConfigCustomControlProps) {
  const store = value as PopupStore | null
  if (!store) return <div className="snapshot-workspace-loading">Loading snapshots...</div>
  const isBusy = isDisabled === true || store.isSnapshotBusy

  return (
    <div className="snapshot-workspace">
      <TabsOnTop
        defaultTab={store.snapshotTabActiveId}
        defaultKeepMounted={false}
        autoSwitchToNewTab={false}
        allowCloseTab
        onTabChange={store.setSnapshotTabActiveId}
        onTabClose={store.closeSnapshotDetailTab}
      >
        <TabsOnTopTabLabel>
          <SnapshotListTabLabel />
        </TabsOnTopTabLabel>
        <TabsOnTopTab tabKey="snapshot-list" label="Snapshots">
          <div className="snapshot-list-panel">
            <SnapshotList
              data={{
                snapshots: store.snapshots,
                snapshotIdsSelected: store.snapshotIdsSelected,
                buttonOffsetLeft: store.getButtonOffsetLeft('snapshot-list')
              }}
              config={{
                isBusy,
                bodyHeight: 168,
                colWidthById: store.getFolderColWidthById('snapshot-list'),
                buttonExtraList: [{
                  id: 'cloud-put',
                  labelText: 'Put in Cloud',
                  titleText: store.remote.isLoggedIn ? 'Keep a copy of the selected snapshots in the cloud' : SIGN_IN_FIRST,
                  isDisabled: isBusy || store.snapshotCloud.isBusy || !store.remote.isLoggedIn || store.snapshotIdsSelected.length === 0,
                  onClick: () => {
                    store.setSnapshotTabActiveId('snapshot-cloud')
                    void store.snapshotCloud.upload([...store.snapshotIdsSelected])
                  }
                }]
              }}
              onEvent={(eventType, eventData) => {
                if (eventType === 'snapshotIdsSelectedChange') {
                  store.setSnapshotIdsSelected(
                    [...(eventData.snapshotIds as string[] ?? [])].map(String)
                  )
                }
                if (eventType === 'snapshotCreateAttempt') store.createSnapshot()
                if (eventType === 'snapshotPinToggleAttempt') {
                  store.toggleSnapshotsPinned(store.snapshotIdsSelected)
                }
                if (eventType === 'snapshotDeleteAttempt') {
                  store.deleteSnapshots(store.snapshotIdsSelected)
                }
                if (eventType === 'snapshotDetailOpenAttempt') {
                  store.openSnapshotDetail(eventData.snapshotId as string | undefined)
                }
                if (eventType === 'buttonOffsetChange') {
                  store.setButtonOffsetLeft('snapshot-list', Number(eventData.offsetLeft))
                }
                if (eventType === 'colWidthByIdChange') {
                  store.setFolderColWidthById(
                    'snapshot-list',
                    eventData.colWidthById as Record<string, number>
                  )
                }
              }}
            />
          </div>
        </TabsOnTopTab>
        <TabsOnTopTabLabel>
          <SnapshotCloudTabLabel />
        </TabsOnTopTabLabel>
        <TabsOnTopTab tabKey="snapshot-cloud" label="In the Cloud">
          <SnapshotCloudPanel store={store.snapshotCloud} />
        </TabsOnTopTab>
        {store.snapshotDetailIds.map((snapshotId) => {
          const metadata = store.snapshots.find((item) => item.snapshotId === snapshotId)
          return (
            <TabsOnTopTab
              key={snapshotId}
              tabKey={`snapshot:${snapshotId}`}
              label={metadata?.snapshotGenerateAtText ?? snapshotId}
            >
              <SnapshotDetailPanel store={store} snapshotId={snapshotId} isBusy={isBusy} />
            </TabsOnTopTab>
          )
        })}
      </TabsOnTop>
    </div>
  )
})

function formatByteCount(byteCount: number) {
  if (byteCount < 1024) return `${byteCount} B`
  if (byteCount < 1024 * 1024) return `${(byteCount / 1024).toFixed(1)} KiB`
  return `${(byteCount / 1024 / 1024).toFixed(1)} MiB`
}

function formatItemCount(itemCount: number, itemName: string) {
  return `${itemCount} ${itemName}${itemCount === 1 ? '' : 's'}`
}

const PopupConfigContent = observer(function PopupConfigContent({
  store
}: {
  store: PopupStore
}) {
  const pluginSubtabList = store.plugin.subtabList
  const settings: Record<string, unknown> = {
    pluginList: store,
    remoteAccount: store,
    searchWorkspaceMode: store,
    searchWorkspace: store,
    duplicateMode: store,
    duplicateWorkspace: store,
    duplicate_keep_policy: store.duplicate.keepPolicy,
    duplicate_pinned_protected: store.duplicate.isPinnedProtected,
    remoteWorkspace: store,
    bookmarkWorkspace: store,
    enable_move_new_tab_next_to_current: store.isMoveNewTabNextToCurrentEnabled,
    search_context_tab_count_side: store.tabContextCountSide,
    search_view_default: store.searchViewDefault,
    badge_tab_counts: store.badgeTabCounts,
    localStorageOverview: store,
    isSnapshotEnabled: store.snapshotConfig.isSnapshotEnabled,
    isEventLogEnabled: store.snapshotConfig.isEventLogEnabled,
    snapshotIntervalMinute: store.snapshotConfig.snapshotIntervalMinute,
    cleanIntervalMinute: store.snapshotConfig.cleanIntervalMinute,
    isPrivateIncluded: store.snapshotConfig.isPrivateIncluded,
    isTabGroupIncluded: store.snapshotConfig.isTabGroupIncluded,
    isTabSelectionIncluded: store.snapshotConfig.isTabSelectionIncluded,
    tabUrlEventIntervalSecond: store.snapshotConfig.tabUrlEventIntervalSecond,
    storageWarningByte: store.snapshotConfig.storageWarningByte,
    storageUsage: store.snapshotMaintenance,
    snapshotWorkspace: store,
    snapshotCleaning: store,
    recoveryWorkspace: store
  }
  for (const subtab of pluginSubtabList) {
    settings[`${subtab.id}_mode`] = store
    settings[`${subtab.id}_workspace`] = store
  }
  const configStruct = {
    activeSubtabId: store.configSubtabId,
    items: [
      {
        id: 'search_subtab',
        name: 'Search',
        type: 'subtab',
        children: [
          {
            id: 'searchWorkspaceMode',
            label: 'Search panel mode',
            type: 'custom',
            compName: 'searchWorkspaceMode',
            isFullWidth: true,
            defaultValue: null
          },
          {
            id: 'search_group',
            label: 'Search open tabs',
            type: 'group',
            isFrameVisible: false,
            children: [
              {
                id: 'searchWorkspace',
                label: 'Search open tabs',
                type: 'custom',
                compName: 'searchWorkspace',
                isFullWidth: true,
                defaultValue: null
              }
            ]
          }
        ]
      },
      {
        id: 'duplicate_subtab',
        name: 'Duplicates',
        type: 'subtab',
        children: [
          {
            id: 'duplicateMode',
            label: 'Duplicates panel mode',
            type: 'custom',
            compName: 'duplicateMode',
            isFullWidth: true,
            defaultValue: null
          },
          store.duplicate.mode === 'options'
            ? {
              id: 'duplicate_options',
              label: 'Closing duplicate tabs',
              type: 'group',
              children: [
                {
                  id: 'duplicate_keep_policy',
                  label: 'Tab kept in a group',
                  description: 'If no current, pinned or active tab decides',
                  type: 'enum',
                  options: [
                    { value: 'recent', labelText: 'Most recently used' },
                    { value: 'first', labelText: 'Leftmost' },
                    { value: 'last', labelText: 'Rightmost' }
                  ],
                  defaultValue: duplicateKeepPolicyDefault
                },
                {
                  id: 'duplicate_pinned_protected',
                  label: 'Keep pinned tabs open',
                  description: 'Close Extras and Close Others never close a pinned tab',
                  type: 'boolean',
                  defaultValue: true
                }
              ]
            }
            : {
              id: 'duplicate_group',
              label: 'Duplicate tabs',
              type: 'group',
              isFrameVisible: false,
              children: [
                {
                  id: 'duplicateWorkspace',
                  label: 'Duplicate tabs',
                  type: 'custom',
                  compName: 'duplicateWorkspace',
                  isFullWidth: true,
                  defaultValue: null
                }
              ]
            }
        ]
      },
      {
        id: 'remote_subtab',
        name: 'Remote',
        type: 'subtab',
        children: [
          {
            id: 'remote_group',
            label: 'Remote tabs',
            type: 'group',
            isFrameVisible: false,
            children: [
              {
                id: 'remoteWorkspace',
                label: 'Remote tabs',
                type: 'custom',
                compName: 'remoteWorkspace',
                isFullWidth: true,
                defaultValue: null
              }
            ]
          }
        ]
      },
      {
        id: 'bookmark_subtab',
        name: 'Bookmarks',
        type: 'subtab',
        children: [
          {
            id: 'bookmark_group',
            label: 'Bookmarks',
            type: 'group',
            isFrameVisible: false,
            children: [
              {
                id: 'bookmarkWorkspace',
                label: 'Bookmarks',
                type: 'custom',
                compName: 'bookmarkWorkspace',
                isFullWidth: true,
                defaultValue: null
              }
            ]
          }
        ]
      },
      // the tabs of the plugins that are on
      ...pluginSubtabList.map((subtab) => ({
        id: subtab.id,
        name: subtab.name,
        type: 'subtab',
        children: [
          ...(subtab.modeList.length > 1
            ? [{
              id: `${subtab.id}_mode`,
              label: `${subtab.name} panel mode`,
              type: 'custom',
              compName: `pluginSubtab:mode:${subtab.tabId}`,
              isFullWidth: true,
              defaultValue: null
            }]
            : []),
          {
            id: `${subtab.id}_group`,
            label: subtab.name,
            type: 'group',
            isFrameVisible: false,
            children: [
              {
                id: `${subtab.id}_workspace`,
                label: subtab.name,
                type: 'custom',
                compName: `pluginSubtab:workspace:${subtab.tabId}`,
                isFullWidth: true,
                defaultValue: null
              }
            ]
          }
        ]
      })),
      {
        id: 'common_subtab',
        name: 'Common',
        type: 'subtab',
        children: [
          {
            id: 'tab_cloud_account',
            label: 'Tab Cloud',
            type: 'group',
            children: [
              {
                id: 'remoteAccount',
                label: 'Account of the tab cloud',
                type: 'custom',
                compName: 'remoteAccount',
                isFullWidth: true,
                defaultValue: null
              }
            ]
          },
          {
            id: 'tab_behavior',
            label: 'Tab Behavior',
            type: 'group',
            children: [
              {
                id: 'enable_move_new_tab_next_to_current',
                label: 'Open new tab next to current',
                description: 'New tabs open next to the current tab instead of at the end',
                type: 'boolean',
                defaultValue: true
              },
              {
                id: 'search_context_tab_count_side',
                label: 'Context tabs each side',
                description: 'Tabs shown before and after the center tab in the search context view',
                type: 'custom',
                compName: 'contextTabCount',
                defaultValue: 10
              },
              {
                id: 'search_view_default',
                label: 'Default search view',
                description: 'View of search results when the popup opens: one flat list or windows at the left side',
                type: 'enum',
                options: [
                  { value: 'list', labelText: 'List' },
                  { value: 'window', labelText: 'Windows' }
                ],
                defaultValue: 'list'
              }
            ]
          },
          {
            id: 'badge_display',
            label: 'Badge Display',
            type: 'group',
            children: [
              {
                id: 'badge_tab_counts',
                label: 'Tab counts',
                description: 'Choose the tab numbers displayed on the extension icon',
                type: 'custom',
                compName: 'badgeTabCount',
                options: [badgeCurrentWindowValue, badgeTotalValue],
                defaultValue: [badgeCurrentWindowValue, badgeTotalValue]
              }
            ]
          },
          {
            id: 'plugin_group',
            label: 'Plugins',
            type: 'group',
            children: [
              {
                id: 'pluginList',
                label: 'Plugins',
                type: 'custom',
                compName: 'pluginList',
                isFullWidth: true,
                defaultValue: null
              }
            ]
          },
          {
            id: 'local_storage',
            label: 'Local Storage',
            type: 'group',
            children: [
              {
                id: 'localStorageOverview',
                label: 'Storage usage',
                type: 'custom',
                compName: 'localStorageOverview',
                isFullWidth: true,
                defaultValue: null
              }
            ]
          }
        ]
      },
      {
        id: 'snapshot_subtab',
        name: 'Snapshots',
        type: 'subtab',
        children: [
          {
            id: 'snapshot_list_group',
            label: 'Snapshots',
            type: 'group',
            isFrameVisible: false,
            children: [
              {
                id: 'snapshotWorkspace',
                label: 'Snapshot workspace',
                type: 'custom',
                compName: 'snapshotWorkspace',
                isFullWidth: true,
                defaultValue: null
              }
            ]
          },
          {
            id: 'snapshot_automatic',
            label: 'Automatic capture',
            type: 'group',
            children: [
              {
                id: 'isSnapshotEnabled',
                label: 'Automatic snapshots',
                type: 'boolean',
                defaultValue: true
              },
              {
                id: 'snapshotIntervalMinute',
                label: 'Snapshot interval',
                description: 'Time between automatic snapshots',
                type: 'custom',
                compName: 'snapshotInterval',
                defaultValue: 5
              },
              {
                id: 'cleanIntervalMinute',
                label: 'Clean interval',
                description: 'Time between automatic snapshot cleaning runs',
                type: 'custom',
                compName: 'cleanInterval',
                defaultValue: 10
              },
              {
                id: 'isEventLogEnabled',
                label: 'Event logging',
                type: 'boolean',
                defaultValue: true
              },
              {
                id: 'tabUrlEventIntervalSecond',
                label: 'URL event interval',
                description: 'Minimum time between URL events for one tab',
                type: 'custom',
                compName: 'urlEventInterval',
                defaultValue: 10
              },
              {
                id: 'isPrivateIncluded',
                label: 'Include private windows',
                type: 'boolean',
                defaultValue: false
              },
              {
                id: 'isTabGroupIncluded',
                label: 'Include tab groups',
                type: 'boolean',
                defaultValue: true
              },
              {
                id: 'isTabSelectionIncluded',
                label: 'Include tab selection',
                type: 'boolean',
                defaultValue: true
              },
              {
                id: 'storageWarningByte',
                label: 'Snapshot warning size',
                description: 'Show a warning after this many bytes',
                type: 'number',
                defaultValue: 8388608
              },
              {
                id: 'storageUsage',
                label: 'Storage used',
                description: 'Local storage currently used by snapshots and events',
                type: 'custom',
                compName: 'storageUsage',
                defaultValue: null
              }
            ]
          },
          {
            id: 'snapshot_cleaning',
            label: 'Cleaning policy',
            type: 'group',
            children: [
              {
                id: 'snapshotCleaning',
                label: 'Cleaning policy',
                type: 'custom',
                compName: 'snapshotCleaning',
                isFullWidth: true,
                defaultValue: null
              }
            ]
          }
        ]
      },
      {
        id: 'restore_subtab',
        name: 'Restore',
        type: 'subtab',
        children: [
          {
            id: 'recovery_group',
            label: 'Restore last known state',
            type: 'group',
            isFrameVisible: false,
            children: [
              {
                id: 'recoveryWorkspace',
                label: 'Recovery workspace',
                type: 'custom',
                compName: 'recoveryWorkspace',
                isFullWidth: true,
                defaultValue: null
              }
            ]
          }
        ]
      }
    ],
    getComp: (compName: string) => {
      if (compName === 'searchWorkspaceMode') return SearchWorkspaceModeControl
      if (compName === 'searchWorkspace') return SearchWorkspaceControl
      if (compName === 'duplicateMode') return DuplicateModeControl
      if (compName === 'duplicateWorkspace') return DuplicateWorkspaceControl
      if (compName === 'remoteWorkspace') return RemoteWorkspaceControl
      if (compName === 'bookmarkWorkspace') return BookmarkWorkspaceControl
      if (compName === 'badgeTabCount') return BadgeTabCountControl
      if (compName === 'localStorageOverview') return LocalStorageOverviewControl
      if (compName === 'snapshotInterval') return SnapshotIntervalControl
      if (compName === 'cleanInterval') return CleanIntervalControl
      if (compName === 'contextTabCount') return ContextTabCountControl
      if (compName === 'urlEventInterval') return UrlEventIntervalControl
      if (compName === 'storageUsage') return StorageUsageControl
      if (compName === 'snapshotWorkspace') return SnapshotWorkspaceControl
      if (compName === 'snapshotCleaning') return RetentionPolicyControl
      if (compName === 'recoveryWorkspace') return RecoveryWorkspaceControl
      if (compName === 'pluginList') return PluginListControl
      if (compName === 'remoteAccount') return RemoteAccountControl
      if (compName.startsWith('pluginSubtab:')) {
        const [, part, tabId] = compName.split(':')
        return pluginSubtabControlGet(tabId, part === 'mode' ? 'mode' : 'workspace')
      }
      return null
    }
  }

  const snapshotConfigKeys = new Set([
    'isSnapshotEnabled',
    'isEventLogEnabled',
    'snapshotIntervalMinute',
    'cleanIntervalMinute',
    'isPrivateIncluded',
    'isTabGroupIncluded',
    'isTabSelectionIncluded',
    'tabUrlEventIntervalSecond',
    'storageWarningByte'
  ])

  return (
    <ConfigPanel
      data={settings}
      config={configStruct}
      onEvent={(eventType, eventData) => {
        if (eventType === 'activeSubtabChange') {
          store.setConfigSubtabId(eventData.subtabId ?? 'search_subtab')
          return undefined
        }
        if (eventType !== 'valueChangeAttempt' && eventType !== 'valueDefaultSetAttempt') {
          return undefined
        }
        const valueId = eventData.valueId ?? ''
        if (valueId.startsWith('duplicate_')) {
          return store.duplicate.updateSetting(valueId, eventData.value)
        }
        if (snapshotConfigKeys.has(valueId)) {
          const value = (
            valueId === 'snapshotIntervalMinute' ||
            valueId === 'cleanIntervalMinute' ||
            valueId === 'tabUrlEventIntervalSecond' ||
            valueId === 'storageWarningByte'
          )
            ? Number(eventData.value)
            : Boolean(eventData.value)
          return store.updateSnapshotConfig({ [valueId]: value })
        }
        return store.updateCommonSetting(valueId, eventData.value)
      }}
    />
  )
})

// What the extension is doing, said beside the title: a mark while nothing is going on ("Ready"),
// the message of the last thing done with its Dismiss while there is one.
const PopupStatus = observer(function PopupStatus({ store }: { store: PopupStore }) {
  return (
    <div className="popup-status">
      <MessageBar
        data={{
          messageState: store.snapshotMessageState,
          idleText: 'Ready'
        }}
        config={{
          isPersistent: true,
          isOneLine: true,
          isBusy: store.isSnapshotBusy,
          heightSize: 'sm'
        }}
        onEvent={(eventType) => {
          if (eventType === 'dismissMessageRequest') {
            store.dismissSnapshotMessage()
          }
        }}
      />
    </div>
  )
})

// The tabs and the content of the one shown. The content area of the config panel is the one box
// that scrolls (refer to /doc/popup_size.md); this frame never does.
const PopupPanel = observer(function PopupPanel({ store }: { store: PopupStore }) {
  return (
    <div className="popup-config-panel">
      <PopupConfigContent store={store} />
    </div>
  )
})

// A page of a plugin (?view=name, opened in a browser tab): drawn by the popup part of the plugin
// that names the view, with the plugin's own store. Refer to /doc/plugin.md.
const PluginViewPage = observer(function PluginViewPage({ store }: { store: PopupStore }) {
  const view = store.plugin.viewGet(viewName ?? '')
  if (view) return <view.Comp store={view.store} />
  return (
    <div className="plugin-view-wait">
      {store.plugin.isLoaded && store.plugin.loadingIdSet.size === 0 && !store.plugin.pluginList.some((plugin) => plugin.isStarted)
        ? 'This page belongs to a plugin that is turned off. Turn it on in the popup: Common, Plugins.'
        : 'Loading...'}
    </div>
  )
})

const App = observer(function App() {
  const [store] = useState(() => new PopupStore())

  useEffect(() => {
    store.initialize()
    return () => store.dispose()
  }, [store])

  if (isPluginView) return <PluginViewPage store={store} />

  return (
    <div className="popup-container">
      <div className="popup-header">
        <img className="popup-header-icon" src={iconUrl} alt="" />
        <div className="popup-title">Tab Utils</div>
        {store.isLoading ? <div className="popup-status" /> : <PopupStatus store={store} />}
        {isPageView ? null : (
          <button
            type="button"
            className="control-bar-button popup-header-page"
            title="This browser and the cloud side by side, in a tab of its own"
            onClick={() => void pageViewOpen()}
          >
            <ExternalLink size={12} strokeWidth={2} aria-hidden="true" />
            Open in a Tab
          </button>
        )}
      </div>
      {store.isLoading ? (
        <div className="loading">Loading...</div>
      ) : (
        <PopupPanel store={store} />
      )}
      <RemoteDialogs store={store.remote} />
    </div>
  )
})

export default App
