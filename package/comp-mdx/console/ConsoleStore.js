import { makeAutoObservable, observable, runInAction } from 'mobx';
import {
	PLACE_BOOKMARKS, PLACE_OVERVIEW, PLACE_SEARCH, PLACE_SNAPSHOTS, PLACE_TAG, PLACE_TAGS, PLACE_TRASH, PLACE_TREE, PLACE_WINDOW, PLACE_WINDOWS,
	bookmarkItemListBuild, placeBuild, placeRead, plural, refusalOf, searchRefusalOf, sideItemListBuild,
} from './console-format.js';

// The state of the console (../../doc/README.md#the-console): what the cloud of the account holds as
// far as it was read, the place shown, the search, what is being changed, the dialog open. Nothing else
// of the portal talks to the cloud.
//
//   new ConsoleStore({ api })
//     api   tabUtilsApiBuild(transportAccountBuild(…)) of ./tab-utils-api.js
//
//   the cloud       status (idle | loading | ready | error), refusal; count, limit (cloudGet);
//                   windowList (in their order, each with its tabCount), tagList (by name), treeList
//   read when shown tabStateByWindowId, tabStateByTagId, nodeStateByTreeId: { id: { status, list, total, message } };
//                   trash { status, windowList, tabList }; snapshot { status, list, total, keepCountMax, byteTotal };
//                   tagTabCountById (how many tabs carry each tag: the place Tags)
//   the place       place { kind, id }: the address of the portal (goSet, placeApply)
//   edit mode       isEditing: the portal's Edit (config.portal.isEditing); off, nothing changes
//   search          searchText (typed in the bar), search { query, status, hitList, total, offset, refusal, kindList, isTrashIncluded };
//                   indexState (whether the account has an index space), searchOn (turning it on: its steps)
//   a write         busy ('' or what runs), notice { text, isError, key, isOpen }: what the last write was told
//   a dialog        dialog { kind, … }: one at a time (ConsoleDialog.jsx)
//   dragging        drag { kind: window | tab, idList }, dropOverId: what a row of the side takes
//
// After a write the cloud is read again (what changed there may be more than the write: a trashed
// window takes its tabs), and what the place shows with it. A list put in order by dragging shows the
// new order at once, and keeps the cloud's once it is read.

const SEARCH_LIMIT = 50;
const SEARCH_WAIT_MS = 300;
const POLL_MS = 60000;
export const SIDE_WIDTH_DEFAULT = 260;

export const DIALOG_RENAME = 'rename';
export const DIALOG_TAB_EDIT = 'tabEdit';
export const DIALOG_TAB_TAGS = 'tabTags';
export const DIALOG_TAB_MOVE = 'tabMove';
export const DIALOG_TAG = 'tag';
export const DIALOG_TREE = 'tree';
export const DIALOG_NODE = 'node';
export const DIALOG_CONFIRM = 'confirm';
export const DIALOG_SNAPSHOT_LABEL = 'snapshotLabel';
export const DIALOG_SNAPSHOT_VIEW = 'snapshotView';

const stateIdle = () => ({ status: 'idle', list: [], total: 0, message: '' });
const listMove = (list, idOf, movedIdList, index) => {
	const moved = list.filter((one) => movedIdList.includes(idOf(one)));
	const rest = list.filter((one) => !movedIdList.includes(idOf(one)));
	const at = index === null || index === undefined ? rest.length : Math.max(0, Math.min(rest.length, index));
	return [...rest.slice(0, at), ...moved, ...rest.slice(at)];
};

