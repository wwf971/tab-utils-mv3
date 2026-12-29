import { PLACE_TAG, PLACE_TREE, PLACE_WINDOW, plural } from './console-format.js';
import { NODE_BOOKMARK, NODE_FOLDER } from './tab-utils-api.js';
import {
	DIALOG_CONFIRM, DIALOG_NODE, DIALOG_RENAME, DIALOG_SNAPSHOT_LABEL, DIALOG_TAB_EDIT, DIALOG_TAB_MOVE, DIALOG_TAB_TAGS, DIALOG_TAG,
} from './ConsoleStore.js';
import { MENU_ICON, textCopy, urlOpen } from './console-parts.jsx';

// The menu of each thing of the console, wherever it is shown (a row of the side, of a table, of the
// trees, the ⋯ of a title): the entries of PointMenu of the kit ({ id, label, Icon, act } and lines).
// **A thing keeps its menu with Edit off**: then it holds what reads (open it, copy its address, look at
// what it holds); with Edit on, also what changes it. A thing with nothing to read has none then ([]).

const LINE = { kind: 'divider' };

// the entries, the lines between groups only where both groups hold something
function entryListJoin(...groupList) {
	const out = [];
	for (const group of groupList) {
		const held = group.filter(Boolean);
		if (!held.length) continue;
		if (out.length) out.push(LINE);
		out.push(...held);
	}
	return out;
}

// where a name is typed when Rename is chosen: the caller's own field (a row of a tree), else a dialog
export function windowMenuOf(store, window, { isOpenShown = true, renameAsk } = {}) {
	const isEditing = store.isEditing;
	return entryListJoin(
		[isOpenShown ? { id: 'open', label: 'Open', Icon: MENU_ICON.open, act: () => store.placeGo(PLACE_WINDOW, window.windowId) } : null],
		isEditing ? [
			{ id: 'rename', label: renameAsk ? 'Rename' : 'Rename…', Icon: MENU_ICON.rename, act: () => (renameAsk ? renameAsk() : store.dialogOpen({ kind: DIALOG_RENAME, what: 'window', id: window.windowId, name: window.title })) },
			{ id: 'trash', label: 'Put in the trash', Icon: MENU_ICON.trash, act: () => void store.trashPut({ windowIdList: [window.windowId] }) },
		] : [],
	);
}

export function tabMenuOf(store, tab) {
	const isEditing = store.isEditing;
	return entryListJoin(
		[
			{ id: 'open', label: 'Open in a new tab', Icon: MENU_ICON.openTab, act: () => urlOpen(store, tab.url) },
			{ id: 'copy', label: 'Copy the address', Icon: MENU_ICON.copy, act: () => textCopy(store, tab.url) },
			tab.windowId && store.place.kind !== PLACE_WINDOW ? { id: 'window', label: 'Show its window', Icon: MENU_ICON.open, act: () => store.placeGo(PLACE_WINDOW, tab.windowId) } : null,
		],
		isEditing ? [
			{ id: 'edit', label: 'Edit…', Icon: MENU_ICON.rename, act: () => store.dialogOpen({ kind: DIALOG_TAB_EDIT, tab }) },
			{ id: 'tags', label: 'Tags…', Icon: MENU_ICON.tags, act: () => store.dialogOpen({ kind: DIALOG_TAB_TAGS, tabIdList: [tab.tabId], tagIdHeldList: tab.tagIdList ?? [] }) },
			store.windowList.length > 1 ? { id: 'move', label: 'Move to another window…', Icon: MENU_ICON.move, act: () => store.dialogOpen({ kind: DIALOG_TAB_MOVE, tabIdList: [tab.tabId], fromWindowId: tab.windowId }) } : null,
		] : [],
		isEditing ? [{ id: 'trash', label: 'Put in the trash', Icon: MENU_ICON.trash, act: () => void store.trashPut({ tabIdList: [tab.tabId] }) }] : [],
	);
}

