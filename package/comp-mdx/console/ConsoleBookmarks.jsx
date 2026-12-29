import { useState } from 'react';
import { observer } from 'mobx-react-lite';
import { FolderPlus, Plus, X } from 'lucide-react';
import { Alert, Box, Button, CircularProgress, Typography } from '@wwf971/react-comp-misc/mui/material.js';
import { ActionButton, Empty } from '@wwf971/react-comp-misc/mui';
import { DeskPath } from '@wwf971/react-comp-misc/mui/desk';
import { PointMenu } from '@wwf971/react-comp-misc/mui/MenuBar.jsx';
import { TreeView } from '@wwf971/react-comp-misc/mui/TreeView.jsx';
import { PLACE_BOOKMARKS, bookmarkMoveOf, hostOf, plural, urlIsOpenable } from './console-format.js';
import { nodeMakeEntryList, nodeMenuOf, treeMenuOf, treeRemoveAsk } from './console-menu.js';
import { PLACE_ICON, PlaceHead, PlaceLead, urlOpen } from './console-parts.jsx';
import { DIALOG_NODE, DIALOG_RENAME, DIALOG_TREE } from './ConsoleStore.js';
import { KIND_TREE, NODE_BOOKMARK, NODE_FOLDER, NODE_SEPARATOR } from './tab-utils-api.js';

// The bookmark trees (../../doc/README.md#bookmarks). The place Bookmarks shows every tree as one tree
// of rows, each tree a folder at its top: a folder or a bookmark is dragged into another folder, of
// its tree or of another one, and the trees among themselves. The place of one tree shows it alone.
// A bookmark clicked opens its address; with Edit on, names are typed in their rows (F2, or Rename of
// the menu), and the menu of a row (its ⋯, or a right click) makes, edits and removes.

const ICON_OF_KIND = { [KIND_TREE]: PLACE_ICON.tree, [NODE_FOLDER]: PLACE_ICON.folder, [NODE_BOOKMARK]: PLACE_ICON.bookmark, [NODE_SEPARATOR]: PLACE_ICON.separator };

// the trees as rows, dragged, renamed in place, each with its menu
const BookmarkTree = observer(function BookmarkTree({ store, treeId = '' }) {
	const [menu, menuSet] = useState(null);
	const itemList = store.bookmarkItemListOf(treeId);
	const isEditing = store.isEditing && !store.busy;
	const tree = treeId ? store.treeById[treeId] : null;
	const menuOf = (item) => {
		if (!item) {
			if (!store.isEditing) return [];
			return tree ? nodeMakeEntryList(store, tree.treeId, tree.rootId, tree.name) : [{ id: 'tree', label: 'New bookmark tree…', act: () => store.dialogOpen({ kind: DIALOG_TREE }) }];
		}
		if (item.kind === KIND_TREE) return treeMenuOf(store, item.tree, { renameAsk: () => store.bookmarkRenameAsk(item.id) });
		return nodeMenuOf(store, item.treeId, item.node, { renameAsk: () => store.bookmarkRenameAsk(item.id) });
	};
	const rename = (item, name) => {
		const text = String(name ?? '').trim();
		if (item.kind === KIND_TREE) { if (text && text !== item.tree.name) void store.treeRename(item.treeId, text); return; }
		if (text !== (item.node.title ?? '')) void store.nodeSet(item.treeId, item.node.nodeId, { title: text });
	};
	return (
		<>
			<Box className="tab-utils-tree-box">
				<TreeView label={tree ? `The folders and bookmarks of ${tree.name}` : 'Every bookmark tree, its folders and bookmarks'}
					itemList={itemList} selectedId={null} isSearchable searchPlaceholder="Find a bookmark by its name" isHeadSticky
					empty={tree ? (store.isEditing ? 'This tree is empty: a right click here makes a folder or a bookmark.' : 'This tree is empty.') : 'No bookmark tree yet.'}
					foldedIdList={store.bookmarkFoldedIdList} onFoldedChange={store.bookmarkFoldedSet}
					iconOf={(item) => { const Icon = ICON_OF_KIND[item.kind] ?? PLACE_ICON.bookmark; return <Icon size={14} aria-hidden="true" />; }}
					textOf={(item) => (item.kind === KIND_TREE ? plural(item.tree.nodeCount ?? 0, 'item') : item.kind === NODE_BOOKMARK && item.node.title ? hostOf(item.node.url) : '')}
					titleOf={(item) => (item.kind === NODE_BOOKMARK ? `${item.node.title || ''}\n${item.node.url}` : item.name)}
					isDimmedOf={(item) => item.kind === NODE_SEPARATOR || (item.kind === NODE_BOOKMARK && !urlIsOpenable(item.node.url))}
					onOpen={(item) => { if (item.kind === NODE_BOOKMARK) urlOpen(store, item.node.url); }}
					onMenu={(item, point) => { const itemListOf = menuOf(item); if (itemListOf.length) menuSet({ itemList: itemListOf, point }); }}
					hasMenuOf={(item) => menuOf(item).length > 0}
					onRename={isEditing ? rename : undefined} canRename={(item) => item.kind === KIND_TREE || item.kind === NODE_FOLDER || item.kind === NODE_BOOKMARK}
					renameAskId={store.bookmarkRenameId} onRenameEnd={() => store.bookmarkRenameAsk(null)}
					onMove={isEditing ? (item, where) => void store.bookmarkMove(bookmarkMoveOf(itemList, item, where, { treeById: store.treeById, treeIdAlone: treeId })) : undefined}
					canDrop={(item, where) => bookmarkMoveOf(itemList, item, where, { treeById: store.treeById, treeIdAlone: treeId }) !== null}
					sx={{ flex: '1 0 auto' }} />
			</Box>
			<PointMenu at={menu?.point ?? null} itemList={menu?.itemList ?? []} onClose={() => menuSet(null)} />
		</>
	);
});