export class ConsoleStore {
	status = 'idle';
	refusal = { reason: '', text: '', code: 0 };
	count = null;
	limit = null;
	windowList = [];
	tagList = [];
	treeList = [];
	tabStateByWindowId = {};
	tabStateByTagId = {};
	nodeStateByTreeId = {};
	trash = { status: 'idle', windowList: [], tabList: [], message: '' };
	snapshot = { status: 'idle', list: [], total: 0, keepCountMax: 0, byteTotal: 0, message: '' };
	tagTabCountById = {};
	place = { kind: PLACE_OVERVIEW, id: '' };
	// the place shown before a search: where clearing the words goes back to
	placeBeforeSearch = { kind: PLACE_OVERVIEW, id: '' };
	isEditing = false;
	searchText = '';
	search = { query: '', status: 'idle', hitList: [], total: 0, isMore: false, offset: 0, refusal: null, kindList: [], isTrashIncluded: false };
	indexState = { isThere: false, isReady: false, message: '' };
	searchOn = { status: 'idle', step: '', fraction: 0, message: '' };
	busy = '';
	notice = { text: '', isError: false, key: 0, isOpen: false };
	dialog = null;
	drag = null;
	dropOverId = '';
	sideFoldedIdList = [];
	sideWidth = SIDE_WIDTH_DEFAULT;
	// the side: the id of a row whose name is typed now (Rename of its menu)
	sideRenameId = null;
	// the trees: the folders folded, and a row whose name is typed now
	bookmarkFoldedIdList = [];
	bookmarkRenameId = null;

	constructor({ api } = {}) {
		this.api = api;
		this.go = null;
		this.editSetFn = null;
		this.pollTimer = null;
		this.searchTimer = null;
		this.searchSeq = 0;
		this.isStarted = false;
		makeAutoObservable(this, {
			api: false, go: false, editSetFn: false, pollTimer: false, searchTimer: false, searchSeq: false, isStarted: false,
			windowList: observable.ref, tagList: observable.ref, treeList: observable.ref, count: observable.ref, limit: observable.ref,
			tabStateByWindowId: observable.ref, tabStateByTagId: observable.ref, nodeStateByTreeId: observable.ref, trash: observable.ref, snapshot: observable.ref,
			tagTabCountById: observable.ref, place: observable.ref, placeBeforeSearch: observable.ref, search: observable.ref, indexState: observable.ref,
			searchOn: observable.ref, notice: observable.ref, dialog: observable.ref, drag: observable.ref, refusal: observable.ref,
			sideFoldedIdList: observable.ref, bookmarkFoldedIdList: observable.ref,
		}, { autoBind: true });
	}

	// ------------------------------------------------------------------ what is read

	get sideItemList() {
		return sideItemListBuild({ windowList: this.windowList, tagList: this.tagList, treeList: this.treeList, count: this.count });
	}

	get windowShown() {
		return this.place.kind === PLACE_WINDOW ? this.windowList.find((one) => one.windowId === this.place.id) ?? null : null;
	}

	get tagShown() {
		return this.place.kind === PLACE_TAG ? this.tagList.find((one) => one.tagId === this.place.id) ?? null : null;
	}

	get treeShown() {
		return this.place.kind === PLACE_TREE ? this.treeList.find((one) => one.treeId === this.place.id) ?? null : null;
	}

	get treeById() {
		return Object.fromEntries(this.treeList.map((tree) => [tree.treeId, tree]));
	}

	windowGet(windowId) {
		return this.windowList.find((one) => one.windowId === windowId) ?? null;
	}

	tagGet(tagId) {
		return this.tagList.find((one) => one.tagId === tagId) ?? null;
	}

	// the rows of the trees: every tree (the place Bookmarks) or the one shown
	bookmarkItemListOf(treeId = '') {
		const treeList = treeId ? this.treeList.filter((tree) => tree.treeId === treeId) : this.treeList;
		return bookmarkItemListBuild(treeList, this.nodeStateByTreeId, { isHeadShown: !treeId });
	}

	// whether every tree of a list was read
	treeIsRead(treeIdList) {
		return treeIdList.every((treeId) => this.nodeStateByTreeId[treeId]?.status === 'ready');
	}

	// a write may run now: '' or why not (said beside what is greyed out)
	get writeWhy() {
		if (!this.isEditing) return 'Turn Edit on (at the top) to change things.';
		if (this.busy) return `${this.busy}: a moment.`;
		return '';
	}

	// ----------------------------------------------------------------- start, stop

	goSet(go) {
		this.go = go;
	}

