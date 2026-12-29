import { useEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { FolderView, MenuComp } from '@wwf971/react-comp-misc'
import { ControlBar, type ControlBarButton } from '@wwf971/tab-manage-frontend-common'
import { SignInHint } from '../../../popup/src/remote/SignInHint'
import { sizeText, timeText } from '../shared/captureText'
import type { CaptureStore, CloudCapture } from './CaptureStore'
import { CaptureTabPickDialog } from './CaptureTabPickDialog'

// The In the Cloud mode: the captures the tab cloud keeps for the account signed in. A capture is
// a page as it was at one time; it stands on its own, and may be a capture of one tab of the cloud
// (a tab has any number of them). Here one is read, downloaded, given to a tab or to none, removed:
// by the buttons over the table, or by the menu of a row (right click). Both are one list of actions.

const colSizeById = {
  title: { width: 138, minWidth: 80, resizable: true },
  url: { width: 100, minWidth: 70, resizable: true },
  // the zone of the time, and the unit of the size, are never cut
  time: { width: 146, minWidth: 100, resizable: true },
  size: { width: 72, minWidth: 44, resizable: true },
  tab: { width: 110, minWidth: 60, resizable: true }
}

function TextCell({ data }: { data?: unknown }) {
  const text = `${data ?? ''}`
  return <span className="snapshot-cell-text" title={text}>{text}</span>
}

function tabTextOf(capture: CloudCapture) {
  if (!capture.tab) return 'no tab'
  return `${capture.tab.title || capture.tab.url}${capture.tab.isTrashed ? ' (in the trash)' : ''}`
}

export const CaptureCloudPanel = observer(function CaptureCloudPanel({ store }: { store: CaptureStore }) {
  const isLoggedIn = store.remote.isLoggedIn
  // the menu of the rows selected, where it was asked for
  const [menuPos, setMenuPos] = useState<{ x: number, y: number } | null>(null)
  // read once the sign-in is known (it is read from storage as the popup opens)
  useEffect(() => {
    if (isLoggedIn && !store.captureReadAt) void store.captureLoad()
  }, [store, isLoggedIn])
  const isBusy = store.cloudAction !== null || store.isCaptureLoading
  const selected = store.capturesSelected
  const count = selected.length
  const idList = selected.map((capture) => capture.captureId)
  const isAttachedSelected = selected.some((capture) => capture.tabId)
  const whySelect = (text: string) => (isBusy ? 'Wait until the running action is done' : count === 0 ? 'Select a file first' : text)

  const captureOne = count === 1 ? selected[0] : null
  const actionList: ControlBarButton[] = [
    {
      id: 'open', labelText: 'Read',
      titleText: count === 1 ? 'Read the page as it was extracted, in a tab of its own' : isBusy ? 'Wait until the running action is done' : 'Select one file',
      isDisabled: isBusy || count !== 1, onClick: () => void store.captureOpen(idList[0])
    },
    {
      id: 'download', labelText: 'Download', titleText: whySelect('Save the selected files on this machine'),
      isDisabled: isBusy || count === 0, onClick: () => void store.captureDownload(idList)
    },
    {
      id: 'attach', labelText: 'Give to a Tab...', titleText: whySelect('Keep the selected files with a tab of the cloud you choose'),
      isDisabled: isBusy || count === 0, onClick: () => store.tabPickOpen('attach')
    },
    {
      id: 'detach', labelText: 'Take from Its Tab',
      titleText: isBusy ? 'Wait until the running action is done' : isAttachedSelected ? 'The selected files stay, with no tab' : 'Select a file that is kept with a tab',
      isDisabled: isBusy || !isAttachedSelected, onClick: () => void store.captureAttach(idList, null)
    },
    {
      id: 'remove', labelText: 'Remove...', className: 'control-bar-button-danger', titleText: whySelect('Remove the selected files from the cloud'),
      isDisabled: isBusy || count === 0, onClick: () => store.setRemoveAsk(idList)
    }
  ]
  const buttons: ControlBarButton[] = [
    ...actionList,
    {
      id: 'read', labelText: 'Read Again', titleText: 'Read the files of the cloud again',
      isDisabled: isBusy, onClick: () => void store.captureLoad()
    }
  ]
  // the menu: the same actions, and what is done with the address the page had
  const menuActionList: ControlBarButton[] = [
    ...actionList.slice(0, 2),
    {
      id: 'original', labelText: 'Open the Original Page', isDisabled: !captureOne?.url,
      onClick: () => { if (captureOne) void chrome.tabs.create({ url: captureOne.url }) }
    },
    {
      id: 'address', labelText: count > 1 ? 'Copy Their Addresses' : 'Copy Its Address', isDisabled: count === 0,
      onClick: () => void store.captureAddressCopy(selected)
    },
    ...actionList.slice(2)
  ]

  if (!isLoggedIn) {
    return (
      <div className="capture-panel">
        <SignInHint store={store.remote} says="The single HTML files you keep in the cloud are listed here" />
      </div>
    )
  }

  return (
    <div className="capture-panel">
      <div className="capture-row">
        <input
          className="popup-dialog-input capture-filter"
          type="text"
          spellCheck={false}
          placeholder="Show the files whose title or address holds..."
          value={store.filterText}
          onChange={(event) => store.setFilterText(event.target.value)}
        />
        {store.filterTab ? (
          <button type="button" className="capture-chip" title="Show the files of every tab again" onClick={() => store.setFilterTab(null)}>
            of the tab: {store.filterTab.title} ✕
          </button>
        ) : null}
      </div>
      <ControlBar data={{ buttons }} />
      <div className={`tab-search-message tab-search-message-${store.cloudMessageStatus}`}>
        {store.cloudMessageText || 'The single HTML files kept in the tab cloud'}
      </div>
      <div className="snapshot-list capture-cloud-results">
        <FolderView
          data={{
            columns: {
              title: { data: 'Title', align: 'left' },
              url: { data: 'Address', align: 'left' },
              time: { data: 'Extracted', align: 'left' },
              size: { data: 'Size', align: 'right' },
              tab: { data: 'With the tab', align: 'left' }
            },
            colsOrder: ['title', 'url', 'time', 'size', 'tab'],
            rows: store.captureListVisible.map((capture) => ({
              id: capture.captureId,
              data: {
                title: capture.title || 'Untitled page',
                url: capture.url,
                time: timeText(capture.timeCaptureMs, capture.zoneMin),
                size: sizeText(capture.sizeByte || capture.sizeStoredByte),
                tab: tabTextOf(capture)
              }
            })),
            rowIdsSelected: store.captureIdsSelected,
            viewCurrent: 'list',
            statusBar: { itemCount: store.captureListVisible.length, messageState: null }
          }}
          config={{
            bodyHeight: 250,
            colSizeById,
            isLastColFilled: true,
            isListOnly: true,
            isStatusBarVisible: false,
            isLocked: false,
            isRowReorderAllowed: false,
            selectionMode: 'multiple',
            compBodyByColId: () => TextCell
          }}
          onEvent={async (eventType, eventData) => {
            if (eventType === 'rowIdsSelectedChange') store.setCaptureIdsSelected(((eventData.rowIdsSelected as string[] | undefined) ?? []).map(String))
            if (eventType === 'rowDoubleClick' && eventData.rowId) void store.captureOpen(String(eventData.rowId))
            if (eventType === 'rowContextMenu') {
              const event = eventData.event as MouseEvent | undefined
              event?.preventDefault()
              const rowId = String(eventData.rowId ?? '')
              if (!event || !rowId) return { code: 0 }
              // a row of those selected: the menu is of all of them; another row is selected alone
              if (!store.captureIdsSelected.includes(rowId)) store.setCaptureIdsSelected([rowId])
              setMenuPos({ x: event.clientX, y: event.clientY })
            }
            return { code: 0 }
          }}
        />
      </div>

      {menuPos ? (
        <MenuComp
          data={{
            items: menuActionList.map((action) => ({
              id: action.id,
              label: count > 1 && action.id === 'remove' ? `Remove ${count} Files...` : action.labelText,
              isDisabled: action.isDisabled
            }))
          }}
          config={{ isOpen: true, posOpen: menuPos, isBackdropScrollPassThrough: true }}
          onEvent={(eventType: string, eventData: Record<string, unknown>) => {
            if (eventType === 'closeRequest') setMenuPos(null)
            if (eventType === 'itemClick') {
              setMenuPos(null)
              menuActionList.find((action) => action.id === eventData.itemId)?.onClick?.()
            }
          }}
        />
      ) : null}

      {store.removeAskIdList ? (
        <div className="popup-dialog-backdrop" onClick={() => { if (!store.cloudAction) store.setRemoveAsk(null) }}>
          <div className="popup-dialog popup-dialog-narrow" onClick={(event) => event.stopPropagation()}>
            <div className="popup-dialog-title">
              Remove {store.removeAskIdList.length === 1 ? 'this single HTML file' : `${store.removeAskIdList.length} single HTML files`} from the cloud?
            </div>
            <div className="popup-dialog-text">
              {store.removeAskIdList.length === 1 ? 'The page kept there is' : 'The pages kept there are'} gone for good.
              {isAttachedSelected ? ' The tabs they are kept with stay as they are.' : ''}
            </div>
            {store.cloudMessageStatus === 'error' ? <div className="popup-dialog-text capture-error">{store.cloudMessageText}</div> : null}
            <div className="popup-dialog-actions">
              <button type="button" className="control-bar-button control-bar-button-danger" disabled={store.cloudAction !== null} onClick={() => void store.captureRemove()}>
                {store.cloudAction === 'remove' ? 'Removing...' : 'Remove'}
              </button>
              <button type="button" className="control-bar-button" disabled={store.cloudAction !== null} onClick={() => store.setRemoveAsk(null)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {store.tabPick ? <CaptureTabPickDialog store={store} /> : null}
    </div>
  )
})
