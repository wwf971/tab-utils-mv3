import { observer } from 'mobx-react-lite'
import { FileIcon, FolderView } from '@wwf971/react-comp-misc'
import { TabItem } from '@wwf971/tab-manage-frontend-common'
import type { CaptureStore, PickTab } from './CaptureStore'

// The dialog a tab of the cloud is chosen in: for the captures selected (they become captures of
// it), or for the capture about to be made. Pressing a row chooses; the button of the dialog does
// it and names the tab.

function PickCell({ data }: { data?: PickTab }) {
  if (!data) return null
  return (
    <TabItem
      data={{
        id: data.tabId, icon: <FileIcon />, title: data.title || 'Untitled tab', url: data.url, matchTexts: [], statuses: [],
        badges: data.windowTitle ? [{ id: 'window', labelText: data.windowTitle, tone: 'neutral', titleText: `In the window "${data.windowTitle}" of the cloud` }] : []
      }}
      config={{ layoutMode: 'list', sizeMode: 'compact', responsiveMode: 'container', isIconVisible: true, isCloseVisible: false, isCloseEnabled: false }}
    />
  )
}

export const CaptureTabPickDialog = observer(function CaptureTabPickDialog({ store }: { store: CaptureStore }) {
  const pick = store.tabPick
  if (!pick) return null
  const chosen = store.tabPickChosen
  const count = store.captureIdsSelected.length
  const isAttach = pick.purpose === 'attach'
  const chosenTitle = chosen ? (chosen.title || chosen.url) : ''
  return (
    <div className="popup-dialog-backdrop" onClick={() => store.tabPickClose()}>
      <div className="popup-dialog" onClick={(event) => event.stopPropagation()}>
        <div className="popup-dialog-title">
          {isAttach ? `Give ${count === 1 ? 'the file' : `${count} files`} to a tab of the cloud` : 'Keep the file with which tab of the cloud?'}
        </div>
        <div className="popup-dialog-text">
          {isAttach
            ? 'The files are kept with the tab you choose. A tab has any number of them.'
            : 'The page extracted now is kept with the tab you choose.'}
        </div>
        <input
          className="popup-dialog-input"
          type="text"
          spellCheck={false}
          autoFocus
          placeholder="Show the tabs whose title or address holds..."
          value={pick.filterText}
          disabled={pick.isApplying}
          onChange={(event) => store.setTabPickFilterText(event.target.value)}
        />
        <div className="tab-search-results capture-pick-results">
          <FolderView
            data={{
              columns: { tab: { data: 'Tabs of the cloud', align: 'left' } },
              colsOrder: ['tab'],
              rows: store.tabPickListVisible.map((tab) => ({ id: tab.tabId, data: { tab } })),
              rowIdsSelected: pick.tabIdChosen ? [pick.tabIdChosen] : [],
              viewCurrent: 'list',
              statusBar: { itemCount: store.tabPickListVisible.length, messageState: null }
            }}
            config={{
              bodyHeight: 220,
              colSizeById: { tab: { width: 520, minWidth: 140, resizable: false } },
              isLastColFilled: true,
              isListOnly: true,
              isStatusBarVisible: false,
              isLocked: pick.isApplying,
              isRowReorderAllowed: false,
              selectionMode: 'single',
              compBodyByColId: (colId: string) => (colId === 'tab' ? PickCell : undefined)
            }}
            onEvent={async (eventType, eventData) => {
              if (eventType === 'rowIdsSelectedChange') {
                const rowIds = (eventData.rowIdsSelected as string[] | undefined) ?? []
                if (rowIds.length > 0) store.tabPickChoose(String(rowIds[rowIds.length - 1]))
              }
              if (eventType === 'rowClick' && eventData.rowId) store.tabPickChoose(String(eventData.rowId))
              return { code: 0 }
            }}
          />
        </div>
        <div className={`popup-dialog-text ${pick.errorText ? 'capture-error' : ''}`}>
          {pick.errorText || (pick.isLoading
            ? 'Reading the tabs of the cloud...'
            : pick.tabList.length === 0
              ? 'The cloud holds no tab yet: upload one from the Search tab'
              : chosen ? `Chosen: ${chosenTitle}` : 'Choose a tab')}
        </div>
        <div className="popup-dialog-actions">
          <span title={chosen ? '' : 'Choose a tab first'}>
            <button
              type="button"
              className="control-bar-button control-bar-button-primary"
              disabled={!chosen || pick.isApplying}
              onClick={() => void store.tabPickApply()}
            >
              {pick.isApplying ? 'Giving...' : chosen ? (isAttach ? `Give to "${chosenTitle.slice(0, 40)}"` : `Keep with "${chosenTitle.slice(0, 40)}"`) : (isAttach ? 'Give to the Tab' : 'Use the Tab')}
            </button>
          </span>
          <button type="button" className="control-bar-button" disabled={pick.isApplying} onClick={() => store.tabPickClose()}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
})