	// how the portal's Edit is switched (config.portal.editSet): the console's View / Edit asks it, and
	// takes the state back from it (editingSet)
	editSetFnSet(editSetFn) {
		this.editSetFn = editSetFn;
	}

	editSwitch(isEditing) {
		if (this.editSetFn) this.editSetFn(Boolean(isEditing));
		else this.editingSet(isEditing);
	}

	editingSet(isEditing) {
		this.isEditing = Boolean(isEditing);
		if (!this.isEditing) {
			this.sideRenameId = null;
			this.bookmarkRenameId = null;
		}
	}

	start() {
		if (this.isStarted) return;
		this.isStarted = true;
		if (this.status === 'idle') void this.load();
		// what the extension changed meanwhile: read again now and then, while the tab is seen
		this.pollTimer = setInterval(() => {
			if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
			if (this.status !== 'ready' || this.busy || this.drag || this.dialog) return;
			void this.load({ isQuiet: true });
		}, POLL_MS);
	}

	stop() {
		this.isStarted = false;
		clearInterval(this.pollTimer);
		this.pollTimer = null;
	}

	// what the cloud holds (its counts, windows, tags, trees), then what the place shows.
	// isQuiet: asked again, what is shown stays while it is asked
	async load({ isQuiet = false } = {}) {
		if (!isQuiet) this.status = 'loading';
		const [cloud, windowRead, tag, tree] = await Promise.all([this.api.cloudGet(), this.api.windowList(), this.api.tagList(), this.api.treeList()]);
		const failed = [cloud, windowRead, tag, tree].find((one) => one.code !== 0);
		runInAction(() => {
			if (failed) {
				if (!isQuiet || this.status !== 'ready') {
					this.status = 'error';
					this.refusal = refusalOf(failed);
				} else this.noticeSet(refusalOf(failed).text, true);
				return;
			}
			this.count = cloud.data.count ?? null;
			this.limit = cloud.data.limit ?? null;
			this.windowList = windowRead.data.windowList ?? [];
			this.tagList = tag.data.tagList ?? [];
			this.treeList = tree.data.treeList ?? [];
			this.status = 'ready';
			this.refusal = { reason: '', text: '', code: 0 };
			this.indexState = this.api.infraStateGet();
		});
		if (!failed) await this.placeLoad({ isQuiet: true });
	}

	// ----------------------------------------------------------------- the place

	// where the reader goes: the address of the portal (Back and Forward walk it)
	placeGo(kind = PLACE_OVERVIEW, id = '', { isReplace = false } = {}) {
		const at = placeBuild(kind, id);
		if (this.go) this.go(at, isReplace ? { historyMode: 'replace' } : undefined);
		else this.placeApply(at);
	}

	// the place the address names, and what it shows read
	placeApply(at) {
		const place = placeRead(at);
		if (place.kind === this.place.kind && place.id === this.place.id) return;
		this.place = place;
		if (place.kind !== PLACE_SEARCH) {
			this.placeBeforeSearch = place;
			if (this.searchText) this.searchText = '';
		} else if (this.searchText !== place.id) this.searchText = place.id;
		if (this.status === 'ready') void this.placeLoad();
	}

	async placeLoad({ isQuiet = false } = {}) {
		const { kind, id } = this.place;
		if (kind === PLACE_WINDOW && id) await this.tabsOfWindowLoad(id, { isQuiet });
		else if (kind === PLACE_TAG && id) await this.tabsOfTagLoad(id, { isQuiet });
		else if (kind === PLACE_TAGS) await this.tagCountLoad();
		else if (kind === PLACE_TRASH) await this.trashLoad({ isQuiet });
		else if (kind === PLACE_TREE && id) await this.nodesLoad([id], { isQuiet });
		else if (kind === PLACE_BOOKMARKS) await this.nodesLoad(this.treeList.map((tree) => tree.treeId), { isQuiet });
		else if (kind === PLACE_SNAPSHOTS) await this.snapshotLoad({ isQuiet });
		else if (kind === PLACE_SEARCH) await this.searchRun({ query: id, offset: 0 });
	}

