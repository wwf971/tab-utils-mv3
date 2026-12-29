import { useState } from 'react';
import { observer } from 'mobx-react-lite';
import { Ellipsis, Globe, Pin, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { Alert, Box, Button, Chip, CircularProgress, IconButton, Tooltip, Typography } from '@wwf971/react-comp-misc/mui/material.js';
import { ActionButton, DataTable, Empty, RowActions, Section } from '@wwf971/react-comp-misc/mui';
import { DeskPath, DeskTable } from '@wwf971/react-comp-misc/mui/desk';
import { PointMenu } from '@wwf971/react-comp-misc/mui/MenuBar.jsx';
import { PLACE_TAG, PLACE_TAGS, PLACE_WINDOW, PLACE_WINDOWS, columnListFit, countTextOf, plural, timeTextOf } from './console-format.js';
import { removeForGoodAsk, tabMenuOf, tagMenuOf, tagRemoveAsk, trashMenuOf, windowMenuOf } from './console-menu.js';
import { ColorDot, PLACE_ICON, PlaceHead, PlaceLead, TagBadgeList, UrlText, pointUnder, urlOpen, useBoxWidth } from './console-parts.jsx';

// the room the frame of the table and its scrollbar take of the width of its box
const TABLE_FRAME = 18;
import { DIALOG_RENAME, DIALOG_TAG } from './ConsoleStore.js';

// The places of windows, tabs, the trash and tags (../../doc/README.md#the-console). A tab clicked opens
// its address in a new tab of the browser; a window or a tag clicked shows its tabs. Rows are put in
// order by dragging while Edit is on (the cloud keeps the order: the index sent), and a tab is dragged
// onto a window at the left to move it there, onto the trash to put it there.

const timeText = (ms) => timeTextOf(ms);

// the menu of a thing at a point: one at a time
function useMenu() {
	const [menu, menuSet] = useState(null);
	const open = (itemList, point) => { if (itemList.length) menuSet({ itemList, point }); };
	const node = <PointMenu at={menu?.point ?? null} itemList={menu?.itemList ?? []} onClose={() => menuSet(null)} />;
	return [open, node];
}

// the state of what a place reads: reading, or why it was not read
function ReadState({ state, what }) {
	if (state.status === 'error') return <Alert severity="warning" sx={{ mb: 1.5 }}>{what} {state.message}</Alert>;
	if (state.status === 'loading' && !state.list?.length) return <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', py: 2 }}><CircularProgress size={16} /><Typography variant="body2" color="text.secondary">Reading…</Typography></Box>;
	return null;
}

// --------------------------------------------------------------------- the windows

// each column's share of the width of the table, the least it is given, and which go first when it is narrow
const WINDOW_COLUMN_LIST = [
	{ id: 'title', label: 'Window', share: 4, min: 180 },
	{ id: 'tabs', label: 'Tabs', share: 1, min: 64 },
	{ id: 'groups', label: 'Groups', share: 3, min: 120, dropRank: 2 },
	{ id: 'made', label: 'Kept since', share: 2, min: 178, dropRank: 1 },
	{ id: 'changed', label: 'Changed', share: 2, min: 178, dropRank: 3 },
];

const WindowCell = observer(function WindowCell({ data, colId }) {
	const { row } = data ?? {};
	if (!row) return null;
	if (colId === 'title') return <span className="desk-kit-cell-name"><PLACE_ICON.window size={14} aria-hidden="true" /><span>{row.title || 'Window'}</span></span>;
	if (colId === 'tabs') return <span className="desk-kit-cell-muted tab-utils-num">{countTextOf(row.tabCount)}</span>;
	if (colId === 'groups') {
		return (
			<Box component="span" sx={{ display: 'inline-flex', gap: 1, overflow: 'hidden' }}>
				{(row.groupList ?? []).map((group) => <Box key={group.groupId} component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, whiteSpace: 'nowrap' }}><ColorDot color={group.color} />{group.title || group.color}</Box>)}
			</Box>
		);
	}
	if (colId === 'made') return <span className="desk-kit-cell-muted tab-utils-num">{timeText(row.timeCreateMs)}</span>;
	return <span className="desk-kit-cell-muted tab-utils-num">{timeText(row.timeChangeMs)}</span>;
});

