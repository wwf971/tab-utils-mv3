import { makeAutoObservable, runInAction } from 'mobx'
import { API, BATCH_COUNT_MAX, REASON_INFRA_UNAVAILABLE, reasonOf, remoteCodeNotReady, type RemoteResult } from '../remote/RemoteApi'
import { CLOUD_SETTINGS_PLACE, SIGN_IN_FIRST } from '../remote/signInText'
import type { RemoteStore } from '../remote/RemoteStore'

// MobX store of the Bookmarks tab: the bookmarks of this browser on one side, the bookmark trees
// of the cloud on the other (a cloud keeps several), and what goes from one to the other: one
// bookmark, one folder with everything in it, or the whole of this browser's bookmarks, copied or
// moved into a folder of the other side (doc/bookmark.md).
//
// The browser's tree is read whole (chrome.bookmarks.getTree); a tree of the cloud too, a page at a
// time (nodeList). Both are kept as flat maps the TreeView of the kit draws. A move is a copy, then
// the source removed once every part of the copy is confirmed: nothing is lost when a copy stops half
// way (the half that arrived is a copy, the source stays).

export type BookmarkSide = 'browser' | 'cloud'

export interface BookmarkItem {
  id: string
  parentId: string | null
  title: string
  url: string
  isFolder: boolean
  isSeparator: boolean
  childrenIds: string[]
  // when it was added, ms
  timeAddMs: number
  // its title and address as a search compares them (searchTextOf), made once when it is read
  searchKey: string
}

export interface CloudTree {
  treeId: string
  name: string
  rootId: string
  nodeCount: number
}

interface CloudNode {
  nodeId: string
  parentId: string
  kind: 'folder' | 'bookmark' | 'separator'
  title: string
  url: string
  timeAddMs: number
}

// the root of this browser's bookmarks: never a bookmark itself, it stands for "everything"
export const BROWSER_ROOT_ID = '__browser_root__'
const NODE_LIST_PAGE = 5000

// where a search looks: this browser's bookmarks, the cloud's, or both (each side shows what it found)
export type BookmarkSearchScope = 'browser' | 'both' | 'cloud'
export const BOOKMARK_SEARCH_SCOPE_LIST: Array<{ value: BookmarkSearchScope, labelText: string }> = [
  { value: 'browser', labelText: 'This browser' },
  { value: 'both', labelText: 'Both' },
  { value: 'cloud', labelText: 'Cloud' }
]
const SEARCH_WAIT_MS = 250
const SEARCH_CLOUD_LIMIT = 200
const STORAGE_SEARCH_SCOPE = 'bookmark_search_scope'

// what a search compares: a text as the cloud's index reads it (any width, any case), so both
// sides find the same things
export function searchTextOf(text: string) {
  return text.normalize('NFKC').toLocaleLowerCase()
}

// the trees of the cloud other than the one shown that hold things found
export interface CloudTreeFound {
  treeId: string
  name: string
  count: number
}

export type BookmarkDialog =
  | { kind: 'treeCreate', name: string }
  | { kind: 'treeRename', treeId: string, name: string }
  | { kind: 'treeRemove', treeId: string }
  | { kind: 'folderCreate', side: BookmarkSide, name: string }
  | { kind: 'rename', side: BookmarkSide, id: string, name: string, url: string }
  | { kind: 'remove', side: BookmarkSide, id: string }
  | { kind: 'transfer', from: BookmarkSide, isMove: boolean }

function itemOfBrowser(node: chrome.bookmarks.BookmarkTreeNode, parentId: string | null): BookmarkItem {
  const isSeparator = (node as unknown as { type?: string }).type === 'separator'
  return {
    id: node.id,
    parentId,
    title: node.title ?? '',
    url: node.url ?? '',
    isFolder: !node.url && !isSeparator,
    isSeparator,
    childrenIds: (node.children ?? []).map((child) => child.id),
    timeAddMs: node.dateAdded ?? 0,
    searchKey: searchKeyOf(node.title ?? '', node.url ?? '')
  }
}