	async tabsOfWindowLoad(windowId, { isQuiet = false } = {}) {
		const held = this.tabStateByWindowId[windowId];
		if (!isQuiet || !held || held.status !== 'ready') this.tabStateByWindowId = { ...this.tabStateByWindowId, [windowId]: { ...(held ?? stateIdle()), status: 'loading' } };
		const result = await this.api.tabListAll({ windowId });
		runInAction(() => {
			this.tabStateByWindowId = {
				...this.tabStateByWindowId,
				[windowId]: result.code === 0 ? { status: 'ready', list: result.data.list, total: result.data.total, message: '' } : { ...stateIdle(), status: 'error', message: refusalOf(result).text },
			};
		});
	}

	async tabsOfTagLoad(tagId, { isQuiet = false } = {}) {
		const held = this.tabStateByTagId[tagId];
		if (!isQuiet || !held || held.status !== 'ready') this.tabStateByTagId = { ...this.tabStateByTagId, [tagId]: { ...(held ?? stateIdle()), status: 'loading' } };
		const result = await this.api.tabListAll({ tagId });
		runInAction(() => {
			this.tabStateByTagId = {
				...this.tabStateByTagId,
				[tagId]: result.code === 0 ? { status: 'ready', list: result.data.list, total: result.data.total, message: '' } : { ...stateIdle(), status: 'error', message: refusalOf(result).text },
			};
		});
	}

	// how many tabs carry each tag (the place Tags): one row asked of each
	async tagCountLoad() {
		const answerList = await Promise.all(this.tagList.map((tag) => this.api.tabCountOfTag(tag.tagId)));
		runInAction(() => {
			const next = {};
			this.tagList.forEach((tag, index) => { if (answerList[index]?.code === 0) next[tag.tagId] = answerList[index].data.total; });
			this.tagTabCountById = next;
		});
	}

	async trashLoad({ isQuiet = false } = {}) {
		if (!isQuiet || this.trash.status !== 'ready') this.trash = { ...this.trash, status: 'loading' };
		const result = await this.api.trashList();
		runInAction(() => {
			this.trash = result.code === 0
				? { status: 'ready', windowList: result.data.windowList ?? [], tabList: result.data.tabList ?? [], message: '' }
				: { status: 'error', windowList: [], tabList: [], message: refusalOf(result).text };
		});
	}

	async nodesLoad(treeIdList, { isQuiet = false } = {}) {
		const next = { ...this.nodeStateByTreeId };
		for (const treeId of treeIdList) if (!isQuiet || next[treeId]?.status !== 'ready') next[treeId] = { ...(next[treeId] ?? { nodeList: [] }), status: 'loading' };
		this.nodeStateByTreeId = next;
		const answerList = await Promise.all(treeIdList.map((treeId) => this.api.nodeListAll(treeId)));
		runInAction(() => {
			const done = { ...this.nodeStateByTreeId };
			treeIdList.forEach((treeId, index) => {
				const result = answerList[index];
				done[treeId] = result.code === 0 ? { status: 'ready', nodeList: result.data.list, total: result.data.total, message: '' } : { status: 'error', nodeList: [], total: 0, message: refusalOf(result).text };
			});
			this.nodeStateByTreeId = done;
		});
	}

	async snapshotLoad({ isQuiet = false } = {}) {
		if (!isQuiet || this.snapshot.status !== 'ready') this.snapshot = { ...this.snapshot, status: 'loading' };
		const result = await this.api.snapshotListAll();
		runInAction(() => {
			this.snapshot = result.code === 0
				? { status: 'ready', list: result.data.list, total: result.data.total, keepCountMax: Number(result.data.keepCountMax ?? 0), byteTotal: Number(result.data.byteTotal ?? 0), message: '' }
				: { status: 'error', list: [], total: 0, keepCountMax: 0, byteTotal: 0, message: refusalOf(result).text };
		});
	}

	// ----------------------------------------------------------------- writing

	noticeSet(text, isError = false) {
		this.notice = { text, isError, key: this.notice.key + 1, isOpen: true };
	}