export const WindowsPlace = observer(function WindowsPlace({ store }) {
	const [menuOpen, menuNode] = useMenu();
	const [boxWidth, boxSet] = useBoxWidth();
	const columnList = columnListFit(WINDOW_COLUMN_LIST, boxWidth - TABLE_FRAME);
	const count = store.count ?? {};
	return (
		<>
			<PlaceHead icon={PLACE_ICON.windows} title="Windows" sub={`${plural(count.window ?? store.windowList.length, 'window')} with ${plural(count.tab ?? 0, 'tab')}`} />
			<PlaceLead>Windows of tabs kept away from the browser: the extension sends a window here, and brings it back. {store.isEditing ? 'Drag a row to put the windows in your order.' : ''}</PlaceLead>
			<div ref={boxSet} />
			{store.windowList.length === 0 ? <Empty>No window is kept yet. Send one from the extension (its page Cloud).</Empty> : boxWidth === 0 ? null : (
				<DeskTable key={columnList.map((one) => one.id).join()} rowList={store.windowList} rowIdOf={(row) => row.windowId} columnList={columnList} cellComp={WindowCell} context={{ store }}
					isReorderAllowed={store.isEditing && !store.busy} isDragAllowed={store.isEditing && !store.busy}
					onRowClick={(windowId) => store.placeGo(PLACE_WINDOW, windowId)}
					onRowContextMenu={(windowId, point) => { const window = store.windowGet(windowId); if (window) menuOpen(windowMenuOf(store, window), point); }}
					onRowDragStart={(idList) => store.dragSet({ kind: 'window', idList })}
					onRowDragEnd={() => store.dragSet(null)}
					onRowReorder={(idList, index) => { void store.windowMove(idList, index); return { code: 0 }; }} />
			)}
			{menuNode}
		</>
	);
});

// ------------------------------------------------------------------------- the tabs

// the mark before the title of a tab: its icon as the browser had it (an address of the web), else a globe
function TabIcon({ tab }) {
	const [isBroken, brokenSet] = useState(false);
	if (tab.favIconUrl && /^https?:\/\//.test(tab.favIconUrl) && !isBroken) {
		return <img src={tab.favIconUrl} alt="" width={14} height={14} style={{ flex: 'none' }} referrerPolicy="no-referrer" onError={() => brokenSet(true)} />;
	}
	return <Globe size={14} aria-hidden="true" style={{ flex: 'none', opacity: 0.6 }} />;
}

const TabCell = observer(function TabCell({ data, colId }) {
	const { row, context } = data ?? {};
	if (!row) return null;
	const { store } = context;
	if (colId === 'title') {
		return (
			<span className="desk-kit-cell-name" title={row.note ? `${row.title}\n${row.note}` : row.title}>
				<TabIcon tab={row} />
				<span className="tab-utils-cell-text">{row.title || row.url}</span>
				{row.isPinned ? <Pin size={12} aria-label="pinned" style={{ flex: 'none', opacity: 0.6 }} /> : null}
			</span>
		);
	}
	if (colId === 'url') return <UrlText store={store} url={row.url} />;
	if (colId === 'tags') return <TagBadgeList store={store} tagIdList={row.tagIdList} />;
	if (colId === 'group') {
		const group = (store.windowGet(row.windowId)?.groupList ?? []).find((one) => one.groupId === row.groupId);
		return group ? <span className="desk-kit-cell-name"><ColorDot color={group.color} /><span>{group.title || group.color}</span></span> : null;
	}
	if (colId === 'window') return <span className="desk-kit-cell-muted">{store.windowGet(row.windowId)?.title ?? ''}</span>;
	return <span className="desk-kit-cell-muted tab-utils-num">{timeText(row.timeCreateMs)}</span>;
});

// each column's share of the width of the table, the least it is given, and which go first when it is narrow
const TAB_COLUMN_LIST = [
	{ id: 'title', label: 'Title', share: 4, min: 200 },
	{ id: 'url', label: 'Address', share: 3, min: 160 },
	{ id: 'tags', label: 'Tags', share: 2, min: 110, dropRank: 2 },
	{ id: 'group', label: 'Group', share: 1.5, min: 100, dropRank: 3 },
	{ id: 'added', label: 'Added', share: 2, min: 178, dropRank: 1 },
];

const TAG_TAB_COLUMN_LIST = [
	{ id: 'title', label: 'Title', share: 4, min: 200 },
	{ id: 'url', label: 'Address', share: 3, min: 160 },
	{ id: 'window', label: 'Window', share: 2, min: 120, dropRank: 2 },
	{ id: 'added', label: 'Added', share: 2, min: 178, dropRank: 1 },
];