// a title and an address joined by a line no typed words cross
function searchKeyOf(title: string, url: string) {
  return `${searchTextOf(title)}\n${searchTextOf(url)}`
}

export class BookmarkStore {
  remote: RemoteStore

  // this browser
  browserById = new Map<string, BookmarkItem>()
  browserExpandedIds: string[] = [BROWSER_ROOT_ID]
  browserSelectedId: string | null = null
  isBrowserLoading = false

  // the cloud
  treeList: CloudTree[] = []
  treeIdSelected = ''
  cloudById = new Map<string, BookmarkItem>()
  cloudExpandedIds: string[] = []
  cloudSelectedId: string | null = null
  isCloudLoading = false
  cloudReadAt = 0

  // the search: what is typed, what is searched (a little after the typing stops), where
  searchInput = ''
  searchText = ''
  searchScope: BookmarkSearchScope = 'both'
  // the other trees of the cloud that hold things found (asked of the cloud's index), and why
  // they are not known when they are not
  cloudTreeFoundList: CloudTreeFound[] = []
  cloudSearchNote = ''
  searchTimeoutId: ReturnType<typeof setTimeout> | null = null
  searchToken = 0

  action: string | null = null
  progressText = ''
  messageStatus: 'idle' | 'loading' | 'success' | 'error' = 'idle'
  messageText = ''
  dialog: BookmarkDialog | null = null

  constructor(remote: RemoteStore) {
    this.remote = remote
    makeAutoObservable(this, { remote: false, searchTimeoutId: false, searchToken: false }, { autoBind: true })
  }

  get treeSelected() {
    return this.treeList.find((tree) => tree.treeId === this.treeIdSelected) ?? null
  }

  get isBusy() {
    return this.action !== null
  }

  setMessage(status: 'idle' | 'loading' | 'success' | 'error', text: string) {
    this.messageStatus = status
    this.messageText = text
  }

  // the tab shown: both sides read (the cloud once, and again when asked)
  async show() {
    const stored = await chrome.storage.local.get(STORAGE_SEARCH_SCOPE)
    const scope = stored[STORAGE_SEARCH_SCOPE]
    if (BOOKMARK_SEARCH_SCOPE_LIST.some((one) => one.value === scope)) runInAction(() => { this.searchScope = scope })
    await this.browserLoad()
    if (this.remote.isLoggedIn && !this.cloudReadAt) await this.cloudLoad()
  }

  // ------------------------------------------------------------- this browser

  async browserLoad() {
    if (!chrome.bookmarks?.getTree) {
      this.setMessage('error', 'This browser gives the extension no bookmarks (the permission is missing)')
      return false
    }
    this.isBrowserLoading = true
    try {
      const [root] = await chrome.bookmarks.getTree()
      runInAction(() => {
        const byId = new Map<string, BookmarkItem>()
        const walk = (node: chrome.bookmarks.BookmarkTreeNode, parentId: string) => {
          byId.set(node.id, itemOfBrowser(node, parentId))
          for (const child of node.children ?? []) walk(child, node.id)
        }
        byId.set(BROWSER_ROOT_ID, {
          id: BROWSER_ROOT_ID, parentId: null, title: "This browser's bookmarks", url: '', isFolder: true, isSeparator: false,
          childrenIds: (root.children ?? []).map((child) => child.id), timeAddMs: 0, searchKey: ''
        })
        for (const child of root.children ?? []) walk(child, BROWSER_ROOT_ID)
        this.browserById = byId
        if (this.browserSelectedId && !byId.has(this.browserSelectedId)) this.browserSelectedId = null
        // the folders of the top (the bookmarks bar, other bookmarks) start open
        const expanded = new Set(this.browserExpandedIds)
        for (const id of byId.get(BROWSER_ROOT_ID)?.childrenIds ?? []) expanded.add(id)
        this.browserExpandedIds = [...expanded]
      })
      return true
    } catch (error) {
      runInAction(() => this.setMessage('error', `The bookmarks of this browser were not read: ${errorText(error)}`))
      return false
    } finally {
      runInAction(() => { this.isBrowserLoading = false })
    }
  }