const TreeReadState = observer(function TreeReadState({ store, treeIdList }) {
	const stateList = treeIdList.map((treeId) => store.nodeStateByTreeId[treeId]).filter(Boolean);
	const failed = stateList.find((state) => state.status === 'error');
	if (failed) return <Alert severity="warning" sx={{ mb: 1.5 }}>The bookmarks were not read: {failed.message}</Alert>;
	if (treeIdList.length && !store.treeIsRead(treeIdList) && stateList.every((state) => !state.nodeList?.length)) {
		return <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', py: 2 }}><CircularProgress size={16} /><Typography variant="body2" color="text.secondary">Reading the bookmarks…</Typography></Box>;
	}
	return null;
});

export const BookmarksPlace = observer(function BookmarksPlace({ store }) {
	const nodeCount = store.treeList.reduce((sum, tree) => sum + Number(tree.nodeCount ?? 0), 0);
	return (
		<>
			<PlaceHead icon={PLACE_ICON.bookmarks} title="Bookmarks" sub={`${plural(store.treeList.length, 'tree')} with ${plural(nodeCount, 'folder or bookmark', 'folders and bookmarks')}`}
				action={store.isEditing ? <ActionButton variant="contained" icon={<Plus size={14} />} disabled={Boolean(store.busy)} disabledWhy={store.writeWhy} onClick={() => store.dialogOpen({ kind: DIALOG_TREE })}>New tree…</ActionButton> : null} />
			<PlaceLead>Each tree is a set of bookmarks of its own (those of a browser, of a project), with its folders. A bookmark clicked opens its address. {store.isEditing ? 'Drag a folder or a bookmark into another folder, of this tree or of another one; a right click shows what can be made or changed.' : 'Turn Edit on to make, rename, move and remove.'}</PlaceLead>
			<TreeReadState store={store} treeIdList={store.treeList.map((tree) => tree.treeId)} />
			{store.treeList.length === 0 ? <Empty>No bookmark tree yet.{store.isEditing ? ' New tree… makes the first; the extension sends the bookmarks of a browser into one.' : ''}</Empty> : <BookmarkTree store={store} />}
		</>
	);
});

export const TreePlace = observer(function TreePlace({ store }) {
	const [menu, menuSet] = useState(null);
	const tree = store.treeShown;
	if (!tree) {
		return (
			<>
				<PlaceHead icon={PLACE_ICON.tree} title="No such tree" />
				<Empty>It is not in your cloud (any more). <Button size="small" onClick={() => store.placeGo(PLACE_BOOKMARKS)}>Show the bookmarks</Button></Empty>
			</>
		);
	}
	const menuList = treeMenuOf(store, tree, { isOpenShown: false });
	return (
		<>
			<PlaceHead icon={PLACE_ICON.tree} title={tree.name}
				path={<DeskPath stepList={[{ path: PLACE_BOOKMARKS, label: 'Bookmarks' }, { path: tree.treeId, label: tree.name }]} onGo={(path) => { if (path === PLACE_BOOKMARKS) store.placeGo(PLACE_BOOKMARKS); }} label="Where this tree is" />}
				sub={plural(tree.nodeCount ?? 0, 'folder or bookmark', 'folders and bookmarks')}
				onTitleContextMenu={(event) => { event.preventDefault(); if (menuList.length) menuSet({ point: { x: event.clientX, y: event.clientY } }); }}
				action={store.isEditing ? (
					<>
						<ActionButton variant="outlined" icon={<FolderPlus size={14} />} disabled={Boolean(store.busy)} disabledWhy={store.writeWhy} onClick={() => store.dialogOpen({ kind: DIALOG_NODE, treeId: tree.treeId, parentId: tree.rootId, parentName: tree.name, nodeKind: NODE_FOLDER })}>New folder…</ActionButton>
						<ActionButton variant="outlined" icon={<Plus size={14} />} disabled={Boolean(store.busy)} disabledWhy={store.writeWhy} onClick={() => store.dialogOpen({ kind: DIALOG_NODE, treeId: tree.treeId, parentId: tree.rootId, parentName: tree.name, nodeKind: NODE_BOOKMARK })}>New bookmark…</ActionButton>
						<ActionButton variant="outlined" disabled={Boolean(store.busy)} disabledWhy={store.writeWhy} onClick={() => store.dialogOpen({ kind: DIALOG_RENAME, what: 'tree', id: tree.treeId, name: tree.name })}>Rename…</ActionButton>
						<ActionButton variant="outlined" color="error" icon={<X size={14} />} disabled={Boolean(store.busy)} disabledWhy={store.writeWhy} onClick={() => treeRemoveAsk(store, tree)}>Remove…</ActionButton>
					</>
				) : null} />
			<PlaceLead>A bookmark clicked opens its address. {store.isEditing ? 'Drag to put folders and bookmarks in order or into a folder; to move one into another tree, drag it in Bookmarks, where every tree is shown.' : ''}</PlaceLead>
			<TreeReadState store={store} treeIdList={[tree.treeId]} />
			<BookmarkTree store={store} treeId={tree.treeId} />
			<PointMenu at={menu?.point ?? null} itemList={menuList} onClose={() => menuSet(null)} />
		</>
	);
});