export function tagMenuOf(store, tag, { isOpenShown = true } = {}) {
	const isEditing = store.isEditing;
	return entryListJoin(
		[isOpenShown ? { id: 'open', label: 'Show its tabs', Icon: MENU_ICON.open, act: () => store.placeGo(PLACE_TAG, tag.tagId) } : null],
		isEditing ? [
			{ id: 'edit', label: 'Rename or recolor…', Icon: MENU_ICON.rename, act: () => store.dialogOpen({ kind: DIALOG_TAG, tag }) },
			{ id: 'remove', label: 'Remove…', Icon: MENU_ICON.remove, act: () => tagRemoveAsk(store, tag) },
		] : [],
	);
}

export function tagRemoveAsk(store, tag) {
	const count = store.tagTabCountById[tag.tagId];
	store.dialogOpen({
		kind: DIALOG_CONFIRM, title: `Remove the tag ${tag.name}?`, actionLabel: 'Remove',
		lead: `The tag is taken off ${count === undefined ? 'every tab that has it' : plural(count, 'tab')}; the tabs themselves stay.`,
		act: () => store.tagRemove(tag.tagId),
	});
}

export function treeMenuOf(store, tree, { isOpenShown = true, renameAsk } = {}) {
	const isEditing = store.isEditing;
	return entryListJoin(
		[isOpenShown ? { id: 'open', label: 'Open', Icon: MENU_ICON.open, act: () => store.placeGo(PLACE_TREE, tree.treeId) } : null],
		isEditing ? nodeMakeEntryList(store, tree.treeId, tree.rootId, tree.name) : [],
		isEditing ? [{ id: 'rename', label: renameAsk ? 'Rename' : 'Rename…', Icon: MENU_ICON.rename, act: () => (renameAsk ? renameAsk() : store.dialogOpen({ kind: DIALOG_RENAME, what: 'tree', id: tree.treeId, name: tree.name })) }] : [],
		isEditing ? [{ id: 'remove', label: 'Remove…', Icon: MENU_ICON.remove, act: () => treeRemoveAsk(store, tree) }] : [],
	);
}

export function treeRemoveAsk(store, tree) {
	store.dialogOpen({
		kind: DIALOG_CONFIRM, title: `Remove the tree ${tree.name}?`, actionLabel: 'Remove for good',
		lead: `It is removed with ${plural(tree.nodeCount ?? 0, 'folder and bookmark', 'folders and bookmarks')} it holds. Bookmarks have no trash: this cannot be undone.`,
		act: () => store.treeRemove(tree.treeId),
	});
}

// what is made in a folder: a folder, a bookmark
export function nodeMakeEntryList(store, treeId, parentId, parentName) {
	return [
		{ id: 'folder', label: 'New folder…', Icon: MENU_ICON.folder, act: () => store.dialogOpen({ kind: DIALOG_NODE, treeId, parentId, parentName, nodeKind: NODE_FOLDER }) },
		{ id: 'bookmark', label: 'New bookmark…', Icon: MENU_ICON.bookmark, act: () => store.dialogOpen({ kind: DIALOG_NODE, treeId, parentId, parentName, nodeKind: NODE_BOOKMARK }) },
	];
}

// a folder, a bookmark or a line of a tree
export function nodeMenuOf(store, treeId, node, { renameAsk } = {}) {
	const isEditing = store.isEditing;
	const isBookmark = node.kind === NODE_BOOKMARK;
	const isFolder = node.kind === NODE_FOLDER;
	return entryListJoin(
		isBookmark ? [
			{ id: 'open', label: 'Open in a new tab', Icon: MENU_ICON.openTab, act: () => urlOpen(store, node.url) },
			{ id: 'copy', label: 'Copy the address', Icon: MENU_ICON.copy, act: () => textCopy(store, node.url) },
		] : [],
		isEditing && isFolder ? nodeMakeEntryList(store, treeId, node.nodeId, node.title || 'the folder') : [],
		isEditing && (isFolder || isBookmark) ? [
			isFolder && renameAsk ? { id: 'rename', label: 'Rename', Icon: MENU_ICON.rename, act: renameAsk } : null,
			isBookmark || !renameAsk ? { id: 'edit', label: isBookmark ? 'Edit…' : 'Rename…', Icon: MENU_ICON.rename, act: () => store.dialogOpen({ kind: DIALOG_NODE, treeId, node, nodeKind: node.kind }) } : null,
		] : [],
		isEditing ? [{ id: 'remove', label: 'Remove…', Icon: MENU_ICON.remove, act: () => nodeRemoveAsk(store, treeId, node) }] : [],
	);
}

