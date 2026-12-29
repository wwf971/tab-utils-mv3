import { useState } from 'react';
import { observer } from 'mobx-react-lite';
import { RefreshCw } from 'lucide-react';
import { Alert, Box, Card, CardActionArea, CardContent, CircularProgress, IconButton, Snackbar, Tooltip, Typography } from '@wwf971/react-comp-misc/mui/material.js';
import { ActionButton, SearchField, Section } from '@wwf971/react-comp-misc/mui';
import { DeskBar, DeskBarDivider, DeskBarSpace, DeskBarTitle, DeskShell, DeskSide, deskDropPropsGet } from '@wwf971/react-comp-misc/mui/desk';
import { PointMenu } from '@wwf971/react-comp-misc/mui/MenuBar.jsx';
import { PageModeSwitch, editModeListOf } from '@wwf971/react-comp-misc/mui/PageModeSwitch.jsx';
import { TreeView } from '@wwf971/react-comp-misc/mui/TreeView.jsx';
import {
	PLACE_BOOKMARKS, PLACE_SEARCH, PLACE_SNAPSHOTS, PLACE_TAG, PLACE_TAGS, PLACE_TRASH, PLACE_TREE, PLACE_WINDOW, PLACE_WINDOWS,
	indexAmongOf, placeRead, placeSideKeyOf, plural, sizeTextOf,
} from './console-format.js';
import { removeForGoodAsk, tagMenuOf, treeMenuOf, windowMenuOf } from './console-menu.js';
import { MENU_ICON, PLACE_ICON, PlaceHead, PlaceLead } from './console-parts.jsx';
import { BookmarksPlace, TreePlace } from './ConsoleBookmarks.jsx';
import { ConsoleDialog } from './ConsoleDialog.jsx';
import { SearchPlace, SearchState } from './ConsoleSearch.jsx';
import { SnapshotsPlace } from './ConsoleSnapshots.jsx';
import { TagPlace, TagsPlace, TrashPlace, WindowPlace, WindowsPlace } from './ConsoleWindows.jsx';
import { DIALOG_TAG, DIALOG_TREE } from './ConsoleStore.js';
import './Console.css';

// The console drawn (../../doc/README.md#the-console): a desk of the kit in the whole window.
//
//   ┌ [switcher] │ Tab Utils 2 windows · 6 tabs  [⌕ Search tabs, windows, bookmarks]  [View|Edit]      [account] ┐
//   ├ places ─────────┬ the place shown ──────────────────────────────────────────────────────────────────────┤
//   │ Overview        │ its head (stays while it scrolls): the way to it, its title, what is done to it       │
//   │ ▾ Windows     2 │ what it holds: a table, a tree of bookmarks, tiles of the overview                    │
//   │     Research  4 │                                                                                       │
//   │ ▸ Tags        1 │                                                                                       │
//   │ ▾ Bookmarks   2 │                                                                                       │
//   │ Snapshots     1 │                                                                                       │
//   │ Trash         1 │                                                                                       │
//   └─────────────────┴───────────────────────────────────────────────────────────────────────────────────────┘
//
// The left is the same things the places list, each once, in their order: a click enters, a window and
// a tree are dragged into order there and renamed in their rows (Edit), a tab dragged from a table is
// let go on a window to move it, on the trash to put it there. Every form is a dialog (ConsoleDialog).
// With Edit off nothing that changes is shown: no button, no drag, no name typed, menus that read only.

const EDIT_MODE_LIST = editModeListOf('Read your cloud: nothing is changed', 'Change things: rename, move, tag, put in the trash, remove');

// --------------------------------------------------------------------------- the bar