  // ----------------------------------------------------------------- the cloud

  async cloudLoad() {
    if (!this.remote.isLoggedIn) {
      this.setMessage('error', SIGN_IN_FIRST)
      return false
    }
    this.isCloudLoading = true
    const result = await this.remote.api<{ treeList: CloudTree[] }>(API.treeList)
    if (result.code !== 0 || !result.data) {
      runInAction(() => {
        this.isCloudLoading = false
        this.setMessage('error', result.message ?? 'The bookmark trees of the cloud were not read')
      })
      return false
    }
    const treeList = result.data.treeList
    runInAction(() => {
      this.treeList = treeList
      if (!treeList.some((tree) => tree.treeId === this.treeIdSelected)) this.treeIdSelected = treeList[0]?.treeId ?? ''
      this.cloudReadAt = Date.now()
    })
    const isOk = this.treeIdSelected ? await this.nodesLoad(this.treeIdSelected) : true
    runInAction(() => {
      if (!this.treeIdSelected) this.cloudById = new Map()
      this.isCloudLoading = false
    })
    return isOk
  }

  async nodesLoad(treeId: string) {
    const nodeList: CloudNode[] = []
    let cursor = ''
    for (;;) {
      const result = await this.remote.api<{ nodeList: CloudNode[], cursor: string, tree: CloudTree }>(API.nodeList, { treeId, cursor: cursor || null, limit: NODE_LIST_PAGE })
      if (result.code !== 0 || !result.data) {
        runInAction(() => this.setMessage('error', result.message ?? 'The tree was not read'))
        return false
      }
      nodeList.push(...result.data.nodeList)
      cursor = result.data.cursor
      if (!cursor) break
    }
    runInAction(() => {
      if (treeId !== this.treeIdSelected) return
      const tree = this.treeSelected
      const byId = new Map<string, BookmarkItem>()
      for (const node of nodeList) {
        byId.set(node.nodeId, {
          id: node.nodeId, parentId: node.parentId || null, title: node.parentId ? node.title : (tree?.name ?? ''), url: node.url,
          isFolder: node.kind === 'folder', isSeparator: node.kind === 'separator', childrenIds: [], timeAddMs: node.timeAddMs,
          searchKey: node.parentId ? searchKeyOf(node.title, node.url) : ''
        })
      }
      // nodeList reads a tree in order: a folder's children come in their order
      for (const node of nodeList) {
        if (node.parentId) byId.get(node.parentId)?.childrenIds.push(node.nodeId)
      }
      this.cloudById = byId
      if (this.cloudSelectedId && !byId.has(this.cloudSelectedId)) this.cloudSelectedId = null
      if (tree && !this.cloudExpandedIds.includes(tree.rootId)) this.cloudExpandedIds = [...this.cloudExpandedIds, tree.rootId]
    })
    return true
  }

  async treeSelect(treeId: string) {
    if (treeId === this.treeIdSelected) return
    this.treeIdSelected = treeId
    this.cloudSelectedId = null
    this.cloudById = new Map()
    this.isCloudLoading = true
    await this.nodesLoad(treeId)
    runInAction(() => {
      this.isCloudLoading = false
      // the trees found besides the one shown are counted again
      if (this.isSearching) this.searchRun()
    })
  }

  // ---------------------------------------------------------------- search

  get isSearching() {
    return this.searchText !== ''
  }

  isSideSearched(side: BookmarkSide) {
    return this.isSearching && (this.searchScope === 'both' || this.searchScope === side)
  }