	// closed: its words stay while it goes away
	noticeClear() {
		this.notice = { ...this.notice, isOpen: false };
	}

	// one write: refused outside edit mode, said when it is refused, the cloud read again after it.
	// said: what the notice says when it is done (a text, or a function of the answer)
	async write(label, run, { said = '', isReloaded = true } = {}) {
		if (!this.isEditing) {
			this.noticeSet('Turn Edit on (at the top) to change things.', true);
			return { code: -8, message: 'edit is off' };
		}
		this.busy = label;
		let result;
		try {
			result = await run();
		} catch (error) {
			result = { code: -1, message: String(error?.message ?? error) };
		}
		runInAction(() => {
			this.busy = '';
			if (result.code !== 0) this.noticeSet(refusalOf(result).text, true);
			else if (said) this.noticeSet(typeof said === 'function' ? said(result) : said);
		});
		if (isReloaded || result.code !== 0) await this.load({ isQuiet: true });
		return result;
	}

	dialogOpen(dialog) {
		this.dialog = dialog;
	}

	dialogClose() {
		this.dialog = null;
	}

	// ------------------------------------------------------------- windows and tabs

	windowRename(windowId, title) {
		const name = String(title ?? '').trim();
		if (!name) return Promise.resolve({ code: 0 });
		return this.write('Renaming the window', () => this.api.windowRename(windowId, name));
	}

	// windows put at index among the others: shown so at once
	windowMove(windowIdList, index) {
		this.windowList = listMove(this.windowList, (one) => one.windowId, windowIdList, index);
		return this.write('Moving the window', () => this.api.windowMove(windowIdList, index));
	}

	tabsOfWindowGet(windowId) {
		return this.tabStateByWindowId[windowId] ?? stateIdle();
	}

	tabsOfTagGet(tagId) {
		return this.tabStateByTagId[tagId] ?? stateIdle();
	}

	// tabs put into a window at index among its tabs (null: its end); in the same window shown so at once
	tabMove(tabIdList, windowId, index = null) {
		const held = this.tabStateByWindowId[windowId];
		if (held?.status === 'ready' && tabIdList.every((tabId) => held.list.some((tab) => tab.tabId === tabId))) {
			this.tabStateByWindowId = { ...this.tabStateByWindowId, [windowId]: { ...held, list: listMove(held.list, (one) => one.tabId, tabIdList, index) } };
		}
		const window = this.windowGet(windowId);
		const isOther = !(held?.list ?? []).some((tab) => tab.tabId === tabIdList[0]);
		return this.write('Moving the tabs', () => this.api.tabMove(tabIdList, windowId, index), { said: isOther ? `${plural(tabIdList.length, 'tab')} moved to ${window?.title || 'the window'}` : '' });
	}

	tabSet(tabId, patch) {
		return this.write('Saving the tab', () => this.api.tabSet(tabId, patch));
	}

	tabTag(tabIdList, { addList = [], removeList = [] }) {
		if (!addList.length && !removeList.length) return Promise.resolve({ code: 0 });
		return this.write('Tagging', () => this.api.tabTag(tabIdList, { addList, removeList }));
	}

	trashPut({ windowIdList = [], tabIdList = [] }) {
		const what = [windowIdList.length ? plural(windowIdList.length, 'window') : '', tabIdList.length ? plural(tabIdList.length, 'tab') : ''].filter(Boolean).join(' and ');
		// a window shown that went to the trash: its place goes too
		if (this.place.kind === PLACE_WINDOW && windowIdList.includes(this.place.id)) this.placeGo(PLACE_WINDOWS, '', { isReplace: true });
		return this.write('Putting in the trash', () => this.api.trash({ windowIdList, tabIdList }), { said: `${what} put in the trash` });
	}

	restore({ windowIdList = [], tabIdList = [] }) {
		const what = [windowIdList.length ? plural(windowIdList.length, 'window') : '', tabIdList.length ? plural(tabIdList.length, 'tab') : ''].filter(Boolean).join(' and ');
		return this.write('Restoring', () => this.api.restore({ windowIdList, tabIdList }), { said: `${what} restored` });
	}