const ConsoleBar = observer(function ConsoleBar({ store, barLeading, barTrailing, isServed }) {
	const count = store.count;
	return (
		<DeskBar label="Tab Utils">
			{barLeading}
			{barLeading ? <DeskBarDivider /> : null}
			<DeskBarTitle title="Tab Utils" count={count ? `${plural(count.window, 'window')} · ${plural(count.tab, 'tab')}` : ''} />
			{isServed ? <SearchField className="desk-kit-find" fullWidth={false} value={store.searchText} onChange={store.searchTextSet} placeholder="Search tabs, windows, bookmarks" label="Search everything your cloud keeps by any part of a title or an address" /> : null}
			{isServed ? <PageModeSwitch value={store.isEditing ? 'edit' : 'view'} onChange={(mode) => store.editSwitch(mode === 'edit')} label="Read or change your cloud" modeList={EDIT_MODE_LIST} /> : null}
			{store.busy ? (
				<Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
					<CircularProgress size={14} />
					<Typography variant="caption" color="text.secondary" noWrap>{store.busy}…</Typography>
				</Box>
			) : null}
			<DeskBarSpace />
			{isServed ? (
				<Tooltip title="Read your cloud again (what the extension changed meanwhile)">
					<IconButton size="small" aria-label="Read your cloud again" onClick={() => void store.load({ isQuiet: true })}>
						{store.status === 'loading' ? <CircularProgress size={14} /> : <RefreshCw size={15} />}
					</IconButton>
				</Tooltip>
			) : null}
			{barTrailing}
		</DeskBar>
	);
});

// -------------------------------------------------------------------------- the side

const SIDE_ICON_OF = (item) => {
	const Icon = PLACE_ICON[item.kind] ?? PLACE_ICON.overview;
	return <Icon size={14} aria-hidden="true" />;
};

const ConsoleSide = observer(function ConsoleSide({ store }) {
	const [menu, menuSet] = useState(null);
	const isWritable = store.isEditing && !store.busy;
	// worked out here, in the render of the observer: what a row takes while a row of a table is dragged
	const itemList = store.sideItemList.map((item) => (item.kind === PLACE_WINDOW || item.kind === PLACE_TRASH ? {
		...item,
		dropProps: deskDropPropsGet({
			isActive: Boolean(store.drag),
			isOver: store.dropOverId === item.id,
			isTaken: () => store.dropIsTaken(item.id),
			onOver: () => store.dropOverSet(item.id),
			onLeave: () => { if (store.dropOverId === item.id) store.dropOverSet(''); },
			onDrop: () => store.dropOn(item.id),
		}),
	} : item));
	const menuOf = (item) => {
		if (!item) {
			if (!store.isEditing) return [];
			return [
				{ id: 'tag', label: 'New tag…', Icon: MENU_ICON.tag, act: () => store.dialogOpen({ kind: DIALOG_TAG, tag: null }) },
				{ id: 'tree', label: 'New bookmark tree…', Icon: MENU_ICON.bookmark, act: () => store.dialogOpen({ kind: DIALOG_TREE }) },
			];
		}
		if (item.kind === PLACE_WINDOW) return windowMenuOf(store, item.thing, { renameAsk: () => store.sideRenameAsk(item.id) });
		if (item.kind === PLACE_TAG) return tagMenuOf(store, item.thing);
		if (item.kind === PLACE_TREE) return treeMenuOf(store, item.thing, { renameAsk: () => store.sideRenameAsk(item.id) });
		if (item.kind === PLACE_TAGS && store.isEditing) return [{ id: 'tag', label: 'New tag…', Icon: MENU_ICON.tag, act: () => store.dialogOpen({ kind: DIALOG_TAG, tag: null }) }];
		if (item.kind === PLACE_BOOKMARKS && store.isEditing) return [{ id: 'tree', label: 'New bookmark tree…', Icon: MENU_ICON.bookmark, act: () => store.dialogOpen({ kind: DIALOG_TREE }) }];
		if (item.kind === PLACE_TRASH && store.isEditing && store.trash.status === 'ready' && (store.trash.windowList.length || store.trash.tabList.length)) {
			return [{ id: 'empty', label: 'Empty the trash…', Icon: MENU_ICON.remove, act: () => removeForGoodAsk(store, { windowIdList: store.trash.windowList.map((one) => one.windowId), tabIdList: store.trash.tabList.map((one) => one.tabId) }, { title: 'Empty the trash?' }) }];
		}
		return [];
	};
	const go = (item) => { const place = placeRead(item.id); store.placeGo(place.kind, place.id); };
	// every row has its menu, Open first where it has none of its own (so every row keeps its ⋯ and its count
	// in one place)
	const menuOfRow = (item) => {
		const entryList = menuOf(item);
		if (!item || entryList.some((one) => one.id === 'open')) return entryList;
		const open = { id: 'open', label: 'Open', Icon: MENU_ICON.open, act: () => go(item) };
		return entryList.length ? [open, { kind: 'divider' }, ...entryList] : [open];
	};
	// a window among the windows, a tree among the trees: their index among the others
	const move = (item, where) => {
		const siblingIdList = itemList.filter((one) => one.parentId === where.parentId).map((one) => one.id);
		const index = indexAmongOf(siblingIdList, item.id, where);
		if (item.kind === PLACE_WINDOW) void store.windowMove([item.thing.windowId], index);
		else if (item.kind === PLACE_TREE) void store.treeMove([item.thing.treeId], index);
	};
	return (
		<DeskSide label="The places of your cloud">
			<TreeView label="The places of your cloud" itemList={itemList} selectedId={placeSideKeyOf(store.place)}
				onOpen={go} onFolderOpen={go}
				foldedIdList={store.sideFoldedIdList} onFoldedChange={store.sideFoldedSet}
				iconOf={SIDE_ICON_OF} textOf={(item) => item.text}
				onMenu={(item, point) => { const itemListOf = menuOfRow(item); if (itemListOf.length) menuSet({ itemList: itemListOf, point }); }}
				hasMenuOf={(item) => menuOfRow(item).length > 0}
				onRename={isWritable ? (item, name) => void (item.kind === PLACE_WINDOW ? store.windowRename(item.thing.windowId, name) : store.treeRename(item.thing.treeId, name)) : undefined}
				canRename={(item) => item.kind === PLACE_WINDOW || item.kind === PLACE_TREE}
				renameAskId={store.sideRenameId} onRenameEnd={() => store.sideRenameAsk(null)}
				onMove={isWritable ? move : undefined}
				canDrag={(item) => item.kind === PLACE_WINDOW || item.kind === PLACE_TREE}
				canDrop={(item, where) => (item.kind === PLACE_WINDOW && where.parentId === PLACE_WINDOWS) || (item.kind === PLACE_TREE && where.parentId === PLACE_BOOKMARKS)}
				dropPropsOf={(item) => item.dropProps ?? null}
				sx={{ flex: '1 0 auto' }} />
			<PointMenu at={menu?.point ?? null} itemList={menu?.itemList ?? []} onClose={() => menuSet(null)} />
		</DeskSide>
	);
});