  setSearchInput(text: string) {
    this.searchInput = text
    if (this.searchTimeoutId !== null) clearTimeout(this.searchTimeoutId)
    this.searchTimeoutId = setTimeout(() => {
      this.searchTimeoutId = null
      this.searchRun()
    }, SEARCH_WAIT_MS)
  }

  setSearchScope(scope: BookmarkSearchScope) {
    this.searchScope = scope
    void chrome.storage.local.set({ [STORAGE_SEARCH_SCOPE]: scope })
    this.searchRun()
  }

  searchClear() {
    this.searchInput = ''
    this.searchRun()
  }

  // the typed words searched: each side in the scope shows what it holds that matches (in the
  // tree shown, read here); the other trees of the cloud are asked of its index
  searchRun() {
    this.searchText = searchTextOf(this.searchInput.trim())
    this.searchToken += 1
    this.cloudTreeFoundList = []
    this.cloudSearchNote = ''
    if (this.isSideSearched('cloud') && this.treeList.length > 1) void this.cloudOtherTreeSearch(this.searchToken)
  }

  async cloudOtherTreeSearch(token: number) {
    const query = this.searchInput.trim()
    const result = await this.remote.api<{ hitList: Array<{ kind: string, tree?: { treeId: string, name: string } }> }>(API.search, { query, kindList: ['node'], limit: SEARCH_CLOUD_LIMIT })
    runInAction(() => {
      if (token !== this.searchToken) return
      if (result.code !== 0 || !result.data) {
        this.cloudSearchNote = result.code === remoteCodeNotReady && reasonOf(result) === REASON_INFRA_UNAVAILABLE
          ? `Only the tree shown is searched: turn search on (${CLOUD_SETTINGS_PLACE}) to search the other trees too`
          : `The other trees were not searched: ${result.message ?? ''}`
        return
      }
      const countById = new Map<string, CloudTreeFound>()
      for (const hit of result.data.hitList) {
        if (!hit.tree || hit.tree.treeId === this.treeIdSelected) continue
        const found = countById.get(hit.tree.treeId) ?? { treeId: hit.tree.treeId, name: hit.tree.name, count: 0 }
        found.count += 1
        countById.set(hit.tree.treeId, found)
      }
      this.cloudTreeFoundList = [...countById.values()].sort((one, other) => other.count - one.count)
    })
  }

  // the things of a side the search finds (a bookmark by its title or address, a folder by its
  // title), the top lines never
  matchIdsOf(side: BookmarkSide) {
    const matchIds = new Set<string>()
    if (!this.isSideSearched(side)) return matchIds
    const rootId = this.rootIdOf(side)
    for (const item of this.itemsOf(side).values()) {
      if (item.id === rootId || item.isSeparator) continue
      if (item.searchKey.includes(this.searchText)) matchIds.add(item.id)
    }
    return matchIds
  }

  // what each searched side shows (kept until the search or the side changes)
  get browserSearchView() {
    return this.searchViewMake('browser')
  }

  get cloudSearchView() {
    return this.searchViewMake('cloud')
  }

  searchViewOf(side: BookmarkSide) {
    return side === 'browser' ? this.browserSearchView : this.cloudSearchView
  }

  // what a searched side shows: the things found and the folders above them, those folders open
  searchViewMake(side: BookmarkSide) {
    const matchIds = this.matchIdsOf(side)
    const shownIds = new Set<string>()
    const byId = this.itemsOf(side)
    for (const id of matchIds) {
      let item = byId.get(id)
      while (item && !shownIds.has(item.id)) {
        shownIds.add(item.id)
        item = byId.get(item.parentId ?? '')
      }
    }
    const rootId = this.rootIdOf(side)
    if (byId.has(rootId)) shownIds.add(rootId)
    return { matchIds, shownIds }
  }

  async cloudTreeShowFound(treeId: string) {
    await this.treeSelect(treeId)
  }

  // ----------------------------------------------------------- what is shown

