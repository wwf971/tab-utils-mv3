import { useEffect, useRef, type ReactNode } from 'react'
import { observer } from 'mobx-react-lite'
import { CrossIcon, FileIcon, FolderIcon, SegmentedControl, TreeView } from '@wwf971/react-comp-misc'
import { ControlBar, type ControlBarButton } from '@wwf971/tab-manage-frontend-common'
import { BOOKMARK_SEARCH_SCOPE_LIST, BROWSER_ROOT_ID, searchTextOf, type BookmarkItem, type BookmarkSearchScope, type BookmarkSide, type BookmarkStore } from './BookmarkStore'
import { getSearchFieldText, handleSearchFieldKeyDown, handleSearchFieldPaste, useSearchFieldText } from '../searchFieldPlain'
import { SignInHint } from '../remote/SignInHint'
import { useResultsHeightFit } from '../popupHeightFit'
import './BookmarkPanel.css'

// The Bookmarks tab: this browser's bookmarks beside the bookmark trees of the cloud, and what goes
// from one to the other (BookmarkStore). Select a bookmark or a folder on one side, a folder on the
// other, then copy or move: the whole of this browser's bookmarks is its top line. Inside the cloud
// tree things are dragged into another place. A double click opens a bookmark.
export const BookmarkPanel = observer(function BookmarkPanel({ store }: { store: BookmarkStore }) {
  const panelRef = useRef<HTMLDivElement>(null)
  // the panel fills the height the popup (or the window) leaves it; its trees scroll inside
  const heightPx = useResultsHeightFit(panelRef, true)
  const isLoggedIn = store.remote.isLoggedIn
  useEffect(() => {
    void store.show()
  }, [store, isLoggedIn])

  const whyToCloud = store.transferWhyNot('browser')
  const whyToBrowser = store.transferWhyNot('cloud')
  const buttons: ControlBarButton[] = [
    { id: 'copy-to-cloud', labelText: 'Copy to Cloud →', isDisabled: store.isBusy || Boolean(whyToCloud), titleText: whyToCloud || 'Copy what is selected in this browser into the folder selected in the cloud', onClick: () => store.dialogOpen({ kind: 'transfer', from: 'browser', isMove: false }) },
    { id: 'move-to-cloud', labelText: 'Move to Cloud →', isDisabled: store.isBusy || Boolean(whyToCloud), titleText: whyToCloud || 'Copy it into the cloud, then remove it from this browser', onClick: () => store.dialogOpen({ kind: 'transfer', from: 'browser', isMove: true }) },
    { id: 'copy-to-browser', labelText: '← Copy to Browser', isDisabled: store.isBusy || Boolean(whyToBrowser), titleText: whyToBrowser || 'Copy what is selected in the cloud into the folder selected in this browser', onClick: () => store.dialogOpen({ kind: 'transfer', from: 'cloud', isMove: false }) },
    { id: 'move-to-browser', labelText: '← Move to Browser', isDisabled: store.isBusy || Boolean(whyToBrowser), titleText: whyToBrowser || 'Copy it into this browser, then remove it from the cloud', onClick: () => store.dialogOpen({ kind: 'transfer', from: 'cloud', isMove: true }) }
  ]
  const messageText = store.messageText || 'Select a bookmark or a folder on one side and a folder on the other, then copy or move'
  return (
    <div className="bookmark-panel" ref={panelRef} style={heightPx ? { height: heightPx } : undefined}>
      <ControlBar data={{ buttons }} />
      <BookmarkSearchBar store={store} />
      <div className={`bookmark-message tab-search-message-${store.messageStatus}`}>
        {messageText}{store.progressText ? ` (${store.progressText})` : ''}
      </div>
      <div className="bookmark-sides">
        <BookmarkSidePane
          store={store}
          side="browser"
          head={<span className="bookmark-side-title">This browser</span>}
          isLoading={store.isBrowserLoading}
          empty="No bookmarks"
        />
        <BookmarkSidePane
          store={store}
          side="cloud"
          head={<CloudTreeHead store={store} />}
          isLoading={store.isCloudLoading}
          empty={!isLoggedIn ? <SignInHint store={store.remote} says="The bookmark trees you keep in the cloud are shown here" /> : store.treeList.length === 0 ? 'The cloud holds no bookmark tree yet: make one' : 'Reading...'}
        />
      </div>
      {store.dialog ? <BookmarkDialogView store={store} /> : null}
    </div>
  )
})

