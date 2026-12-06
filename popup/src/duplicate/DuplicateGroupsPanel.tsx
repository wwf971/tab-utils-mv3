import { useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { MenuComp, SegmentedControl, SpinningCircle } from '@wwf971/react-comp-misc'
import {
  ControlBar,
  TabGroupView,
  type TabGroupViewGroup,
  type TabItemBadge
} from '@wwf971/tab-manage-frontend-common'
import { useResultsHeightFit } from '../popupHeightFit'
import {
  countText,
  duplicateKeepPolicyText,
  getTimeTextWithZone,
  type DuplicateCheck,
  type DuplicateGroup,
  type DuplicateMatchMode,
  type DuplicateStore
} from './DuplicateStore'
import { DuplicateConfirmPanel } from './DuplicateConfirmPanel'
import './DuplicatePanel.css'

// Right-click menu on one tab row. The click offset inside the row is kept so
// the menu stays with its row while the list scrolls.
interface TabRowMenuState {
  tabSourceId: number
  groupKey: string
  posOpen: { x: number, y: number }
  offsetX: number
  offsetY: number
}

// The duplicate groups of the open tabs: every group is a header row (its
// key, the rule that gave it, and Close Others) followed by its tabs, one
// marked Keep. The control bar acts on all groups or on the selected tabs.
export const DuplicateGroupsPanel = observer(function DuplicateGroupsPanel({
  store
}: {
  store: DuplicateStore
}) {
  const resultsRef = useRef<HTMLDivElement>(null)
  const [tabRowMenu, setTabRowMenu] = useState<TabRowMenuState | null>(null)
  const resultsHeightPx = useResultsHeightFit(resultsRef, true)
  const check = store.check
  const isBusy = store.isBusy
  const tabCountExtra = check?.tabCountExtra ?? 0
  const tabCountSelected = store.tabIdsSelected.length
  const isWindowShown = check !== null && check.windowSourceId === null &&
    new Set(check.groups.flatMap((group) => group.tabs.map((tab) => tab.windowSourceId))).size > 1
  const groupsView = (check?.groups ?? []).map((group) => (
    getGroupView(group, check?.matchMode ?? store.matchMode, isWindowShown, store.isPinnedProtected)
  ))
  const listHeightPx = resultsHeightPx ?? 260

  const getTabRowEl = (tabSourceId: number) => (
    resultsRef.current?.querySelector(`[data-row-id="${tabSourceId}"]`) as HTMLElement | null
  )

  const openTabRowMenu = (tabSourceId: number, groupKey: string, mouseEvent: MouseEvent) => {
    const rowRect = getTabRowEl(tabSourceId)?.getBoundingClientRect()
    if (!rowRect) return
    // close an open menu first, so a right click on another row moves it
    setTabRowMenu(null)
    requestAnimationFrame(() => {
      setTabRowMenu({
        tabSourceId,
        groupKey,
        posOpen: { x: mouseEvent.clientX, y: mouseEvent.clientY },
        offsetX: mouseEvent.clientX - rowRect.left,
        offsetY: mouseEvent.clientY - rowRect.top
      })
    })
  }

  const groupOfMenu = tabRowMenu ? store.groupByKey.get(tabRowMenu.groupKey) ?? null : null

  return (
    <div className="tab-search-panel duplicate-panel">
      <ControlBar
        data={{
          buttons: [
            {
              id: 'close-extras',
              labelText: `Close Extras (${tabCountExtra})`,
              className: 'control-bar-button-danger',
              isDisabled: isBusy || tabCountExtra === 0,
              titleText: tabCountExtra === 0
                ? 'Nothing to close: no group has a tab besides its kept tab'
                  + (store.isPinnedProtected ? ' and its pinned tabs' : '')
                : 'Close every tab not marked Keep, in every group (asks first)',
              onClick: () => store.openConfirmCloseAll()
            },
            {
              id: 'close-selected',
              labelText: `Close Selected (${tabCountSelected})`,
              isDisabled: isBusy || tabCountSelected === 0,
              titleText: tabCountSelected === 0
                ? 'Select tabs in the list first: click, Shift+click or Ctrl+click'
                : 'Close exactly the selected tabs, even every tab of a group',
              onClick: () => { void store.closeTabs(store.tabSourceIdsSelected) }
            },
            {
              id: 'check-again',
              labelText: 'Check Again',
              isDisabled: isBusy || store.isChecking,
              titleText: store.isChecking
                ? 'Checking...'
                : 'Check the open tabs again (the list also follows tab changes by itself)',
              onClick: () => { void store.runCheck() }
            }
          ]
        }}
        compLead={(
          <SegmentedControl
            data={{
              valueSelected: store.scope,
              segList: [
                { value: 'all', labelText: 'All Windows' },
                { value: 'window', labelText: 'This Window' }
              ]
            }}
            config={{ isDisabled: isBusy, classNameTrack: 'tab-search-view-switch' }}
            onEvent={(eventType: string, eventData: Record<string, unknown>) => {
              if (eventType === 'valueSelectedChange') store.setScope(eventData.valueSelected)
            }}
          />
        )}
      />

      <div
        className={`tab-search-message tab-search-message-${store.messageStatus}`}
        title={check ? `Each group keeps the current, a pinned or an active tab, else ${duplicateKeepPolicyText[store.keepPolicy]} (Options); right-click a tab to keep it instead` : undefined}
      >
        {store.messageText || getSummaryText(check)}
      </div>

      <div className="tab-search-results" ref={resultsRef}>
        {check === null ? (
          <div className="tab-search-results-loading" style={{ height: listHeightPx }}>
            <SpinningCircle width={20} height={20} />
          </div>
        ) : groupsView.length === 0 ? (
          <div className="duplicate-empty" style={{ height: listHeightPx }}>
            <div className="duplicate-empty-title">No duplicate tabs</div>
            <div>
              No two {store.scope === 'window' ? 'tabs of this window' : 'open tabs'} have
              {' '}{getEmptySameText(check.matchMode)}.
            </div>
          </div>
        ) : (
          <TabGroupView
            data={{
              groups: groupsView,
              tabIdsSelected: store.tabIdsSelected,
              contentOffsetLeftById: Object.fromEntries(
                [...store.contentOffsetLeftById].map(([tabSourceId, offset]) => [String(tabSourceId), offset])
              )
            }}
            config={{
              isBusy,
              bodyHeight: listHeightPx,
              isTabCloseVisible: true
            }}
            onEvent={(eventType, eventData) => {
              if (eventType === 'tabIdsSelectedChange') {
                store.setTabIdsSelected((eventData.tabIds as string[]) ?? [])
              }
              if (eventType === 'groupActionAttempt') {
                void store.closeExtras([String(eventData.groupId)])
              }
              if (eventType === 'tabCloseAttempt') {
                void store.closeTabs([Number(eventData.tabSourceId)])
              }
              if (eventType === 'tabRowDoubleClick') {
                void store.activateTab(Number(eventData.tabSourceId))
              }
              if (eventType === 'tabContentOffsetChange') {
                store.setContentOffsetLeft(Number(eventData.tabSourceId), Number(eventData.offsetLeft))
              }
              if (eventType === 'tabRowContextMenu') {
                const mouseEvent = eventData.event as MouseEvent | undefined
                mouseEvent?.preventDefault()
                if (mouseEvent && eventData.groupId !== null) {
                  openTabRowMenu(Number(eventData.tabSourceId), String(eventData.groupId), mouseEvent)
                }
              }
              return undefined
            }}
          />
        )}
      </div>

      {tabRowMenu && groupOfMenu ? (
        <MenuComp
          data={{
            items: getTabRowMenuItems(tabRowMenu, groupOfMenu, tabCountSelected, store.isPinnedProtected)
          }}
          config={{
            isOpen: true,
            posOpen: tabRowMenu.posOpen,
            isBackdropScrollPassThrough: true,
            anchor: {
              getRect: () => getTabRowEl(tabRowMenu.tabSourceId)?.getBoundingClientRect() ?? null,
              getTargetEl: () => getTabRowEl(tabRowMenu.tabSourceId),
              getVisibilityRoot: () => (
                resultsRef.current?.querySelector('.folder-view-switcher-content') ?? null
              ),
              offsetX: tabRowMenu.offsetX,
              offsetY: tabRowMenu.offsetY
            }
          }}
          onEvent={(eventType: string, eventData: Record<string, unknown>) => {
            if (eventType === 'closeRequest') setTabRowMenu(null)
            if (eventType !== 'itemClick') return
            const itemId = (eventData.item as { id?: string } | undefined)?.id
            if (itemId === 'keep-this') store.setTabKept(tabRowMenu.groupKey, tabRowMenu.tabSourceId)
            if (itemId === 'keep-only-this') {
              void store.keepOnlyTab(tabRowMenu.groupKey, tabRowMenu.tabSourceId)
            }
            if (itemId === 'close-selected') void store.closeTabs(store.tabSourceIdsSelected)
            if (itemId === 'activate') void store.activateTab(tabRowMenu.tabSourceId)
            setTabRowMenu(null)
          }}
        />
      ) : null}

      <DuplicateConfirmPanel store={store} />
    </div>
  )
})

// What tabs of one group share, for the empty list
function getEmptySameText(matchMode: DuplicateMatchMode) {
  if (matchMode === 'url') return 'the same address'
  if (matchMode === 'title') return 'the same title'
  if (matchMode === 'rules') return 'the same key (Key Rules decide which addresses count as the same)'
  return 'the same address and title'
}

// The header words of a group: the shared address and title in the simple
// match modes, else the key and the rules that gave it.
function getGroupHeaderText(group: DuplicateGroup, matchMode: DuplicateMatchMode) {
  const tabFirst = group.tabs[0]
  if (matchMode === 'url') return { labelText: tabFirst?.url ?? '', detailText: '' }
  if (matchMode === 'title') return { labelText: tabFirst?.title ?? '', detailText: '' }
  if (matchMode === 'url-title') {
    return {
      labelText: tabFirst?.title || tabFirst?.url || '',
      detailText: tabFirst?.title ? tabFirst.url : ''
    }
  }
  return { labelText: group.key, detailText: group.ruleNames.filter(Boolean).join(', ') }
}

function getGroupView(
  group: DuplicateGroup,
  matchMode: DuplicateMatchMode,
  isWindowShown: boolean,
  isPinnedProtected: boolean
): TabGroupViewGroup {
  const countExtra = group.tabSourceIdsExtra.length
  const countPinnedKept = group.tabs.length - 1 - countExtra
  return {
    groupId: group.key,
    countText: countText(group.tabs.length, 'tab'),
    ...getGroupHeaderText(group, matchMode),
    actionText: countExtra === 0 ? 'Close Others' : `Close ${countExtra} Other${countExtra === 1 ? '' : 's'}`,
    isActionDisabled: countExtra === 0,
    actionTitleText: countExtra === 0
      ? 'Nothing to close: the other tabs are pinned, and pinned tabs stay open (Options)'
      : 'Close every tab of this group except the one marked Keep'
        + (countPinnedKept > 0 ? '; pinned tabs stay open' : ''),
    tabs: group.tabs.map((tab) => {
      const isKept = tab.tabSourceId === group.tabSourceIdKeep
      const badges: TabItemBadge[] = []
      if (isKept) {
        badges.push({
          id: 'keep',
          labelText: 'Keep',
          tone: 'success',
          titleText: 'Stays open when the other tabs of its group are closed. Right-click another tab to keep that one'
        })
      } else if (isPinnedProtected && tab.isPinned) {
        badges.push({
          id: 'pinned',
          labelText: 'Pinned, stays',
          tone: 'warning',
          titleText: 'Pinned tabs stay open (Options)'
        })
      }
      if (isWindowShown) {
        badges.push({ id: 'window', labelText: `Window ${tab.windowIndex + 1}` })
      }
      // browser selection says nothing here; the list has its own selection
      return { ...tab, isSelected: false, badges }
    })
  }
}

function getSummaryText(check: DuplicateCheck | null) {
  if (check === null) return 'Checking open tabs...'
  const timeText = `checked ${getTimeTextWithZone(check.checkedAtMs)}`
  const scopeText = check.windowSourceId === null ? 'open tabs' : 'tabs of this window'
  const skippedText = check.tabCountSkipped > 0 ? ` (${check.tabCountSkipped} skipped)` : ''
  if (check.groups.length === 0) {
    return `No duplicates among ${check.tabCountChecked} ${scopeText}${skippedText} · ${timeText}`
  }
  return `${countText(check.groups.length, 'group')}, ${countText(check.tabCountExtra, 'extra tab')} ` +
    `among ${check.tabCountChecked} ${scopeText}${skippedText} · ${timeText}`
}

function getTabRowMenuItems(
  menu: TabRowMenuState,
  group: DuplicateGroup,
  tabCountSelected: number,
  isPinnedProtected: boolean
) {
  const isKept = group.tabSourceIdKeep === menu.tabSourceId
  const countOthers = group.tabs.filter((tab) => (
    tab.tabSourceId !== menu.tabSourceId && !(isPinnedProtected && tab.isPinned)
  )).length
  return [
    {
      id: 'keep-this',
      label: isKept ? 'This tab is the kept tab of its group' : 'Keep this tab in its group',
      isDisabled: isKept
    },
    {
      id: 'keep-only-this',
      label: countOthers === 0
        ? 'Keep only this tab (the other tabs of its group are pinned)'
        : `Keep only this tab: close ${countOthers} other${countOthers === 1 ? '' : 's'} of its group`,
      isDisabled: countOthers === 0
    },
    {
      id: 'close-selected',
      label: `Close selected tab(s) (${tabCountSelected})`,
      isDisabled: tabCountSelected === 0
    },
    { id: 'activate', label: 'Go to this tab' }
  ]
}