  itemsOf(side: BookmarkSide) {
    return side === 'browser' ? this.browserById : this.cloudById
  }

  rootIdOf(side: BookmarkSide) {
    return side === 'browser' ? BROWSER_ROOT_ID : (this.treeSelected?.rootId ?? '')
  }

  selectedIdOf(side: BookmarkSide) {
    return side === 'browser' ? this.browserSelectedId : this.cloudSelectedId
  }

  expandedIdsOf(side: BookmarkSide) {
    return side === 'browser' ? this.browserExpandedIds : this.cloudExpandedIds
  }

  select(side: BookmarkSide, id: string | null) {
    if (side === 'browser') this.browserSelectedId = id
    else this.cloudSelectedId = id
  }

  toggleExpand(side: BookmarkSide, id: string) {
    const list = this.expandedIdsOf(side)
    const next = list.includes(id) ? list.filter((one) => one !== id) : [...list, id]
    if (side === 'browser') this.browserExpandedIds = next
    else this.cloudExpandedIds = next
  }

  // where something put into a side goes: the folder selected there, the folder of the bookmark
  // selected there, or (nothing selected) the root of the cloud tree; the browser asks for a folder
  folderTargetOf(side: BookmarkSide): BookmarkItem | null {
    const byId = this.itemsOf(side)
    const selected = byId.get(this.selectedIdOf(side) ?? '')
    if (!selected) return side === 'cloud' ? byId.get(this.rootIdOf('cloud')) ?? null : null
    if (selected.isFolder) return selected
    return byId.get(selected.parentId ?? '') ?? null
  }

  // a folder's place written as its path of names: "Bookmarks bar / Dev"
  pathText(side: BookmarkSide, id: string) {
    const byId = this.itemsOf(side)
    const nameList: string[] = []
    let item = byId.get(id)
    while (item && item.id !== BROWSER_ROOT_ID) {
      nameList.unshift(item.title || (item.isFolder ? 'Untitled folder' : item.url))
      item = byId.get(item.parentId ?? '')
    }
    if (nameList.length === 0 && id === BROWSER_ROOT_ID) return "all of this browser's bookmarks"
    return nameList.join(' / ')
  }

  // how many bookmarks and folders a thing holds, itself counted
  countOf(side: BookmarkSide, id: string) {
    const byId = this.itemsOf(side)
    let count = 0
    const stack = [id]
    while (stack.length) {
      const item = byId.get(stack.pop() as string)
      if (!item) continue
      if (item.id !== BROWSER_ROOT_ID && item.parentId !== null) count += 1
      stack.push(...item.childrenIds)
    }
    return count
  }

  // why a transfer from a side cannot be made now, or '' when it can
  transferWhyNot(from: BookmarkSide) {
    const to: BookmarkSide = from === 'browser' ? 'cloud' : 'browser'
    if (!this.remote.isLoggedIn) return SIGN_IN_FIRST
    if (!this.treeSelected) return 'Make a bookmark tree in the cloud first'
    const sourceId = this.selectedIdOf(from)
    if (!sourceId) return from === 'browser' ? 'Select a bookmark or a folder of this browser' : 'Select a bookmark or a folder of the cloud'
    const target = this.folderTargetOf(to)
    if (!target) return 'Select the folder of this browser it goes into'
    if (to === 'browser' && target.id === BROWSER_ROOT_ID) return 'Select a folder of this browser (the bookmarks bar, other bookmarks...)'
    return ''
  }

  // ---------------------------------------------------------------- dialogs

  dialogOpen(dialog: BookmarkDialog) {
    this.dialog = dialog
  }

  dialogClose() {
    if (!this.isBusy) this.dialog = null
  }

  dialogSet(patch: Partial<{ name: string, url: string }>) {
    if (this.dialog && 'name' in this.dialog) Object.assign(this.dialog, patch)
  }