const CloudTreeHead = observer(function CloudTreeHead({ store }: { store: BookmarkStore }) {
  return (
    <>
      <span className="bookmark-side-title">Cloud</span>
      <select
        className="bookmark-tree-select"
        value={store.treeIdSelected}
        disabled={store.isBusy || store.treeList.length === 0}
        onChange={(event) => void store.treeSelect(event.currentTarget.value)}
        title="The bookmark tree of the cloud shown"
      >
        {store.treeList.length === 0 ? <option value="">no tree</option> : null}
        {store.treeList.map((one) => (
          <option key={one.treeId} value={one.treeId}>{one.name} ({one.nodeCount})</option>
        ))}
      </select>
      <button type="button" className="control-bar-button" disabled={store.isBusy || !store.remote.isLoggedIn} onClick={() => store.dialogOpen({ kind: 'treeCreate', name: '' })} title="Make another bookmark tree in the cloud (select its top line to rename or remove one)">New Tree</button>
    </>
  )
})

// the search of the tab: the words (an editable line, as the other search fields of the popup),
// and where they are looked for
const BookmarkSearchBar = observer(function BookmarkSearchBar({ store }: { store: BookmarkStore }) {
  const fieldRef = useRef<HTMLDivElement>(null)
  useSearchFieldText(fieldRef, store.searchInput)
  return (
    <div className="bookmark-search">
      <div className="bookmark-search-field-box">
        <div
          ref={fieldRef}
          className={`tab-search-field bookmark-search-field ${store.searchInput ? '' : 'tab-search-field-empty'}`}
          contentEditable
          suppressContentEditableWarning
          spellCheck={false}
          role="textbox"
          data-placeholder={store.searchScope === 'browser' ? "Search this browser's bookmarks" : store.searchScope === 'cloud' ? "Search the cloud's bookmarks" : 'Search bookmarks here and in the cloud'}
          onPaste={(event) => {
            handleSearchFieldPaste(event)
            store.setSearchInput(getSearchFieldText(event.currentTarget))
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && store.searchInput) {
              event.preventDefault()
              if (fieldRef.current) fieldRef.current.textContent = ''
              store.searchClear()
              return
            }
            handleSearchFieldKeyDown(event)
          }}
          onInput={(event) => store.setSearchInput(getSearchFieldText(event.currentTarget))}
        />
        {store.searchInput ? (
          <button
            type="button"
            className="bookmark-search-clear"
            title="Clear the search (Esc)"
            onClick={() => {
              if (fieldRef.current) fieldRef.current.textContent = ''
              store.searchClear()
            }}
          >
            <CrossIcon />
          </button>
        ) : null}
      </div>
      <SegmentedControl
        data={{ valueSelected: store.searchScope, segList: BOOKMARK_SEARCH_SCOPE_LIST }}
        onEvent={(eventType: string, eventData: Record<string, unknown>) => {
          if (eventType === 'valueSelectedChange') store.setSearchScope(eventData.valueSelected as BookmarkSearchScope)
        }}
      />
    </div>
  )
})

// a title with what the search found in it marked
function TitleMarked({ text, searchText }: { text: string, searchText: string }) {
  if (!searchText) return <>{text}</>
  const folded = searchTextOf(text)
  // marked only where folding kept the length (a full-width letter, a case): else the title as it is
  if (folded.length !== text.length) return <>{text}</>
  const partList: Array<{ text: string, isMark: boolean }> = []
  let start = 0
  for (;;) {
    const at = folded.indexOf(searchText, start)
    if (at < 0) break
    if (at > start) partList.push({ text: text.slice(start, at), isMark: false })
    partList.push({ text: text.slice(at, at + searchText.length), isMark: true })
    start = at + searchText.length
  }
  if (start < text.length) partList.push({ text: text.slice(start), isMark: false })
  return <>{partList.map((part, index) => part.isMark ? <mark key={index} className="bookmark-item-mark-found">{part.text}</mark> : <span key={index}>{part.text}</span>)}</>
}