// the tabs of a window, or of a tag: a click opens a tab. In a window they are put in order by dragging
// (Edit), and dragged onto another window or the trash at the left
const TabTable = observer(function TabTable({ store, tabList, windowId = '', columnShareList = TAB_COLUMN_LIST }) {
	const [menuOpen, menuNode] = useMenu();
	const [boxWidth, boxSet] = useBoxWidth();
	const columnList = columnListFit(columnShareList, boxWidth - TABLE_FRAME);
	const byId = new Map(tabList.map((tab) => [tab.tabId, tab]));
	const isWritable = store.isEditing && !store.busy;
	return (
		<>
			<div ref={boxSet} />
			{boxWidth === 0 ? null : <DeskTable key={columnList.map((one) => one.id).join()} rowList={tabList} rowIdOf={(row) => row.tabId} columnList={columnList} cellComp={TabCell} context={{ store }} rowCountMax={16}
				isReorderAllowed={isWritable && Boolean(windowId)} isDragAllowed={isWritable}
				onRowClick={(tabId) => { const tab = byId.get(tabId); if (tab) urlOpen(store, tab.url); }}
				onRowContextMenu={(tabId, point) => { const tab = byId.get(tabId); if (tab) menuOpen(tabMenuOf(store, tab), point); }}
				onRowDragStart={(idList) => store.dragSet({ kind: 'tab', idList, fromWindowId: windowId || byId.get(idList[0])?.windowId })}
				onRowDragEnd={() => store.dragSet(null)}
				onRowReorder={(idList, index) => { void store.tabMove(idList, windowId, index); return { code: 0 }; }} />}
			{menuNode}
		</>
	);
});

export const WindowPlace = observer(function WindowPlace({ store }) {
	const [menuOpen, menuNode] = useMenu();
	const window = store.windowShown;
	if (!window) {
		return (
			<>
				<PlaceHead icon={PLACE_ICON.window} title="No such window" />
				<Empty>It is not in your cloud (any more): put in the trash, or removed. <Button size="small" onClick={() => store.placeGo(PLACE_WINDOWS)}>Show the windows</Button></Empty>
			</>
		);
	}
	const state = store.tabsOfWindowGet(window.windowId);
	const groupCount = (window.groupList ?? []).length;
	const menuList = windowMenuOf(store, window, { isOpenShown: false });
	return (
		<>
			<PlaceHead icon={PLACE_ICON.window} title={window.title || 'Window'}
				path={<DeskPath stepList={[{ path: PLACE_WINDOWS, label: 'Windows' }, { path: window.windowId, label: window.title || 'Window' }]} onGo={(path) => { if (path === PLACE_WINDOWS) store.placeGo(PLACE_WINDOWS); }} label="Where this window is" />}
				sub={`${plural(window.tabCount ?? state.list.length, 'tab')}${groupCount ? `, ${plural(groupCount, 'group')}` : ''} · kept since ${timeText(window.timeCreateMs)}`}
				onTitleContextMenu={(event) => { event.preventDefault(); menuOpen(menuList, { x: event.clientX, y: event.clientY }); }}
				action={(
					<>
						{store.isEditing ? <ActionButton variant="outlined" disabled={Boolean(store.busy)} disabledWhy={store.writeWhy} onClick={() => store.dialogOpen({ kind: DIALOG_RENAME, what: 'window', id: window.windowId, name: window.title })}>Rename…</ActionButton> : null}
						{store.isEditing ? <ActionButton variant="outlined" icon={<Trash2 size={14} />} disabled={Boolean(store.busy)} disabledWhy={store.writeWhy} onClick={() => void store.trashPut({ windowIdList: [window.windowId] })}>Put in the trash</ActionButton> : null}
					</>
				)} />
			<PlaceLead>A click on a tab opens its address in a new tab of this browser. {store.isEditing ? 'Drag tabs into your order, or onto another window or the trash at the left; a right click shows what else can be done.' : 'Turn Edit on to put tabs in order, tag them, move them or put them in the trash.'}</PlaceLead>
			<ReadState state={state} what="The tabs were not read:" />
			{state.status === 'ready' && state.list.length === 0 ? <Empty>This window holds no tab (those put in the trash are in Trash).</Empty> : null}
			{state.list.length ? <TabTable store={store} tabList={state.list} windowId={window.windowId} /> : null}
			{menuNode}
		</>
	);
});

// ------------------------------------------------------------------------- the trash