  async dialogApply() {
    const dialog = this.dialog
    if (!dialog || this.isBusy) return
    let isOk = false
    if (dialog.kind === 'treeCreate') isOk = await this.treeCreate(dialog.name)
    else if (dialog.kind === 'treeRename') isOk = await this.cloudRun('Renaming the tree...', 'Renamed', () => this.remote.api(API.treeSet, { treeId: dialog.treeId, name: dialog.name }))
    else if (dialog.kind === 'treeRemove') isOk = await this.treeRemove(dialog.treeId)
    else if (dialog.kind === 'folderCreate') isOk = await this.folderCreate(dialog.side, dialog.name)
    else if (dialog.kind === 'rename') isOk = await this.rename(dialog.side, dialog.id, dialog.name, dialog.url)
    else if (dialog.kind === 'remove') isOk = await this.remove(dialog.side, dialog.id)
    else if (dialog.kind === 'transfer') isOk = await this.transfer(dialog.from, dialog.isMove)
    runInAction(() => {
      if (isOk) this.dialog = null
    })
  }

  // ------------------------------------------------------- changes of a side

  async run(actionName: string, loadingText: string, work: () => Promise<RemoteResult<unknown> | { code: number, message?: string }>, successText: string) {
    if (this.action) return false
    this.action = actionName
    this.setMessage('loading', loadingText)
    let result: { code: number, message?: string }
    try {
      result = await work()
    } catch (error) {
      result = { code: -1, message: errorText(error) }
    }
    return runInAction(() => {
      this.action = null
      this.progressText = ''
      if (result.code !== 0) {
        this.setMessage('error', result.message ?? `${actionName} failed`)
        return false
      }
      this.setMessage('success', successText)
      return true
    })
  }

  async cloudRun(loadingText: string, successText: string, work: () => Promise<RemoteResult<unknown>>) {
    const isOk = await this.run('cloud', loadingText, work, successText)
    if (isOk) await this.cloudLoad()
    return isOk
  }

  async treeCreate(name: string) {
    let treeId = ''
    const isOk = await this.run('treeCreate', 'Making the tree...', async () => {
      const result = await this.remote.api<{ tree: CloudTree }>(API.treeCreate, { name: name.trim() })
      treeId = result.data?.tree.treeId ?? ''
      return result
    }, 'The tree is made')
    if (isOk) {
      runInAction(() => { this.treeIdSelected = treeId })
      await this.cloudLoad()
    }
    return isOk
  }

  async treeRemove(treeId: string) {
    const isOk = await this.run('treeRemove', 'Removing the tree...', () => this.remote.apiJob(API.treeRemove, { treeId }), 'The tree is removed')
    if (isOk) {
      runInAction(() => {
        this.treeIdSelected = ''
        this.cloudSelectedId = null
      })
      await this.cloudLoad()
    }
    return isOk
  }

  async folderCreate(side: BookmarkSide, name: string) {
    const target = this.folderTargetOf(side)
    if (!target || (side === 'browser' && target.id === BROWSER_ROOT_ID)) {
      this.setMessage('error', 'Select the folder it goes into')
      return false
    }
    if (side === 'browser') {
      const isOk = await this.run('folderCreate', 'Making the folder...', async () => {
        await chrome.bookmarks.create({ parentId: target.id, title: name.trim() || 'New folder' })
        return { code: 0 }
      }, 'The folder is made')
      if (isOk) await this.browserLoad()
      return isOk
    }
    return this.cloudRun('Making the folder...', 'The folder is made', () => this.remote.api(API.nodeCreate, {
      treeId: this.treeIdSelected, parentId: target.id, kind: 'folder', title: name.trim() || 'New folder'
    }))
  }