export function nodeRemoveAsk(store, treeId, node) {
	const what = node.kind === NODE_FOLDER ? `the folder ${node.title || ''}` : node.kind === NODE_BOOKMARK ? `the bookmark ${node.title || node.url}` : 'the line';
	store.dialogOpen({
		kind: DIALOG_CONFIRM, title: `Remove ${what}?`, actionLabel: 'Remove for good',
		lead: node.kind === NODE_FOLDER ? 'Everything the folder holds is removed with it. Bookmarks have no trash: this cannot be undone.' : 'Bookmarks have no trash: this cannot be undone.',
		act: () => store.nodeRemove(treeId, [node.nodeId]),
	});
}

export function snapshotMenuOf(store, snapshot) {
	const isEditing = store.isEditing;
	return entryListJoin(
		[
			{ id: 'view', label: 'What it holds…', Icon: MENU_ICON.view, act: () => void store.snapshotView(snapshot) },
			{ id: 'download', label: 'Download', Icon: MENU_ICON.download, act: () => void store.snapshotDownload(snapshot) },
		],
		isEditing ? [
			{ id: 'label', label: 'Relabel…', Icon: MENU_ICON.rename, act: () => store.dialogOpen({ kind: DIALOG_SNAPSHOT_LABEL, snapshot }) },
			// a state, shown as one: ticked while it is pinned, chosen again to unpin it
			{ id: 'pin', label: 'Pinned (never removed to make room)', isChecked: Boolean(snapshot.isPinned), act: () => void store.snapshotSet(snapshot.snapshotId, { isPinned: !snapshot.isPinned }) },
		] : [],
		isEditing ? [{
			id: 'remove', label: 'Remove…', Icon: MENU_ICON.remove, act: () => store.dialogOpen({
				kind: DIALOG_CONFIRM, title: 'Remove this snapshot?', actionLabel: 'Remove for good',
				lead: 'The backup kept here is removed; the browser keeps its own copy if it still has one.', act: () => store.snapshotRemove([snapshot.snapshotId]),
			}),
		}] : [],
	);
}

// a window or a tab in the trash
export function trashMenuOf(store, { window = null, tab = null }) {
	const isEditing = store.isEditing;
	const what = window ? { windowIdList: [window.windowId] } : { tabIdList: [tab.tabId] };
	return entryListJoin(
		tab ? [
			{ id: 'open', label: 'Open in a new tab', Icon: MENU_ICON.openTab, act: () => urlOpen(store, tab.url) },
			{ id: 'copy', label: 'Copy the address', Icon: MENU_ICON.copy, act: () => textCopy(store, tab.url) },
		] : [],
		isEditing ? [{ id: 'restore', label: 'Restore', Icon: MENU_ICON.restore, act: () => void store.restore(what) }] : [],
		isEditing ? [{ id: 'remove', label: 'Remove for good…', Icon: MENU_ICON.remove, act: () => removeForGoodAsk(store, what) }] : [],
	);
}

export function removeForGoodAsk(store, { windowIdList = [], tabIdList = [] }, { title } = {}) {
	const tabCountOfWindow = windowIdList.reduce((sum, windowId) => sum + Number(store.trash.windowList.find((one) => one.windowId === windowId)?.tabCount ?? 0), 0);
	const partList = [windowIdList.length ? `${plural(windowIdList.length, 'window')} (with ${plural(tabCountOfWindow, 'tab')})` : '', tabIdList.length ? plural(tabIdList.length, 'tab') : ''].filter(Boolean);
	store.dialogOpen({
		kind: DIALOG_CONFIRM, title: title ?? 'Remove for good?', actionLabel: 'Remove for good',
		lead: `${partList.join(' and ')} will be removed from your cloud for good. This cannot be undone.`,
		act: () => store.removeForGood({ windowIdList, tabIdList }),
	});
}