	removeForGood({ windowIdList = [], tabIdList = [] }) {
		return this.write('Removing for good', () => this.api.remove({ windowIdList, tabIdList }), { said: (result) => `${plural((result.data?.windowIdList ?? []).length, 'window')} and ${plural((result.data?.tabIdList ?? []).length, 'tab')} removed for good` });
	}

	// ------------------------------------------------------------------------ tags

	tagCreate(name, color) {
		return this.write('Making the tag', () => this.api.tagCreate(name, color), { said: `The tag ${name} was made` });
	}

	tagSet(tagId, patch) {
		return this.write('Saving the tag', () => this.api.tagSet(tagId, patch));
	}

	async tagRemove(tagId) {
		const tag = this.tagGet(tagId);
		if (this.place.kind === PLACE_TAG && this.place.id === tagId) this.placeGo(PLACE_TAGS, '', { isReplace: true });
		return this.write('Removing the tag', () => this.api.tagRemove(tagId), { said: (result) => `The tag ${tag?.name ?? ''} was removed, and taken from ${plural(result.data?.tabCount ?? 0, 'tab')}` });
	}

	// -------------------------------------------------------------- bookmark trees

	treeCreate(name) {
		return this.write('Making the tree', () => this.api.treeCreate(name), { said: (result) => `The tree ${result.data?.tree?.name ?? ''} was made` });
	}

	treeRename(treeId, name) {
		const text = String(name ?? '').trim();
		if (!text) return Promise.resolve({ code: 0 });
		return this.write('Renaming the tree', () => this.api.treeRename(treeId, text));
	}

	treeMove(treeIdList, index) {
		this.treeList = listMove(this.treeList, (one) => one.treeId, treeIdList, index);
		return this.write('Moving the tree', () => this.api.treeMove(treeIdList, index));
	}

	treeRemove(treeId) {
		const tree = this.treeList.find((one) => one.treeId === treeId);
		if (this.place.kind === PLACE_TREE && this.place.id === treeId) this.placeGo(PLACE_BOOKMARKS, '', { isReplace: true });
		return this.write(`Removing ${tree?.name ?? 'the tree'}`, () => this.api.treeRemove(treeId, {
			onProgress: (fraction, message) => runInAction(() => { this.busy = `Removing ${tree?.name ?? 'the tree'}${message ? ` (${message})` : ''}`; }),
		}), { said: (result) => `The tree ${tree?.name ?? ''} was removed, with ${plural(Math.max(0, (result.data?.nodeRemovedCount ?? 0) - 1), 'folder or bookmark', 'folders and bookmarks')}` });
	}

	nodeCreate(treeId, { parentId, kind, title, url }) {
		return this.write(kind === 'folder' ? 'Making the folder' : 'Making the bookmark', () => this.api.nodeCreate(treeId, { parentId, kind, title, url }));
	}

	nodeSet(treeId, nodeId, patch) {
		return this.write('Saving', () => this.api.nodeSet(treeId, nodeId, patch));
	}

	// a row of the trees let go somewhere (bookmarkMoveOf): shown where it goes once the cloud is read
	bookmarkMove(move) {
		if (!move) return Promise.resolve({ code: 0 });
		if (move.kind === 'tree') return this.treeMove(move.treeIdList, move.index);
		return this.write('Moving', () => this.api.nodeMove(move.treeId, move.nodeIdList, { parentId: move.parentId, index: move.index, treeIdTo: move.treeIdTo ?? null }), {
			said: move.treeIdTo ? `Moved to ${this.treeById[move.treeIdTo]?.name ?? 'the other tree'}` : '',
		});
	}

	nodeRemove(treeId, nodeIdList) {
		return this.write('Removing', () => this.api.nodeRemove(treeId, nodeIdList), { said: (result) => `${plural(result.data?.removedCount ?? 0, 'folder or bookmark', 'folders and bookmarks')} removed` });
	}

	bookmarkFoldedSet(idList) {
		this.bookmarkFoldedIdList = idList;
	}

	bookmarkRenameAsk(id) {
		this.bookmarkRenameId = id;
	}