function BookmarkItemLabel({ itemData }: { itemData: { item: BookmarkItem, count: number, searchText: string, isFound: boolean } }) {
  const item = itemData.item
  const title = item.isSeparator ? 'separator' : (item.title || (item.isFolder ? 'Untitled folder' : item.url))
  const isUrlFound = itemData.isFound && Boolean(item.url) && !searchTextOf(title).includes(itemData.searchText)
  return (
    <span className={`bookmark-item${item.isSeparator ? ' bookmark-item-separator' : ''}`} title={item.url || item.title}>
      <span className="bookmark-item-mark">{item.isSeparator ? null : item.isFolder ? <FolderIcon width={12} height={12} /> : <FileIcon width={12} height={12} />}</span>
      <span className="bookmark-item-title"><TitleMarked text={title} searchText={itemData.isFound ? itemData.searchText : ''} /></span>
      {isUrlFound ? <span className="bookmark-item-url"><TitleMarked text={item.url} searchText={itemData.searchText} /></span> : null}
      {item.isFolder ? <span className="bookmark-item-count">{itemData.count}</span> : null}
    </span>
  )
}

const BookmarkSidePane = observer(function BookmarkSidePane({
  store, side, head, isLoading, empty
}: {
  store: BookmarkStore
  side: BookmarkSide
  head: ReactNode
  isLoading: boolean
  empty: ReactNode
}) {
  const byId = store.itemsOf(side)
  const rootId = store.rootIdOf(side)
  const expandedIds = store.expandedIdsOf(side)
  const selectedId = store.selectedIdOf(side)
  const selected = byId.get(selectedId ?? '')
  const itemDataById: Record<string, { id: string, [key: string]: unknown }> = {}
  // searched: the things found and the folders above them alone, those folders open
  const isSearched = store.isSideSearched(side)
  const searchView = isSearched ? store.searchViewOf(side) : null
  for (const item of byId.values()) {
    if (searchView && !searchView.shownIds.has(item.id)) continue
    const childrenIds = searchView ? item.childrenIds.filter((id) => searchView.shownIds.has(id)) : item.childrenIds
    itemDataById[item.id] = {
      id: item.id,
      name: item.title,
      isLeaf: !item.isFolder,
      isExpanded: searchView ? childrenIds.length > 0 : expandedIds.includes(item.id),
      childrenIds,
      item,
      count: item.childrenIds.length,
      searchText: store.searchText,
      isFound: Boolean(searchView?.matchIds.has(item.id))
    }
  }
  let whereText = selected ? `Selected: ${store.pathText(side, selected.id)}` : 'Nothing selected'
  if (searchView) {
    const foundCount = searchView.matchIds.size
    whereText = `${foundCount === 0 ? 'Nothing found' : `${foundCount} found`}${side === 'cloud' && store.treeSelected ? ` in ${store.treeSelected.name}` : ''}${selected ? ` · selected: ${store.pathText(side, selected.id)}` : ''}`
  }
  const isRootSelected = selectedId === rootId
  const tree = store.treeSelected
  // the top line of a cloud tree is the tree itself (renamed, removed as a tree); a browser keeps its
  // top folders (the bookmarks bar, other bookmarks) and the line above them is none of its own
  const isCloudTree = side === 'cloud' && isRootSelected
  const isTopFixed = side === 'browser' && (isRootSelected || selected?.parentId === BROWSER_ROOT_ID)
  const target = store.folderTargetOf(side)
  return (
    <div className="bookmark-side">
      <div className="bookmark-side-head">{head}</div>
      <div className="bookmark-side-tools">
        <button type="button" className="control-bar-button" disabled={store.isBusy || !target || target.id === BROWSER_ROOT_ID} title={target && target.id !== BROWSER_ROOT_ID ? `A folder in ${store.pathText(side, target.id)}` : 'Select the folder it goes into'} onClick={() => store.dialogOpen({ kind: 'folderCreate', side, name: '' })}>New Folder</button>
        <button type="button" className="control-bar-button" disabled={store.isBusy || !selected || isTopFixed || selected.isSeparator} title={isCloudTree ? 'Rename the tree' : ''} onClick={() => {
          if (!selected) return
          if (isCloudTree && tree) store.dialogOpen({ kind: 'treeRename', treeId: tree.treeId, name: tree.name })
          else store.dialogOpen({ kind: 'rename', side, id: selected.id, name: selected.title, url: selected.url })
        }}>Rename</button>
        <button type="button" className="control-bar-button control-bar-button-danger" disabled={store.isBusy || !selected || isTopFixed} title={isCloudTree ? 'Remove the whole tree' : ''} onClick={() => {
          if (!selected) return
          if (isCloudTree && tree) store.dialogOpen({ kind: 'treeRemove', treeId: tree.treeId })
          else store.dialogOpen({ kind: 'remove', side, id: selected.id })
        }}>Remove</button>
        <button type="button" className="control-bar-button" disabled={store.isBusy} title="Read it again" onClick={() => void (side === 'browser' ? store.browserLoad() : store.cloudLoad())}>Refresh</button>
      </div>
      <div className="bookmark-side-where" title={whereText}>{whereText}</div>
      {side === 'cloud' && isSearched && (store.cloudTreeFoundList.length > 0 || store.cloudSearchNote) ? (
        <div className="bookmark-tree-found">
          {store.cloudTreeFoundList.length > 0 ? <span>Also found in</span> : null}
          {store.cloudTreeFoundList.map((one) => (
            <button key={one.treeId} type="button" className="control-bar-button bookmark-tree-found-button" disabled={store.isBusy} title={`Show the tree ${one.name}`} onClick={() => void store.cloudTreeShowFound(one.treeId)}>
              {one.name} · {one.count}
            </button>
          ))}
          {store.cloudSearchNote ? <span className="bookmark-tree-found-note" title={store.cloudSearchNote}>{store.cloudSearchNote}</span> : null}
        </div>
      ) : null}
      <div className="bookmark-tree">
        {rootId && byId.has(rootId) ? (
          <TreeView
            data={{ itemRootIds: [rootId], itemDataById, itemSelectedId: selectedId ?? undefined }}
            config={{
              className: 'bookmark-tree-view',
              indentPx: 12,
              isToggleExpandOnItemClick: false,
              isItemDragEnabled: side === 'cloud' && !store.isBusy,
              getIsItemDraggable: (itemData: { id: string }) => itemData.id !== rootId,
              getItemComp: () => BookmarkItemLabel
            }}
            onEvent={(eventType: string, eventData: Record<string, unknown>) => {
              const itemId = String(eventData.itemId ?? '')
              if (eventType === 'itemClick') store.select(side, itemId)
              else if (eventType === 'toggleExpand') store.toggleExpand(side, itemId)
              else if (eventType === 'itemDoubleClick') {
                const item = byId.get(itemId)
                if (item?.url) void chrome.tabs.create({ url: item.url })
              } else if (eventType === 'moveItem' && side === 'cloud') {
                void store.cloudDrop(itemId, eventData.drop as { itemParentId: string | null, itemBeforeId: string | null, itemAfterId: string | null })
              }
              return undefined
            }}
          />
        ) : (
          <div className="bookmark-empty">{isLoading ? 'Reading...' : empty}</div>
        )}
      </div>
    </div>
  )
})