  async rename(side: BookmarkSide, id: string, name: string, url: string) {
    const item = this.itemsOf(side).get(id)
    if (!item) return false
    if (side === 'browser') {
      const isOk = await this.run('rename', 'Renaming...', async () => {
        await chrome.bookmarks.update(id, item.isFolder ? { title: name } : { title: name, url })
        return { code: 0 }
      }, 'Renamed')
      if (isOk) await this.browserLoad()
      return isOk
    }
    return this.cloudRun('Renaming...', 'Renamed', () => this.remote.api(API.nodeSet, {
      treeId: this.treeIdSelected, nodeId: id, title: name, ...(item.isFolder ? {} : { url })
    }))
  }

  async remove(side: BookmarkSide, id: string) {
    if (side === 'browser') {
      const isOk = await this.run('remove', 'Removing...', async () => {
        await this.browserRemove(id)
        return { code: 0 }
      }, 'Removed')
      if (isOk) await this.browserLoad()
      return isOk
    }
    return this.cloudRun('Removing...', 'Removed', () => this.remote.api(API.nodeRemove, { treeId: this.treeIdSelected, nodeIdList: [id] }))
  }

  // a thing of this browser removed with what it holds; the root: everything the top folders hold
  // (a browser keeps its top folders)
  async browserRemove(id: string) {
    const item = this.browserById.get(id)
    if (!item) return
    if (id === BROWSER_ROOT_ID) {
      for (const topId of item.childrenIds) {
        for (const childId of this.browserById.get(topId)?.childrenIds ?? []) await this.browserRemove(childId)
      }
      return
    }
    if (item.isFolder) await chrome.bookmarks.removeTree(id)
    else await chrome.bookmarks.remove(id)
  }

  // a drag inside the tree of the cloud: things put into a folder at a place among what it holds
  async cloudDrop(itemId: string, drop: { itemParentId: string | null, itemBeforeId: string | null, itemAfterId: string | null }) {
    const parentId = drop.itemParentId ?? this.rootIdOf('cloud')
    const parent = this.cloudById.get(parentId)
    if (!parent) return false
    const stayList = parent.childrenIds.filter((one) => one !== itemId)
    let index: number | null = null
    if (drop.itemAfterId && stayList.includes(drop.itemAfterId)) index = stayList.indexOf(drop.itemAfterId)
    else if (drop.itemBeforeId && stayList.includes(drop.itemBeforeId)) index = stayList.indexOf(drop.itemBeforeId) + 1
    return this.cloudRun('Moving...', 'Moved', () => this.remote.api(API.nodeMove, { treeId: this.treeIdSelected, nodeIdList: [itemId], parentId, index }))
  }

  // ---------------------------------------------------------- side to side

  // what is selected on one side copied (or moved) into the target folder of the other
  async transfer(from: BookmarkSide, isMove: boolean) {
    const whyNot = this.transferWhyNot(from)
    if (whyNot) {
      this.setMessage('error', whyNot)
      return false
    }
    const to: BookmarkSide = from === 'browser' ? 'cloud' : 'browser'
    const sourceId = this.selectedIdOf(from) as string
    const target = this.folderTargetOf(to) as BookmarkItem
    const count = this.countOf(from, sourceId)
    const verb = isMove ? 'Moving' : 'Copying'
    const isOk = await this.run('transfer', `${verb} ${count} bookmark(s) and folder(s)...`, async () => {
      const result = from === 'browser' ? await this.browserToCloud(sourceId, target.id) : await this.cloudToBrowser(sourceId, target.id)
      if (result.code !== 0 || !isMove) return result
      if (from === 'browser') {
        await this.browserRemove(sourceId)
        return { code: 0 }
      }
      const tree = this.treeSelected
      if (tree && sourceId === tree.rootId) {
        const topList = this.cloudById.get(sourceId)?.childrenIds ?? []
        for (let start = 0; start < topList.length; start += BATCH_COUNT_MAX) {
          const removed = await this.remote.api(API.nodeRemove, { treeId: tree.treeId, nodeIdList: topList.slice(start, start + BATCH_COUNT_MAX) })
          if (removed.code !== 0) return { code: removed.code, message: `Copied, but not removed from the cloud: ${removed.message ?? ''}` }
        }
        return { code: 0 }
      }
      const removed = await this.remote.api(API.nodeRemove, { treeId: this.treeIdSelected, nodeIdList: [sourceId] })
      return removed.code === 0 ? removed : { code: removed.code, message: `Copied, but not removed from the cloud: ${removed.message ?? ''}` }
    }, `${count} bookmark(s) and folder(s) ${isMove ? 'moved' : 'copied'} into ${this.pathText(to, target.id)}`)
    await Promise.all([this.browserLoad(), this.cloudLoad()])
    return isOk
  }