	// ------------------------------------------------------------------- snapshots

	snapshotSet(snapshotId, patch) {
		return this.write('Saving the snapshot', () => this.api.snapshotSet(snapshotId, patch));
	}

	snapshotRemove(snapshotIdList) {
		return this.write('Removing the snapshot', () => this.api.snapshotRemove(snapshotIdList), { said: `${plural(snapshotIdList.length, 'snapshot')} removed` });
	}

	// a snapshot downloaded as a file: its bytes read from the signed address the cloud gives, saved by
	// the browser under a name of its own. Reading needs no edit mode
	async snapshotDownload(snapshot) {
		this.busy = 'Downloading the snapshot';
		const result = await this.api.snapshotGet(snapshot.snapshotId);
		if (result.code !== 0) {
			runInAction(() => { this.busy = ''; this.noticeSet(refusalOf(result).text, true); });
			return result;
		}
		const url = String(result.data?.url ?? '');
		const name = `tab-utils-snapshot-${snapshot.snapshotIdLocal || snapshot.snapshotId}.json.gz`;
		try {
			const response = await fetch(url);
			if (!response.ok) throw new Error(`the address answered ${response.status}`);
			const blob = await response.blob();
			const href = URL.createObjectURL(blob);
			const link = document.createElement('a');
			link.href = href;
			link.download = name;
			document.body.appendChild(link);
			link.click();
			link.remove();
			setTimeout(() => URL.revokeObjectURL(href), 10000);
			runInAction(() => { this.busy = ''; this.noticeSet(`Downloaded ${name}`); });
			return { code: 0 };
		} catch (error) {
			// read where the browser goes itself: it saves what it is given
			window.open(url, '_blank', 'noopener');
			runInAction(() => { this.busy = ''; });
			return { code: 0, message: String(error?.message ?? error) };
		}
	}

	// what a snapshot holds, read for the dialog
	async snapshotView(snapshot) {
		this.dialog = { kind: DIALOG_SNAPSHOT_VIEW, snapshot, status: 'loading', content: null, message: '' };
		const result = await this.api.snapshotContentGet(snapshot.snapshotId);
		runInAction(() => {
			if (this.dialog?.kind !== DIALOG_SNAPSHOT_VIEW || this.dialog.snapshot.snapshotId !== snapshot.snapshotId) return;
			this.dialog = result.code === 0
				? { ...this.dialog, status: 'ready', content: result.data?.content ?? null }
				: { ...this.dialog, status: 'error', message: refusalOf(result).text };
		});
	}

	// ---------------------------------------------------------------------- search

	// words typed in the bar: searched a moment after the last key; nothing typed goes back
	searchTextSet(text) {
		this.searchText = text;
		clearTimeout(this.searchTimer);
		const query = text.trim();
		if (!query) {
			if (this.place.kind === PLACE_SEARCH) this.placeGo(this.placeBeforeSearch.kind, this.placeBeforeSearch.id, { isReplace: true });
			return;
		}
		this.searchTimer = setTimeout(() => {
			if (this.place.kind === PLACE_SEARCH && this.place.id === query) return;
			this.placeGo(PLACE_SEARCH, query, { isReplace: this.place.kind === PLACE_SEARCH });
		}, SEARCH_WAIT_MS);
	}

	searchKindListSet(kindList) {
		this.search = { ...this.search, kindList };
		void this.searchRun({ offset: 0 });
	}

	searchTrashSet(isTrashIncluded) {
		this.search = { ...this.search, isTrashIncluded };
		void this.searchRun({ offset: 0 });
	}

	async searchRun({ query = this.search.query, offset = 0 } = {}) {
		const words = String(query ?? '').trim();
		if (!words) return;
		const seq = ++this.searchSeq;
		this.search = { ...this.search, query: words, offset, status: 'loading', refusal: null };
		const result = await this.api.search(words, { kindList: this.search.kindList, isTrashIncluded: this.search.isTrashIncluded, limit: SEARCH_LIMIT, offset });
		runInAction(() => {
			if (seq !== this.searchSeq) return;
			this.indexState = this.api.infraStateGet();
			if (result.code !== 0) {
				this.search = { ...this.search, status: 'error', hitList: [], total: 0, isMore: false, refusal: searchRefusalOf(result, { isIndexThere: this.indexState.isThere }) };
				return;
			}
			this.search = { ...this.search, status: 'ready', hitList: result.data?.hitList ?? [], total: Number(result.data?.total ?? 0), isMore: Boolean(result.data?.isMore), refusal: null };
		});
	}