// ---------------------------------------------------------------------- the overview

const OverviewPlace = observer(function OverviewPlace({ store }) {
	const count = store.count ?? {};
	const trashCount = Number(count.windowTrashed ?? 0) + Number(count.tabTrashed ?? 0);
	const index = store.indexState;
	const cardList = [
		{ kind: PLACE_WINDOWS, title: 'Windows', main: plural(count.window ?? 0, 'window'), sub: `${plural(count.tab ?? 0, 'tab')} in them` },
		{ kind: PLACE_TAGS, title: 'Tags', main: plural(count.tag ?? 0, 'tag'), sub: 'marking tabs across windows' },
		{ kind: PLACE_BOOKMARKS, title: 'Bookmarks', main: plural(count.tree ?? 0, 'tree'), sub: `${plural(count.node ?? 0, 'folder or bookmark', 'folders and bookmarks')}` },
		{ kind: PLACE_SNAPSHOTS, title: 'Snapshots', main: plural(count.snapshot ?? 0, 'snapshot'), sub: `${sizeTextOf(count.snapshotByte ?? 0)} kept` },
		{ kind: PLACE_TRASH, title: 'Trash', main: trashCount ? plural(trashCount, 'thing') : 'Empty', sub: trashCount ? `${plural(count.windowTrashed ?? 0, 'window')}, ${plural(count.tabTrashed ?? 0, 'tab')}` : 'nothing put in the trash' },
	];
	const searchRefusal = index.isThere ? null : { state: 'off', text: 'Search is off for your cloud. Turning it on makes a search index for your account and fills it with your windows, tabs, tags and bookmarks; after that, everything you keep is found by any part of its title or address.' };
	return (
		<>
			<PlaceHead icon={PLACE_ICON.overview} title="Your tab cloud" sub="What the extension Tab Utils keeps for your account, away from the browser" />
			<PlaceLead>Windows of tabs sent from a browser (and brought back), tags on tabs, bookmark trees, and snapshots of the whole browser kept as backups. A card opens its place; the places are at the left too.</PlaceLead>
			<div className="desk-kit-card-grid">
				{cardList.map((card) => {
					const Icon = PLACE_ICON[card.kind];
					return (
						<Card key={card.kind} variant="outlined">
							<CardActionArea onClick={() => store.placeGo(card.kind)}>
								<CardContent>
									<Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5, color: 'text.secondary' }}>
										<Icon size={16} aria-hidden="true" />
										<Typography variant="subtitle2" color="text.secondary">{card.title}</Typography>
									</Box>
									<Typography variant="h6" className="tab-utils-num">{card.main}</Typography>
									<Typography variant="body2" color="text.secondary" className="tab-utils-num">{card.sub}</Typography>
								</CardContent>
							</CardActionArea>
						</Card>
					);
				})}
			</div>
			<Section title="Search" titleAction={index.isThere ? <Typography variant="body2" color={index.isReady ? 'success.main' : 'warning.main'}>{index.isReady ? 'on' : 'not answering now'}</Typography> : <Typography variant="body2" color="text.secondary">off</Typography>}
				action={index.isThere && store.isEditing ? (
					<Tooltip title="Fill the search index again from what your cloud keeps: after it was lost, or away for long">
						<span><ActionButton variant="outlined" icon={<RefreshCw size={14} />} disabled={Boolean(store.busy)} disabledWhy={store.writeWhy} onClick={() => void store.indexRebuild()}>Make the index again</ActionButton></span>
					</Tooltip>
				) : null}>
				{index.isThere ? (
					<Typography variant="body2" color="text.secondary">
						Everything your cloud keeps but snapshots is found by any part of its title or address: type in the search field at the top. {index.isReady ? '' : `The search index of your account does not answer now${index.message ? ` (${index.message})` : ''}; your windows, tabs and bookmarks are all still here.`}
					</Typography>
				) : <SearchState store={store} refusal={searchRefusal} />}
				{index.isThere && store.searchOn.status === 'running' ? <SearchState store={store} refusal={null} /> : null}
			</Section>
		</>
	);
});