  // a part of this browser's bookmarks put into a folder of the cloud tree, in parts of what one
  // call takes; a folder of an earlier part is named by the id the cloud gave it
  async browserToCloud(sourceId: string, folderId: string): Promise<{ code: number, message?: string }> {
    const topList = sourceId === BROWSER_ROOT_ID ? (this.browserById.get(sourceId)?.childrenIds ?? []) : [sourceId]
    const itemList: Array<{ key: string, parentKey: string, kind: string, title: string, url: string, timeAddMs: number }> = []
    const walk = (id: string, parentKey: string) => {
      const item = this.browserById.get(id)
      if (!item) return
      itemList.push({ key: id, parentKey, kind: item.isSeparator ? 'separator' : item.isFolder ? 'folder' : 'bookmark', title: item.title, url: item.url, timeAddMs: item.timeAddMs })
      for (const childId of item.childrenIds) walk(childId, id)
    }
    for (const topId of topList) walk(topId, '')
    const idByKey: Record<string, string> = {}
    for (let start = 0; start < itemList.length; start += BATCH_COUNT_MAX) {
      const part = itemList.slice(start, start + BATCH_COUNT_MAX)
      const keySet = new Set(part.map((one) => one.key))
      const nodeList = part.map((one) => {
        const node: Record<string, unknown> = { key: one.key, kind: one.kind, title: one.title, timeAddMs: one.timeAddMs }
        if (one.kind === 'bookmark') node.url = one.url
        if (one.parentKey && keySet.has(one.parentKey)) node.parentKey = one.parentKey
        else if (one.parentKey) node.parentId = idByKey[one.parentKey]
        return node
      })
      runInAction(() => { this.progressText = `${Math.min(start + part.length, itemList.length)} of ${itemList.length}` })
      const result = await this.remote.api<{ idByKey: Record<string, string> }>(API.nodeImport, { treeId: this.treeIdSelected, parentId: folderId, nodeList })
      if (result.code !== 0 || !result.data) return { code: result.code, message: `${start} of ${itemList.length} copied, then: ${result.message ?? 'refused'}` }
      Object.assign(idByKey, result.data.idByKey)
    }
    return { code: 0 }
  }

  // a part of the cloud tree put into a folder of this browser, one bookmark at a time (a browser
  // makes them so)
  async cloudToBrowser(sourceId: string, folderId: string): Promise<{ code: number, message?: string }> {
    const tree = this.treeSelected
    const topList = tree && sourceId === tree.rootId ? (this.cloudById.get(sourceId)?.childrenIds ?? []) : [sourceId]
    const total = topList.reduce((sum, id) => sum + this.countOf('cloud', id), 0)
    let done = 0
    const make = async (id: string, parentId: string): Promise<void> => {
      const item = this.cloudById.get(id)
      if (!item || item.isSeparator) return
      const made = await chrome.bookmarks.create(item.isFolder ? { parentId, title: item.title } : { parentId, title: item.title, url: item.url })
      done += 1
      runInAction(() => { this.progressText = `${done} of ${total}` })
      for (const childId of item.childrenIds) await make(childId, made.id)
    }
    try {
      for (const topId of topList) await make(topId, folderId)
    } catch (error) {
      return { code: -1, message: `${done} of ${total} copied, then: ${errorText(error)}` }
    }
    return { code: 0 }
  }
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}