	get searchLimit() {
		return SEARCH_LIMIT;
	}

	// search turned on: an index space made for the account, the index of the cloud filled from what it
	// keeps, then the words searched again. Makes nothing of the person's tabs: it needs no edit mode
	async searchTurnOn() {
		if (this.searchOn.status === 'running') return;
		this.searchOn = { status: 'running', step: 'Making the search index of your account', fraction: 0, message: '' };
		const state = this.api.infraStateGet();
		if (!state.isThere) {
			const made = await this.api.infraMake();
			if (made.code !== 0) {
				runInAction(() => { this.searchOn = { status: 'error', step: '', fraction: 0, message: refusalOf(made).text }; });
				return;
			}
		}
		runInAction(() => { this.searchOn = { ...this.searchOn, step: 'Putting your windows, tabs, tags and bookmarks in it', fraction: 0.2 }; });
		const synced = await this.api.indexSync({ onProgress: (fraction, message) => runInAction(() => { this.searchOn = { ...this.searchOn, fraction: 0.2 + 0.8 * fraction, message }; }) });
		runInAction(() => {
			this.searchOn = synced.code === 0
				? { status: 'done', step: '', fraction: 1, message: `Search is on: ${plural(synced.data?.docCount ?? 0, 'thing')} can be found` }
				: { status: 'error', step: '', fraction: 0, message: refusalOf(synced).text };
			this.indexState = this.api.infraStateGet();
		});
		if (synced.code === 0) {
			this.noticeSet('Search is on');
			if (this.place.kind === PLACE_SEARCH) await this.searchRun({ offset: 0 });
		}
	}

	// the index made again from what the cloud keeps (after it was lost, or away for long)
	indexRebuild() {
		return this.write('Making the search index again', () => this.api.indexSync({
			onProgress: (fraction) => runInAction(() => { this.busy = `Making the search index again (${Math.round(fraction * 100)}%)`; }),
		}), { said: (result) => `The search index was made again: ${plural(result.data?.docCount ?? 0, 'thing')} in it`, isReloaded: false });
	}

	// --------------------------------------------------------------------- dragging

	dragSet(drag) {
		this.drag = drag && drag.idList?.length ? drag : null;
		if (!this.drag) this.dropOverId = '';
	}

	dropOverSet(id) {
		this.dropOverId = id;
	}

	// whether a row of the side takes what is dragged: a window takes tabs of another window, the trash
	// takes windows and tabs
	dropIsTaken(sideId) {
		const drag = this.drag;
		if (!drag || !this.isEditing) return false;
		if (sideId === PLACE_TRASH) return drag.kind === 'tab' || drag.kind === 'window';
		const place = placeRead(sideId);
		if (place.kind === PLACE_WINDOW && drag.kind === 'tab') return place.id !== drag.fromWindowId;
		return false;
	}

	async dropOn(sideId) {
		const drag = this.drag;
		this.dragSet(null);
		if (!drag) return;
		if (sideId === PLACE_TRASH) {
			await this.trashPut(drag.kind === 'window' ? { windowIdList: drag.idList } : { tabIdList: drag.idList });
			return;
		}
		const place = placeRead(sideId);
		if (place.kind === PLACE_WINDOW && drag.kind === 'tab') await this.tabMove(drag.idList, place.id, null);
	}

	// ------------------------------------------------------------------------ the side

	sideFoldedSet(idList) {
		this.sideFoldedIdList = idList;
	}

	sideWidthSet(width) {
		this.sideWidth = width;
	}

	sideRenameAsk(id) {
		this.sideRenameId = id;
	}
}