// ------------------------------------------------------------------------ the frame

const PLACE_BY_KIND = {
	[PLACE_WINDOWS]: WindowsPlace,
	[PLACE_WINDOW]: WindowPlace,
	[PLACE_TRASH]: TrashPlace,
	[PLACE_TAGS]: TagsPlace,
	[PLACE_TAG]: TagPlace,
	[PLACE_BOOKMARKS]: BookmarksPlace,
	[PLACE_TREE]: TreePlace,
	[PLACE_SNAPSHOTS]: SnapshotsPlace,
	[PLACE_SEARCH]: SearchPlace,
};

const ConsoleNotice = observer(function ConsoleNotice({ store }) {
	const { notice } = store;
	return (
		<Snackbar key={notice.key} open={notice.isOpen && Boolean(notice.text)} autoHideDuration={notice.isError ? 9000 : 4000} onClose={(event, reason) => { if (reason !== 'clickaway') store.noticeClear(); }} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
			<Alert severity={notice.isError ? 'warning' : 'success'} variant={notice.isError ? 'filled' : 'standard'} onClose={store.noticeClear} sx={{ maxWidth: 640, boxShadow: 3 }}>{notice.text}</Alert>
		</Snackbar>
	);
});

// access: what stands in the place of the cloud while there is none to show (why, what to do)
export const ConsoleView = observer(function ConsoleView({ store, access = null, device, barLeading = null, barTrailing = null }) {
	const Place = PLACE_BY_KIND[store.place.kind] ?? OverviewPlace;
	const isServed = !access;
	return (
		<DeskShell className="tab-utils-console" device={device} lang="en"
			bar={<ConsoleBar store={store} barLeading={barLeading} barTrailing={barTrailing} isServed={isServed} />}
			side={isServed ? <ConsoleSide store={store} /> : null}
			sideWidth={store.sideWidth} onSideWidthChange={store.sideWidthSet}
			after={(
				<>
					<ConsoleDialog store={store} />
					<ConsoleNotice store={store} />
				</>
			)}>
			{access ?? <Place store={store} />}
		</DeskShell>
	);
});

// what stands where the cloud would be: a title, what it means, what can be done
export function ConsoleAccess({ title, says, isError = false, children }) {
	return (
		<Box sx={{ maxWidth: 560, mx: 'auto', mt: 10, textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1.5 }}>
			<PLACE_ICON.windows size={28} aria-hidden="true" style={{ opacity: 0.4 }} />
			<Typography variant="h6" color={isError ? 'error' : 'text.primary'}>{title}</Typography>
			{says ? <Typography variant="body2" color="text.secondary">{says}</Typography> : null}
			{children}
		</Box>
	);
}
