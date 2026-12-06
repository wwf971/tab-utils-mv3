import { useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { MenuComp } from '@wwf971/react-comp-misc'
import { SnapshotView } from '@wwf971/tab-manage-frontend-common'
import { PopupStore, type TabCopyItem } from './PopupStore'

// Detail of one snapshot inside the Snapshots workspace: the shared
// SnapshotView plus the right-click menus of its tab rows and windows. The
// menu anchoring follows the Search panel: the click offset inside the row
// rect is kept so the menu stays static relative to its row while scrolling.
interface TabRowMenuState {
  tabSourceId: number
  posOpen: { x: number, y: number }
  offsetX: number
  offsetY: number
}

interface WindowRowMenuState {
  windowSourceId: number
  posOpen: { x: number, y: number }
  offsetX: number
  offsetY: number
}

export const SnapshotDetailPanel = observer(function SnapshotDetailPanel({
  store,
  snapshotId,
  isBusy
}: {
  store: PopupStore
  snapshotId: string
  isBusy: boolean
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const [tabRowMenu, setTabRowMenu] = useState<TabRowMenuState | null>(null)
  const [windowRowMenu, setWindowRowMenu] = useState<WindowRowMenuState | null>(null)
  const snapshot = store.snapshotById.get(snapshotId) ?? null
  if (!snapshot) {
    return <div className="snapshot-detail-loading">Loading snapshot detail...</div>
  }

  const search = store.getSnapshotSearchViewData(snapshotId) ?? undefined
  const windowSourceIdSelected = store.windowSourceIdSelectedBySnapshotId.get(snapshotId) ?? null
  const windowSelected = snapshot.windows.find(
    (windowItem) => windowItem.windowSourceId === windowSourceIdSelected
  ) ?? snapshot.windows[0]
  const tabIdsSelected = store.getTabIdsSelected(snapshotId)
  const tabIdSelectedSet = new Set(tabIdsSelected)
  // Selected tabs in row order, the tabs the right-click tab menu acts on.
  const tabsSelected: TabCopyItem[] = (windowSelected?.tabs ?? [])
    .filter((tab) => tabIdSelectedSet.has(String(tab.tabSourceId)))
    .map((tab) => ({ tabSourceId: tab.tabSourceId, title: tab.title, url: tab.url }))

  const getTabRowEl = (tabSourceId: number) => (
    panelRef.current?.querySelector(`[data-row-id="${tabSourceId}"]`) as HTMLElement | null
  )
  const getWindowRowEl = (windowSourceId: number) => (
    panelRef.current?.querySelector(`[data-window-id="${windowSourceId}"]`) as HTMLElement | null
  )

  const openTabRowMenu = (tabSourceId: number, mouseEvent: MouseEvent) => {
    mouseEvent.preventDefault()
    const rowRect = getTabRowEl(tabSourceId)?.getBoundingClientRect()
    if (!rowRect) return
    // An already open menu is closed first and the new one appears on the next
    // frame, so right-clicking another row repositions the menu correctly.
    setTabRowMenu(null)
    requestAnimationFrame(() => {
      setTabRowMenu({
        tabSourceId,
        posOpen: { x: mouseEvent.clientX, y: mouseEvent.clientY },
        offsetX: mouseEvent.clientX - rowRect.left,
        offsetY: mouseEvent.clientY - rowRect.top
      })
    })
  }

  // Right-clicking a sidebar window selects it and opens the window menu.
  const openWindowRowMenu = (windowSourceId: number, mouseEvent: MouseEvent) => {
    mouseEvent.preventDefault()
    store.setWindowSourceIdSelected(snapshotId, windowSourceId)
    const rowRect = getWindowRowEl(windowSourceId)?.getBoundingClientRect()
    if (!rowRect) return
    setWindowRowMenu(null)
    requestAnimationFrame(() => {
      setWindowRowMenu({
        windowSourceId,
        posOpen: { x: mouseEvent.clientX, y: mouseEvent.clientY },
        offsetX: mouseEvent.clientX - rowRect.left,
        offsetY: mouseEvent.clientY - rowRect.top
      })
    })
  }

  const isContextShown = search?.context !== null && search?.context !== undefined
  const tabRowMenuItems = [
    {
      id: 'context',
      label: isContextShown ? 'Exit context' : 'Show context',
      // the context view belongs to a search: it shows the matched tab among
      // the tabs around it in its window
      isDisabled: !isContextShown && !(search?.isContextEnterEnabled === true)
    },
    {
      id: 'open-selected-tabs',
      label: `Open selected tab(s) in browser (${tabsSelected.length})`,
      isDisabled: tabsSelected.length === 0
    },
    {
      id: 'copy-selected-tabs',
      label: `Copy selected tab(s) as "url | title" lines (${tabsSelected.length})`,
      isDisabled: tabsSelected.length === 0
    }
  ]

  return (
    <div className="snapshot-detail-panel" ref={panelRef}>
      <SnapshotView
        data={{
          snapshot,
          windowSourceIdSelected,
          tabIdsSelected,
          buttonOffsetLeft: store.getButtonOffsetLeft(`snapshot-detail:${snapshotId}`),
          isBatchRestore: store.isBatchRestore,
          search
        }}
        config={{
          isBusy,
          bodyHeight: 220,
          colWidthById: store.getFolderColWidthById(`snapshot-detail:${snapshotId}`)
        }}
        onEvent={(eventType, eventData) => {
          if (eventType === 'windowSourceIdSelectedChange') {
            store.setWindowSourceIdSelected(snapshotId, Number(eventData.windowSourceId))
          }
          if (eventType === 'windowContextMenu') {
            openWindowRowMenu(Number(eventData.windowSourceId), eventData.event as MouseEvent)
          }
          if (eventType === 'tabIdsSelectedChange') {
            store.setTabIdsSelected(
              snapshotId,
              [...(eventData.tabIds as string[] ?? [])].map(String)
            )
          }
          if (eventType === 'tabRowContextMenu') {
            const mouseEvent = eventData.event as MouseEvent | undefined
            if (mouseEvent) openTabRowMenu(Number(eventData.tabSourceId), mouseEvent)
          }
          if (eventType === 'tabRowDoubleClick') {
            const tab = windowSelected?.tabs.find(
              (tabItem) => tabItem.tabSourceId === Number(eventData.tabSourceId)
            )
            if (tab) {
              void store.openSnapshotTabs([
                { tabSourceId: tab.tabSourceId, title: tab.title, url: tab.url }
              ])
            }
          }
          if (eventType === 'searchTextInputChange') {
            store.setSnapshotSearchTextInput(snapshotId, String(eventData.text ?? ''))
          }
          if (eventType === 'contextEnterAttempt') {
            void store.enterSnapshotContext(snapshotId)
          }
          if (eventType === 'contextExitAttempt') {
            store.exitSnapshotContext(snapshotId)
          }
          if (eventType === 'contextLoadMoreAttempt') {
            return store.loadMoreSnapshotContext(
              snapshotId,
              eventData.direction as 'before' | 'after'
            )
          }
          if (eventType === 'snapshotRestoreAttempt') {
            store.restoreSnapshot(snapshotId)
          }
          if (eventType === 'snapshotRestoreModeChange') {
            store.setBatchRestore(Boolean(eventData.isBatchRestore))
          }
          if (eventType === 'snapshotDeleteAttempt') {
            store.deleteSnapshots([snapshotId])
          }
          if (eventType === 'snapshotRefreshAttempt') {
            store.refreshSnapshotDetail(snapshotId)
          }
          if (eventType === 'buttonOffsetChange') {
            store.setButtonOffsetLeft(
              `snapshot-detail:${snapshotId}`,
              Number(eventData.offsetLeft)
            )
          }
          if (eventType === 'colWidthByIdChange') {
            store.setFolderColWidthById(
              `snapshot-detail:${snapshotId}`,
              eventData.colWidthById as Record<string, number>
            )
          }
          return undefined
        }}
      />

      {tabRowMenu ? (
        <MenuComp
          data={{ items: tabRowMenuItems }}
          config={{
            isOpen: true,
            posOpen: tabRowMenu.posOpen,
            isBackdropScrollPassThrough: true,
            anchor: {
              getRect: () => getTabRowEl(tabRowMenu.tabSourceId)?.getBoundingClientRect() ?? null,
              getTargetEl: () => getTabRowEl(tabRowMenu.tabSourceId),
              getVisibilityRoot: () => (
                panelRef.current?.querySelector('.folder-view-switcher-content') ?? null
              ),
              offsetX: tabRowMenu.offsetX,
              offsetY: tabRowMenu.offsetY
            }
          }}
          onEvent={(eventType: string, eventData: Record<string, unknown>) => {
            if (eventType === 'closeRequest') {
              setTabRowMenu(null)
            }
            if (eventType === 'itemClick') {
              const item = eventData.item as { id?: string } | undefined
              if (item?.id === 'context') {
                if (isContextShown) store.exitSnapshotContext(snapshotId)
                else void store.enterSnapshotContext(snapshotId)
              }
              if (item?.id === 'open-selected-tabs') {
                void store.openSnapshotTabs(tabsSelected)
              }
              if (item?.id === 'copy-selected-tabs') {
                void store.copySnapshotTabsText(tabsSelected)
              }
              setTabRowMenu(null)
            }
          }}
        />
      ) : null}

      {windowRowMenu ? (
        <MenuComp
          data={{
            items: [
              { id: 'open-window-tabs', label: 'Open all tabs of this window in browser' },
              { id: 'copy-window-tabs', label: 'Copy tabs as "url | title" lines' }
            ]
          }}
          config={{
            isOpen: true,
            posOpen: windowRowMenu.posOpen,
            isBackdropScrollPassThrough: true,
            anchor: {
              getRect: () => (
                getWindowRowEl(windowRowMenu.windowSourceId)?.getBoundingClientRect() ?? null
              ),
              getTargetEl: () => getWindowRowEl(windowRowMenu.windowSourceId),
              getVisibilityRoot: () => (
                panelRef.current?.querySelector('.window-sidebar') ?? null
              ),
              offsetX: windowRowMenu.offsetX,
              offsetY: windowRowMenu.offsetY
            }
          }}
          onEvent={(eventType: string, eventData: Record<string, unknown>) => {
            if (eventType === 'closeRequest') {
              setWindowRowMenu(null)
            }
            if (eventType === 'itemClick') {
              const item = eventData.item as { id?: string } | undefined
              const windowItem = snapshot.windows.find(
                (windowCurrent) => windowCurrent.windowSourceId === windowRowMenu.windowSourceId
              )
              const tabsWindow: TabCopyItem[] = (windowItem?.tabs ?? []).map((tab) => ({
                tabSourceId: tab.tabSourceId,
                title: tab.title,
                url: tab.url
              }))
              if (item?.id === 'open-window-tabs') {
                void store.openSnapshotTabs(tabsWindow)
              }
              if (item?.id === 'copy-window-tabs' && windowItem) {
                void store.copySnapshotTabsText(tabsWindow, `Window ${windowItem.windowIndex + 1}`)
              }
              setWindowRowMenu(null)
            }
          }}
        />
      ) : null}
    </div>
  )
})