export const TrashPlace = observer(function TrashPlace({ store }) {
	const [menuOpen, menuNode] = useMenu();
	const { trash } = store;
	const isEditing = store.isEditing;
	const windowIdList = trash.windowList.map((one) => one.windowId);
	const tabIdList = trash.tabList.map((one) => one.tabId);
	const isEmpty = trash.status === 'ready' && !windowIdList.length && !tabIdList.length;
	// read here, in the render of the observer: the table draws its cells where no observer looks
	const isBusy = Boolean(store.busy);
	const actionOf = (what) => (isEditing ? [
		{ key: 'restore', node: <Tooltip title="Restore: back where it was"><span><IconButton size="small" aria-label="Restore" disabled={isBusy} onClick={(event) => { event.stopPropagation(); void store.restore(what); }}><RotateCcw size={14} /></IconButton></span></Tooltip> },
		{ key: 'remove', node: <Tooltip title="Remove for good…"><span><IconButton size="small" aria-label="Remove for good" disabled={isBusy} onClick={(event) => { event.stopPropagation(); removeForGoodAsk(store, what); }}><X size={14} /></IconButton></span></Tooltip> },
	] : []);
	const menuButton = (itemList) => ({ key: 'menu', node: <IconButton size="small" aria-label="What can be done with it" onClick={(event) => { event.stopPropagation(); menuOpen(itemList, pointUnder(event)); }}><Ellipsis size={14} /></IconButton> });
	return (
		<>
			<PlaceHead icon={PLACE_ICON.trash} title="Trash"
				sub={trash.status === 'ready' ? ([windowIdList.length ? plural(windowIdList.length, 'window') : '', tabIdList.length ? plural(tabIdList.length, 'tab') : ''].filter(Boolean).join(' and ') || 'Empty') : ''}
				action={isEditing && !isEmpty ? (
					<ActionButton variant="outlined" color="error" icon={<X size={14} />} disabled={Boolean(store.busy) || trash.status !== 'ready'} disabledWhy={store.writeWhy || 'A moment.'}
						onClick={() => removeForGoodAsk(store, { windowIdList, tabIdList }, { title: 'Empty the trash?' })}>Empty the trash…</ActionButton>
				) : null} />
			<PlaceLead>A window put in the trash takes its tabs with it, and restoring it brings them back; a tab put in the trash alone goes back to its window. What is in the trash is kept until it is removed for good.</PlaceLead>
			<ReadState state={{ ...trash, list: [...trash.windowList, ...trash.tabList] }} what="The trash was not read:" />
			{isEmpty ? <Empty>The trash is empty.</Empty> : null}
			{trash.windowList.length ? (
				<Section title="Windows">
					<DataTable tableId="tab-utils-trash-window" rowList={trash.windowList} rowKey={(row) => row.windowId}
						columnList={[
							{ key: 'title', title: 'Window', render: (row) => <span className="desk-kit-cell-name"><PLACE_ICON.window size={14} aria-hidden="true" />{row.title || 'Window'}</span> },
							{ key: 'tabs', title: 'Tabs it took', isNum: true, render: (row) => countTextOf(row.tabCount) },
							{ key: 'trashed', title: 'Put in the trash', isNoWrap: true, widthSample: '2026-12-16 09:00 +09', render: (row) => timeText(row.timeTrashMs) },
							{ key: 'action', title: '', widthMin: 96, render: (row) => <RowActions slotList={[...actionOf({ windowIdList: [row.windowId] }), menuButton(trashMenuOf(store, { window: row }))]} /> },
						]} />
				</Section>
			) : null}
			{trash.tabList.length ? (
				<Section title="Tabs">
					<DataTable tableId="tab-utils-trash-tab" rowList={trash.tabList} rowKey={(row) => row.tabId} onRowClick={(row) => urlOpen(store, row.url)}
						columnList={[
							{ key: 'title', title: 'Tab', render: (row) => <span className="desk-kit-cell-name"><TabIcon tab={row} />{row.title || row.url}</span> },
							{ key: 'url', title: 'Address', render: (row) => <UrlText store={store} url={row.url} /> },
							{ key: 'window', title: 'From the window', isNoWrap: true, render: (row) => row.windowTitle || '–' },
							{ key: 'trashed', title: 'Put in the trash', isNoWrap: true, widthSample: '2026-12-16 09:00 +09', render: (row) => timeText(row.timeTrashMs) },
							{ key: 'action', title: '', widthMin: 96, render: (row) => <RowActions slotList={[...actionOf({ tabIdList: [row.tabId] }), menuButton(trashMenuOf(store, { tab: row }))]} /> },
						]} />
				</Section>
			) : null}
			{menuNode}
		</>
	);
});

