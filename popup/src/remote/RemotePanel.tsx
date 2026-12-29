import { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import {
  FileIcon,
  FolderView,
  MenuComp,
  SegmentedControl
} from '@wwf971/react-comp-misc'
import {
  ControlBar,
  TabContextEdge,
  TabItem,
  rowIdsSelectedAfterClick,
  type ControlBarButton,
  type TabItemBadge,
  type TabItemStatus
} from '@wwf971/tab-manage-frontend-common'
import { RemoteStore, type RemoteTabItem } from './RemoteStore'
import type { PluginStore } from '../plugin/PluginStore'
import { RemoteWindowSelect } from './RemoteWindowSelect'
import { RemoteTagSelect } from './RemoteTagSelect'
import { SignInHint } from './SignInHint'
import {
  getSearchFieldText,
  handleSearchFieldKeyDown,
  handleSearchFieldPaste,
  useSearchFieldText
} from '../searchFieldPlain'
import { useResultsHeightFit } from '../popupHeightFit'
import './RemotePanel.css'

const contextEdgeRowIdBefore = 'context-edge-before'
const contextEdgeRowIdAfter = 'context-edge-after'

interface RemoteRowMenuState {
  tabId: string
  posOpen: { x: number, y: number }
  offsetX: number
  offsetY: number
}

export const RemotePanel = observer(function RemotePanel({
  store,
  plugin
}: {
  store: RemoteStore
  // the plugins that are on add entries to the menu of a tab, and words on its row (doc/plugin.md)
  plugin?: PluginStore
}) {
  const resultsRef = useRef<HTMLDivElement>(null)
  const fieldRef = useRef<HTMLDivElement>(null)
  useSearchFieldText(fieldRef, store.textInput)
  const [rowMenu, setRowMenu] = useState<RemoteRowMenuState | null>(null)
  const context = store.context
  const isContextMode = store.isContextMode
  // running searches (including a next-page load) do not lock the result table
  const isActionBusy = store.isBusy
    && store.searchAction !== 'search' && store.searchAction !== 'searchMore'
  const isLoadMoreShown = store.isSearchMore && !isContextMode
  // the list goes down to the bottom of the popup, over what stands under it
  const resultsHeightPx = useResultsHeightFit(resultsRef, true, `${store.restorePick.isOpen} ${isLoadMoreShown}`)
  const selectedCount = store.visibleSelectedIds.length
  const isSelected = selectedCount > 0

  // what the cloud holds is listed when the tab is shown (once signed in)
  const isLoggedIn = store.isLoggedIn
  useEffect(() => {
    if (isLoggedIn) store.show()
  }, [store, isLoggedIn])

  const scrollRequestCount = context?.scrollRequestCount ?? 0
  const tabCenterId = context?.tabCenterId ?? null
  useEffect(() => {
    if (scrollRequestCount === 0 || tabCenterId === null) return
    requestAnimationFrame(() => {
      const rowEl = resultsRef.current?.querySelector(`[data-row-id="${tabCenterId}"]`)
      rowEl?.scrollIntoView({ block: 'center' })
    })
  }, [scrollRequestCount, tabCenterId])

  const getRowEl = (tabId: string) => (
    resultsRef.current?.querySelector(`[data-row-id="${tabId}"]`) as HTMLElement | null
  )

  const openRowMenu = (tabId: string, mouseEvent: MouseEvent) => {
    const rowRect = getRowEl(tabId)?.getBoundingClientRect()
    if (!rowRect) return
    setRowMenu(null)
    requestAnimationFrame(() => {
      setRowMenu({
        tabId,
        posOpen: { x: mouseEvent.clientX, y: mouseEvent.clientY },
        offsetX: mouseEvent.clientX - rowRect.left,
        offsetY: mouseEvent.clientY - rowRect.top
      })
    })
  }

  const loadMoreContext = async (direction: 'before' | 'after') => {
    const scrollEl = resultsRef.current?.querySelector('.folder-view-switcher-content')
    const scrollHeightBefore = scrollEl?.scrollHeight ?? 0
    const scrollTopBefore = scrollEl?.scrollTop ?? 0
    const isLoaded = await store.loadMoreContext(direction)
    if (isLoaded && direction === 'before' && scrollEl) {
      requestAnimationFrame(() => {
        scrollEl.scrollTop = scrollTopBefore + (scrollEl.scrollHeight - scrollHeightBefore)
      })
    }
  }

  const rowIdsOrder = store.visibleItems.map((item) => item.id)

  // shared click rules (ctrl/shift/plain) of the table-like views; refer to
  // rowClickSelect.ts in frontend-common
  const applyRowClickSelect = (
    rowId: string,
    modifiers: { ctrl?: boolean, meta?: boolean, shift?: boolean }
  ) => {
    store.setSelectedIds(
      rowIdsSelectedAfterClick(rowId, modifiers, rowIdsOrder, store.visibleSelectedIds)
    )
  }

  const rows = isContextMode && context
    ? [
      {
        id: contextEdgeRowIdBefore,
        data: {
          tab: {
            direction: 'before',
            isMore: context.isMoreBefore,
            isLoading: context.action === 'loadBefore',
            countLoad: store.getContextCountSide()
          }
        }
      },
      ...context.items.map((item) => ({
        id: item.id,
        rowClassName: item.id === context.tabCenterId ? 'tab-context-center' : '',
        data: {
          tab: {
            ...item,
            matchText: store.textCommitted,
            contentOffsetLeft: store.contentOffsetLeftById.get(item.id) ?? 0
          }
        }
      })),
      {
        id: contextEdgeRowIdAfter,
        data: {
          tab: {
            direction: 'after',
            isMore: context.isMoreAfter,
            isLoading: context.action === 'loadAfter',
            countLoad: store.getContextCountSide()
          }
        }
      }
    ]
    : store.items.map((item) => ({
      id: item.id,
      data: {
        tab: {
          ...item,
          matchText: store.textCommitted,
          contentOffsetLeft: store.contentOffsetLeftById.get(item.id) ?? 0,
          badges: plugin?.remoteTabBadgeList(item.id) ?? []
        }
      }
    }))

  const buttons: ControlBarButton[] = store.isTrashScope
    ? [
      {
        id: 'open',
        labelText: 'Open',
        isDisabled: isActionBusy || !isSelected,
        onClick: () => void store.openTabs(store.visibleSelectedIds, false)
      },
      {
        id: 'restore',
        labelText: 'Restore',
        isDisabled: isActionBusy || !isSelected,
        onClick: () => void store.restoreTabs(store.visibleSelectedIds, null)
      },
      {
        id: 'restore-to',
        labelText: 'Restore To...',
        isDisabled: isActionBusy || !isSelected,
        onClick: () => store.setRestorePickOpen(!store.restorePick.isOpen)
      },
      {
        id: 'delete-permanent',
        labelText: 'Delete Forever',
        isDisabled: isActionBusy || !isSelected,
        onClick: () => void store.deleteTabsPermanent(store.visibleSelectedIds)
      },
      {
        id: 'refresh',
        labelText: 'Refresh',
        isDisabled: isActionBusy,
        onClick: () => void store.refreshVisible()
      }
    ]
    : [
      {
        id: 'open',
        labelText: 'Open',
        isDisabled: isActionBusy || !isSelected,
        onClick: () => void store.openTabs(store.visibleSelectedIds, false)
      },
      {
        id: 'open-trash',
        labelText: 'Open + Trash',
        isDisabled: isActionBusy || !isSelected,
        onClick: () => void store.openTabs(store.visibleSelectedIds, true)
      },
      {
        id: 'trash',
        labelText: 'Trash',
        isDisabled: isActionBusy || !isSelected,
        onClick: () => void store.trashTabs(store.visibleSelectedIds)
      },
      {
        id: 'context',
        labelText: isContextMode ? 'Exit Context' : 'Context',
        className: 'control-bar-button-context',
        isDisabled: isActionBusy || (!isContextMode && selectedCount !== 1),
        onClick: () => {
          if (isContextMode) store.exitContext()
          else void store.enterContext(store.selectedIds[0])
        }
      },
      {
        id: 'refresh',
        labelText: 'Refresh',
        isDisabled: isActionBusy,
        onClick: () => void store.refreshVisible()
      }
    ]

  if (!isLoggedIn) {
    return (
      <div className="remote-panel">
        <SignInHint store={store} says="The tabs you keep in the cloud are listed, searched and opened here" />
      </div>
    )
  }

  return (
    <div className="remote-panel">
      <div className="remote-panel-header">
        {/* which tabs of the cloud: one of two */}
        <SegmentedControl
          data={{
            valueSelected: store.isTrashScope ? 'trash' : 'live',
            segList: [
              { value: 'live', labelText: 'Live' },
              { value: 'trash', labelText: 'Trash' }
            ]
          }}
          onEvent={(eventType: string, eventData: Record<string, unknown>) => {
            if (eventType === 'valueSelectedChange') store.setTrashScope(eventData.valueSelected === 'trash')
          }}
        />
        {/* what a search looks in: either, or both */}
        <div className="popup-chip-row">
          <span className="remote-field-label">Search in</span>
          <button
            type="button"
            className={`popup-chip${store.isSearchTitle ? ' popup-chip-on' : ''}`}
            aria-pressed={store.isSearchTitle}
            onClick={() => store.setSearchField('title', !store.isSearchTitle)}
          >
            Title
          </button>
          <button
            type="button"
            className={`popup-chip${store.isSearchUrl ? ' popup-chip-on' : ''}`}
            aria-pressed={store.isSearchUrl}
            onClick={() => store.setSearchField('url', !store.isSearchUrl)}
          >
            URL
          </button>
        </div>
      </div>

      <div
        ref={fieldRef}
        className={`tab-search-field ${store.textInput ? '' : 'tab-search-field-empty'}`}
        contentEditable={!isActionBusy}
        suppressContentEditableWarning
        spellCheck={false}
        role="textbox"
        data-placeholder={store.isTrashScope ? 'Search trashed tabs' : 'Search remote tabs'}
        onPaste={(event) => {
          handleSearchFieldPaste(event)
          store.setTextInput(getSearchFieldText(event.currentTarget))
        }}
        onKeyDown={handleSearchFieldKeyDown}
        onInput={(event) => {
          store.setTextInput(getSearchFieldText(event.currentTarget))
        }}
      />

      {/* tag filter of the search: results must carry all picked tags. the
          selector is the one of the upload panel, with in-place tag creation
          disallowed (a filter only makes sense over existing tags). with at
          least one picked tag the search launches manually with the Search
          button; without tags it launches automatically while typing */}
      <div className="remote-search-tags">
        <span className="remote-search-tags-label">Tags</span>
        <RemoteTagSelect
          store={store}
          selectorId="search-tags"
          tagIdsSelected={store.searchTagIdsSelected}
          isCreateAllowed={false}
          isDisabled={isActionBusy}
          onEvent={(eventType, eventData) => {
            if (eventType === 'tagsChange') {
              store.setSearchTagIds((eventData.tagIds as string[]) ?? [])
            }
          }}
        />
        {store.searchTagIdsSelected.length > 0 ? (
          <button
            type="button"
            className="control-bar-button"
            disabled={store.isBusy}
            onClick={() => void store.search()}
          >
            {store.searchAction === 'search' ? 'Searching...' : 'Search'}
          </button>
        ) : null}
      </div>

      <ControlBar data={{ buttons }} />

      <div className={`tab-search-message tab-search-message-${store.messageStatus}`}>
        {store.messageText || 'Enter text or pick tags to search remote tabs'}
      </div>

      {store.restorePick.isOpen ? (
        <div className="remote-restore-pick">
          <span className="remote-restore-pick-label">Restore to</span>
          <RemoteWindowSelect
            store={store}
            selectorId="restore-pick"
            windowIdSelected={store.restorePick.windowIdSelected}
            emptyText="original window (restored if trashed)"
            isDisabled={isActionBusy}
            onEvent={(eventType, eventData) => {
              if (eventType === 'windowPick') {
                store.setRestorePickWindowId((eventData.windowId as string | null) ?? null)
              }
            }}
          />
          <button
            type="button"
            className="control-bar-button"
            disabled={isActionBusy || !isSelected}
            onClick={() => void store.applyRestorePick()}
          >
            Restore ({selectedCount})
          </button>
          <button
            type="button"
            className="control-bar-button"
            disabled={isActionBusy}
            onClick={() => store.setRestorePickOpen(false)}
          >
            Cancel
          </button>
        </div>
      ) : null}

      <div className="tab-search-results" ref={resultsRef}>
        <FolderView
          data={{
            columns: {
              tab: { data: 'Remote tabs', align: 'left' }
            },
            colsOrder: ['tab'],
            rows,
            rowIdsSelected: store.visibleSelectedIds,
            viewCurrent: 'list',
            statusBar: { itemCount: store.items.length, messageState: null }
          }}
          config={{
            bodyHeight: resultsHeightPx ?? 260,
            colSizeById: {
              tab: { width: 240, minWidth: 140, resizable: false }
            },
            isLastColFilled: true,
            isListOnly: true,
            isStatusBarVisible: false,
            isLocked: isActionBusy,
            isRowReorderAllowed: false,
            selectionMode: 'multiple',
            compBodyByColId: (colId: string, rowId: string) => {
              if (colId !== 'tab') return undefined
              if (rowId === contextEdgeRowIdBefore || rowId === contextEdgeRowIdAfter) {
                return TabContextEdge
              }
              return RemoteTabCell
            }
          }}
          onEvent={async (eventType, eventData) => {
            if (eventType === 'rowInteraction') {
              const rowId = String(eventData.rowId ?? '')
              if (rowId === contextEdgeRowIdBefore || rowId === contextEdgeRowIdAfter) {
                return { code: 0 }
              }
              if (eventData.type === 'click') {
                applyRowClickSelect(
                  rowId,
                  (eventData.modifiers as { ctrl?: boolean, meta?: boolean, shift?: boolean }) ?? {}
                )
              }
              if (eventData.type === 'context-menu') {
                if (!store.visibleSelectedIds.includes(rowId)) {
                  store.setSelectedIds([rowId])
                }
              }
            }
            if (eventType === 'rowIdsSelectedChange') {
              const rowIds = (eventData.rowIdsSelected as string[] | undefined) ?? []
              if (rowIds.length === 0) store.setSelectedIds([])
            }
            if (eventType === 'rowClick') {
              if (eventData.rowId === contextEdgeRowIdBefore) void loadMoreContext('before')
              if (eventData.rowId === contextEdgeRowIdAfter) void loadMoreContext('after')
            }
            if (eventType === 'rowDoubleClick') {
              const rowId = String(eventData.rowId ?? '')
              if (rowId && rowId !== contextEdgeRowIdBefore && rowId !== contextEdgeRowIdAfter) {
                void store.openTabs([rowId], false)
              }
            }
            if (eventType === 'rowContextMenu') {
              const mouseEvent = eventData.event as MouseEvent | undefined
              mouseEvent?.preventDefault()
              const rowId = String(eventData.rowId ?? '')
              if (mouseEvent && rowId && rowId !== contextEdgeRowIdBefore && rowId !== contextEdgeRowIdAfter) {
                openRowMenu(rowId, mouseEvent)
              } else {
                setRowMenu(null)
              }
            }
            if (eventType === 'tabContentOffsetChange') {
              store.setContentOffsetLeft(
                String(eventData.tabId ?? ''),
                Number(eventData.offsetLeft)
              )
            }
            return { code: 0 }
          }}
        />
      </div>

      {isLoadMoreShown ? (
        <div className="remote-search-more">
          <button
            type="button"
            className="control-bar-button"
            disabled={store.searchAction !== null}
            onClick={() => void store.searchLoadMore()}
          >
            {store.searchAction === 'searchMore'
              ? 'Loading...'
              : `Load More (${store.items.length} loaded)`}
          </button>
        </div>
      ) : null}

      {rowMenu ? (
        <MenuComp
          data={{
            items: [
              ...getRemoteRowMenuItems(store, rowMenu.tabId),
              ...(plugin?.remoteTabMenuList(rowMenu.tabId) ?? []).map((entry) => ({ id: entry.id, label: entry.label }))
            ]
          }}
          config={{
            isOpen: true,
            posOpen: rowMenu.posOpen,
            isBackdropScrollPassThrough: true,
            anchor: {
              getRect: () => getRowEl(rowMenu.tabId)?.getBoundingClientRect() ?? null,
              getTargetEl: () => getRowEl(rowMenu.tabId),
              getVisibilityRoot: () => (
                resultsRef.current?.querySelector('.folder-view-switcher-content') ?? null
              ),
              offsetX: rowMenu.offsetX,
              offsetY: rowMenu.offsetY
            }
          }}
          onEvent={(eventType: string, eventData: Record<string, unknown>) => {
            if (eventType === 'closeRequest') setRowMenu(null)
            if (eventType === 'itemClick') {
              const item = eventData.item as { id?: string } | undefined
              const selectedIds = store.visibleSelectedIds
              if (item?.id === 'open') void store.openTabs(selectedIds, false)
              if (item?.id === 'open-trash') void store.openTabs(selectedIds, true)
              if (item?.id === 'trash') void store.trashTabs(selectedIds)
              if (item?.id === 'move-before') {
                void store.moveTabs(
                  selectedIds.filter((id) => id !== rowMenu.tabId), rowMenu.tabId, 'before')
              }
              if (item?.id === 'move-after') {
                void store.moveTabs(
                  selectedIds.filter((id) => id !== rowMenu.tabId), rowMenu.tabId, 'after')
              }
              if (item?.id === 'restore') void store.restoreTabs(selectedIds, null)
              if (item?.id === 'restore-to') store.setRestorePickOpen(true)
              if (item?.id === 'delete-permanent') void store.deleteTabsPermanent(selectedIds)
              plugin?.remoteTabMenuList(rowMenu.tabId).find((entry) => entry.id === item?.id)?.onClick()
              setRowMenu(null)
            }
          }}
        />
      ) : null}
    </div>
  )
})

function getRemoteRowMenuItems(store: RemoteStore, tabIdClicked: string) {
  const selectedIds = store.visibleSelectedIds
  if (store.isTrashScope) {
    return [
      { id: 'open', label: 'Open in browser' },
      { id: 'restore', label: 'Restore' },
      { id: 'restore-to', label: 'Restore to a window...' },
      { id: 'delete-permanent', label: 'Delete permanently' }
    ]
  }
  const isMoveDisabled = (
    selectedIds.length === 0 ||
    (selectedIds.length === 1 && selectedIds[0] === tabIdClicked)
  )
  return [
    { id: 'open', label: 'Open in browser' },
    { id: 'open-trash', label: 'Open and trash on remote' },
    { id: 'move-before', label: 'Move selected before it', isDisabled: isMoveDisabled },
    { id: 'move-after', label: 'Move selected after it', isDisabled: isMoveDisabled },
    { id: 'trash', label: 'Trash' }
  ]
}

export function RemoteTabCell({
  data,
  onEvent
}: {
  data?: RemoteTabItem & { matchText?: string, contentOffsetLeft?: number, badges?: TabItemBadge[] }
  onEvent?: (eventType: string, eventData: Record<string, unknown>) => unknown
}) {
  if (!data) return null
  const statuses: TabItemStatus[] = [
    {
      id: 'trashed',
      labelText: 'Trashed',
      tone: 'warning',
      isVisible: data.trashAt != null
    },
    {
      id: 'grouped',
      labelText: 'Grouped',
      tone: 'neutral',
      isVisible: data.groupId != null
    }
  ]
  return (
    <TabItem
      data={{
        id: data.id,
        icon: <FileIcon />,
        title: data.title || 'Untitled tab',
        url: data.url,
        matchTexts: data.matchText ? [data.matchText] : [],
        statuses,
        badges: data.badges ?? []
      }}
      config={{
        layoutMode: 'list',
        sizeMode: 'compact',
        responsiveMode: 'container',
        isIconVisible: true,
        isCloseVisible: false,
        isCloseEnabled: false,
        contentOffsetLeft: data.contentOffsetLeft
      }}
      onEvent={(eventType, eventData) => {
        if (eventType === 'contentOffsetChange') {
          onEvent?.('tabContentOffsetChange', {
            tabId: data.id,
            offsetLeft: eventData.offsetLeft
          })
        }
      }}
    />
  )
}