const BookmarkDialogView = observer(function BookmarkDialogView({ store }: { store: BookmarkStore }) {
  const dialog = store.dialog
  if (!dialog) return null
  let title = ''
  let text = ''
  let action = 'OK'
  let isDanger = false
  let isNameAsked = false
  let isUrlAsked = false
  let namePlaceholder = ''
  if (dialog.kind === 'treeCreate') {
    title = 'A new bookmark tree in the cloud'
    action = 'Make'
    isNameAsked = true
    namePlaceholder = `Bookmarks ${store.treeList.length + 1}`
  } else if (dialog.kind === 'treeRename') {
    title = 'Rename the bookmark tree'
    action = 'Rename'
    isNameAsked = true
  } else if (dialog.kind === 'treeRemove') {
    const tree = store.treeList.find((one) => one.treeId === dialog.treeId)
    title = `Remove the tree "${tree?.name ?? ''}"?`
    text = `Its ${tree?.nodeCount ?? 0} folders and bookmarks are removed from the cloud for good. This browser's bookmarks stay as they are.`
    action = 'Remove'
    isDanger = true
  } else if (dialog.kind === 'folderCreate') {
    const target = store.folderTargetOf(dialog.side)
    title = `A new folder in ${target ? store.pathText(dialog.side, target.id) : ''}`
    action = 'Make'
    isNameAsked = true
    namePlaceholder = 'New folder'
  } else if (dialog.kind === 'rename') {
    const item = store.itemsOf(dialog.side).get(dialog.id)
    title = item?.isFolder ? 'Rename the folder' : 'Change the bookmark'
    action = 'Save'
    isNameAsked = true
    isUrlAsked = !item?.isFolder
  } else if (dialog.kind === 'remove') {
    const item = store.itemsOf(dialog.side).get(dialog.id)
    const count = store.countOf(dialog.side, dialog.id)
    title = `Remove "${item?.title || item?.url || ''}"?`
    text = item?.isFolder
      ? `The folder and the ${count - 1} thing(s) in it are removed ${dialog.side === 'cloud' ? 'from the cloud' : 'from this browser'}.`
      : `The bookmark is removed ${dialog.side === 'cloud' ? 'from the cloud' : 'from this browser'}.`
    action = 'Remove'
    isDanger = true
  } else if (dialog.kind === 'transfer') {
    const to: BookmarkSide = dialog.from === 'browser' ? 'cloud' : 'browser'
    const sourceId = store.selectedIdOf(dialog.from) ?? ''
    const target = store.folderTargetOf(to)
    const count = store.countOf(dialog.from, sourceId)
    const isAll = sourceId === store.rootIdOf(dialog.from)
    const sourceText = isAll ? (dialog.from === 'browser' ? "all of this browser's bookmarks" : 'the whole cloud tree') : `"${store.pathText(dialog.from, sourceId)}"`
    title = `${dialog.isMove ? 'Move' : 'Copy'} ${sourceText}?`
    text = `${count} bookmark(s) and folder(s) go into ${target ? store.pathText(to, target.id) : ''}${to === 'cloud' ? ' (the cloud)' : ' (this browser)'}.`
      + (dialog.isMove ? ` Once all of it is there, it is removed from ${dialog.from === 'browser' ? 'this browser' : 'the cloud'}${isAll ? ' (the top folders stay, empty)' : ''}.` : '')
    action = dialog.isMove ? 'Move' : 'Copy'
    isDanger = dialog.isMove
  }
  const name = 'name' in dialog ? dialog.name : ''
  const url = 'url' in dialog ? dialog.url : ''
  return (
    <div className="popup-dialog-backdrop" onClick={() => store.dialogClose()}>
      <form
        className="popup-dialog popup-dialog-narrow"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault()
          void store.dialogApply()
        }}
      >
        <div className="popup-dialog-title">{title}</div>
        {text ? <div className="popup-dialog-text">{text}</div> : null}
        {isNameAsked ? (
          <div className="popup-dialog-form">
            <label className="popup-dialog-label" htmlFor="bookmark-dialog-name">{dialog.kind === 'rename' && isUrlAsked ? 'Title' : 'Name'}</label>
            <input id="bookmark-dialog-name" className="popup-dialog-input" value={name} placeholder={namePlaceholder} autoFocus onChange={(event) => store.dialogSet({ name: event.currentTarget.value })} />
            {isUrlAsked ? (
              <>
                <label className="popup-dialog-label" htmlFor="bookmark-dialog-url">Address</label>
                <input id="bookmark-dialog-url" className="popup-dialog-input" value={url} onChange={(event) => store.dialogSet({ url: event.currentTarget.value })} />
              </>
            ) : null}
          </div>
        ) : null}
        {store.isBusy ? <div className="popup-dialog-hint">{store.messageText}{store.progressText ? ` (${store.progressText})` : ''}</div> : null}
        <div className="popup-dialog-actions">
          <button type="button" className="control-bar-button" disabled={store.isBusy} onClick={() => store.dialogClose()}>Cancel</button>
          <button type="submit" className={`control-bar-button ${isDanger ? 'control-bar-button-danger' : 'control-bar-button-primary'}`} disabled={store.isBusy}>{action}</button>
        </div>
      </form>
    </div>
  )
})