// ------------------------------------------------------------------------------ tags

export const TagsPlace = observer(function TagsPlace({ store }) {
	const [menuOpen, menuNode] = useMenu();
	// read here, in the render of the observer: the table draws its cells where no observer looks
	const countById = store.tagTabCountById;
	return (
		<>
			<PlaceHead icon={PLACE_ICON.tags} title="Tags" sub={plural(store.tagList.length, 'tag')}
				action={store.isEditing ? <ActionButton variant="contained" icon={<Plus size={14} />} disabled={Boolean(store.busy)} disabledWhy={store.writeWhy} onClick={() => store.dialogOpen({ kind: DIALOG_TAG, tag: null })}>New tag…</ActionButton> : null} />
			<PlaceLead>Tags mark tabs across windows (to read later, to buy…). A click on a tag shows the tabs carrying it; tabs are tagged from their own menu.</PlaceLead>
			{store.tagList.length === 0 ? <Empty>No tag yet.{store.isEditing ? ' New tag… makes the first.' : ''}</Empty> : (
				<DataTable tableId="tab-utils-tag" rowList={store.tagList} rowKey={(row) => row.tagId} onRowClick={(row) => store.placeGo(PLACE_TAG, row.tagId)}
					columnList={[
						{ key: 'name', title: 'Tag', isNoWrap: true, render: (row) => <span className="desk-kit-cell-name"><ColorDot color={row.color} /><Typography variant="body2" fontWeight={600} component="span">{row.name}</Typography></span> },
						{ key: 'tabs', title: 'Tabs', isNum: true, widthSample: '00,000', render: (row) => (countById[row.tagId] === undefined ? '' : countTextOf(countById[row.tagId])) },
						{ key: 'made', title: 'Made', isNoWrap: true, widthSample: '2026-12-16 09:00 +09', render: (row) => timeText(row.timeCreateMs) },
						{
							key: 'action', title: '', widthMin: 40, render: (row) => (
								<RowActions slotList={[{ key: 'menu', node: <IconButton size="small" aria-label={`What can be done with ${row.name}`} onClick={(event) => { event.stopPropagation(); menuOpen(tagMenuOf(store, row), pointUnder(event)); }}><Ellipsis size={14} /></IconButton> }]} />
							),
						},
					]} />
			)}
			{menuNode}
		</>
	);
});

export const TagPlace = observer(function TagPlace({ store }) {
	const tag = store.tagShown;
	if (!tag) {
		return (
			<>
				<PlaceHead icon={PLACE_ICON.tag} title="No such tag" />
				<Empty>It is not in your cloud (any more). <Button size="small" onClick={() => store.placeGo(PLACE_TAGS)}>Show the tags</Button></Empty>
			</>
		);
	}
	const state = store.tabsOfTagGet(tag.tagId);
	return (
		<>
			<PlaceHead icon={PLACE_ICON.tag} title={tag.name}
				path={<DeskPath stepList={[{ path: PLACE_TAGS, label: 'Tags' }, { path: tag.tagId, label: tag.name }]} onGo={(path) => { if (path === PLACE_TAGS) store.placeGo(PLACE_TAGS); }} label="Where this tag is" />} badge={<Chip size="small" variant="outlined" label={tag.color || 'no color'} icon={<Box component="span" sx={{ pl: 0.75, display: 'inline-flex' }}><ColorDot color={tag.color} /></Box>} />}
				sub={state.status === 'ready' ? `on ${plural(state.total, 'tab')}, in any window` : ''}
				action={store.isEditing ? (
					<>
						<ActionButton variant="outlined" disabled={Boolean(store.busy)} disabledWhy={store.writeWhy} onClick={() => store.dialogOpen({ kind: DIALOG_TAG, tag })}>Rename or recolor…</ActionButton>
						<ActionButton variant="outlined" color="error" icon={<X size={14} />} disabled={Boolean(store.busy)} disabledWhy={store.writeWhy} onClick={() => tagRemoveAsk(store, tag)}>Remove…</ActionButton>
					</>
				) : null} />
			<PlaceLead>The tabs carrying this tag, in the order of their windows. A click opens a tab.</PlaceLead>
			<ReadState state={state} what="The tabs were not read:" />
			{state.status === 'ready' && state.list.length === 0 ? <Empty>No tab carries this tag.</Empty> : null}
			{state.list.length ? <TabTable store={store} tabList={state.list} columnShareList={TAG_TAB_COLUMN_LIST} /> : null}
		</>
	);
});
