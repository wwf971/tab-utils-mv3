import { useState } from 'react';
import { observer } from 'mobx-react-lite';
import { Alert, Box, ButtonBase, CircularProgress, TextField, Tooltip, Typography } from '@wwf971/react-comp-misc/mui/material.js';
import { DetailDialog, FormDialog, SelectField } from '@wwf971/react-comp-misc/mui';
import { CheckList } from '@wwf971/react-comp-misc/mui/FormFields.jsx';
import { TreeView } from '@wwf971/react-comp-misc/mui/TreeView.jsx';
import { TAG_COLOR_LIST, hostOf, nameNextOf, plural, sizeTextOf, timeTextOf, urlIsOpenable } from './console-format.js';
import { NODE_BOOKMARK, NODE_FOLDER } from './tab-utils-api.js';
import {
	DIALOG_CONFIRM, DIALOG_NODE, DIALOG_RENAME, DIALOG_SNAPSHOT_LABEL, DIALOG_SNAPSHOT_VIEW, DIALOG_TAB_EDIT, DIALOG_TAB_MOVE, DIALOG_TAB_TAGS, DIALOG_TAG, DIALOG_TREE,
} from './ConsoleStore.js';
import { ColorDot, PLACE_ICON, urlOpen } from './console-parts.jsx';

// The dialogs of the console, one at a time (store.dialog): every form is here, one level under the
// places, which show what there is. A dialog closes once its change is done; a refusal is said where
// the console says what happened (and the dialog stays, its words kept).

// a write run from a dialog: the dialog waits, and closes once it is done
function useRun(store) {
	const [isBusy, busySet] = useState(false);
	const run = async (write) => {
		busySet(true);
		const result = await write();
		busySet(false);
		if (result?.code === 0) store.dialogClose();
	};
	return [isBusy, run];
}

const field = (label, value, onChange, { placeholder, autoFocus = false, multiline = false, helperText } = {}) => (
	<TextField label={label} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} autoFocus={autoFocus} multiline={multiline} minRows={multiline ? 2 : undefined}
		helperText={helperText} slotProps={{ inputLabel: { shrink: true } }} />
);

const RenameDialog = observer(function RenameDialog({ store, dialog }) {
	const [name, nameSet] = useState(dialog.name ?? '');
	const [isBusy, run] = useRun(store);
	const word = dialog.what === 'tree' ? 'tree' : 'window';
	const why = !name.trim() ? 'Type its new name.' : name.trim() === (dialog.name ?? '') ? 'It is named so already.' : '';
	return (
		<FormDialog title={`Rename the ${word}`} width="xs" actionLabel="Rename" isDisabled={Boolean(why) || isBusy} actionWhy={why || 'A moment.'} onClose={store.dialogClose}
			onAction={() => run(() => (dialog.what === 'tree' ? store.treeRename(dialog.id, name) : store.windowRename(dialog.id, name)))}>
			{field('Name', name, nameSet, { autoFocus: true })}
		</FormDialog>
	);
});

const TabEditDialog = observer(function TabEditDialog({ store, dialog }) {
	const { tab } = dialog;
	const [title, titleSet] = useState(tab.title ?? '');
	const [url, urlSet] = useState(tab.url ?? '');
	const [note, noteSet] = useState(tab.note ?? '');
	const [isBusy, run] = useRun(store);
	const patch = {
		...(title.trim() !== (tab.title ?? '') ? { title: title.trim() } : {}),
		...(url.trim() !== (tab.url ?? '') ? { url: url.trim() } : {}),
		...(note.trim() !== (tab.note ?? '') ? { note: note.trim() } : {}),
	};
	const why = !url.trim() ? 'A tab keeps an address.' : Object.keys(patch).length === 0 ? 'Nothing was changed.' : '';
	return (
		<FormDialog title="Edit the tab" lead="What the tab is called, where it leads, and a note of your own." actionLabel="Save" isDisabled={Boolean(why) || isBusy} actionWhy={why || 'A moment.'} onClose={store.dialogClose}
			onAction={() => run(() => store.tabSet(tab.tabId, patch))}>
			{field('Title', title, titleSet, { autoFocus: true })}
			{field('Address', url, urlSet)}
			{field('Note', note, noteSet, { multiline: true, placeholder: 'Why you keep it, what to do with it' })}
		</FormDialog>
	);
});

const TabTagsDialog = observer(function TabTagsDialog({ store, dialog }) {
	const [chosenList, chosenSet] = useState(dialog.tagIdHeldList ?? []);
	const [isBusy, run] = useRun(store);
	const heldList = dialog.tagIdHeldList ?? [];
	const addList = chosenList.filter((one) => !heldList.includes(one));
	const removeList = heldList.filter((one) => !chosenList.includes(one));
	const why = !addList.length && !removeList.length ? 'Nothing was changed.' : '';
	return (
		<FormDialog title={dialog.tabIdList.length === 1 ? 'Tags of the tab' : `Tags of ${plural(dialog.tabIdList.length, 'tab')}`} lead="Tick the tags the tab carries. New tags are made in Tags." actionLabel="Save"
			isDisabled={Boolean(why) || isBusy} actionWhy={why || 'A moment.'} onClose={store.dialogClose}
			onAction={() => run(() => store.tabTag(dialog.tabIdList, { addList, removeList }))}>
			<CheckList optionList={store.tagList.map((tag) => ({ value: tag.tagId, label: <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}><ColorDot color={tag.color} />{tag.name}</Box> }))}
				valueList={chosenList} onChange={chosenSet} empty="No tag yet: make one in Tags." />
		</FormDialog>
	);
});

const TabMoveDialog = observer(function TabMoveDialog({ store, dialog }) {
	const optionList = store.windowList.filter((one) => one.windowId !== dialog.fromWindowId).map((one) => ({ value: one.windowId, label: `${one.title || 'Window'} (${plural(one.tabCount ?? 0, 'tab')})` }));
	const [windowId, windowIdSet] = useState(optionList[0]?.value ?? '');
	const [isBusy, run] = useRun(store);
	const why = !windowId ? 'Choose the window it goes to.' : '';
	return (
		<FormDialog title="Move to another window" lead="The tab goes to the end of the window chosen; it leaves its group behind." actionLabel="Move" width="xs"
			isDisabled={Boolean(why) || isBusy} actionWhy={why || 'A moment.'} onClose={store.dialogClose}
			onAction={() => run(() => store.tabMove(dialog.tabIdList, windowId, null))}>
			<SelectField label="Window" value={windowId} onChange={windowIdSet} optionList={optionList} />
		</FormDialog>
	);
});

// the colors a tag may have: none, or one of those a browser gives a group of tabs
function ColorChoice({ value, onChange }) {
	const choiceList = ['', ...TAG_COLOR_LIST];
	return (
		<Box role="radiogroup" aria-label="Color" sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, alignItems: 'center' }}>
			<Typography variant="body2" color="text.secondary" sx={{ mr: 0.5 }}>Color</Typography>
			{choiceList.map((one) => (
				<Tooltip key={one || 'none'} title={one || 'none'} disableInteractive>
					<ButtonBase role="radio" aria-checked={value === one} aria-label={one || 'none'} onClick={() => onChange(one)}
						sx={{ width: 26, height: 26, borderRadius: '50%', border: 2, borderColor: value === one ? 'text.primary' : 'transparent', display: 'grid', placeItems: 'center' }}>
						{one ? <ColorDot color={one} size={16} /> : <Box component="span" sx={{ width: 16, height: 16, borderRadius: '50%', border: 1, borderColor: 'divider', borderStyle: 'dashed' }} />}
					</ButtonBase>
				</Tooltip>
			))}
		</Box>
	);
}

const TagDialog = observer(function TagDialog({ store, dialog }) {
	const tag = dialog.tag ?? null;
	const [name, nameSet] = useState(tag?.name ?? '');
	const [color, colorSet] = useState(tag?.color ?? 'blue');
	const [isBusy, run] = useRun(store);
	// the name a new tag gets when none is typed: shown in grey, sent as it is
	const nameDefault = tag ? tag.name : nameNextOf('Tag', store.tagList.map((one) => one.name));
	const nameSent = name.trim() || nameDefault;
	const isTaken = store.tagList.some((one) => one.tagId !== tag?.tagId && one.name.toLowerCase() === nameSent.toLowerCase());
	const isChanged = !tag || nameSent !== tag.name || color !== (tag.color ?? '');
	const why = isTaken ? 'Another tag has that name.' : !isChanged ? 'Nothing was changed.' : '';
	return (
		<FormDialog title={tag ? 'Rename or recolor the tag' : 'New tag'} width="xs" actionLabel={tag ? 'Save' : 'Make'} isDisabled={Boolean(why) || isBusy} actionWhy={why || 'A moment.'} onClose={store.dialogClose}
			onAction={() => run(() => (tag ? store.tagSet(tag.tagId, { ...(nameSent !== tag.name ? { name: nameSent } : {}), ...(color !== (tag.color ?? '') ? { color } : {}) }) : store.tagCreate(nameSent, color)))}>
			{field('Name', name, nameSet, { autoFocus: true, placeholder: nameDefault })}
			<ColorChoice value={color} onChange={colorSet} />
		</FormDialog>
	);
});

const TreeDialog = observer(function TreeDialog({ store }) {
	const [name, nameSet] = useState('');
	const [isBusy, run] = useRun(store);
	const nameDefault = nameNextOf('Bookmarks', store.treeList.map((one) => one.name));
	return (
		<FormDialog title="New bookmark tree" lead="A tree of folders and bookmarks of its own, beside the others (the bookmarks of another browser, of a project)." width="xs" actionLabel="Make"
			isDisabled={isBusy} actionWhy="A moment." onClose={store.dialogClose} onAction={() => run(() => store.treeCreate(name.trim() || nameDefault))}>
			{field('Name', name, nameSet, { autoFocus: true, placeholder: nameDefault })}
		</FormDialog>
	);
});

const NodeDialog = observer(function NodeDialog({ store, dialog }) {
	const node = dialog.node ?? null;
	const isBookmark = dialog.nodeKind === NODE_BOOKMARK;
	const [title, titleSet] = useState(node?.title ?? '');
	const [url, urlSet] = useState(node?.url ?? '');
	const [isBusy, run] = useRun(store);
	const urlText = url.trim();
	const isUrlRead = /^[a-z][a-z0-9+.-]*:/i.test(urlText);
	const why = isBookmark && !urlText ? 'A bookmark keeps an address.'
		: isBookmark && !isUrlRead ? 'An address starts with its kind, like https://'
			: node && title.trim() === (node.title ?? '') && urlText === (node.url ?? '') ? 'Nothing was changed.' : '';
	const titleDefault = isBookmark ? (urlText ? hostOf(urlText) : 'its address, when none is typed') : 'Folder';
	const word = isBookmark ? 'bookmark' : 'folder';
	const write = () => {
		if (node) return store.nodeSet(dialog.treeId, node.nodeId, { title: title.trim(), ...(isBookmark ? { url: urlText } : {}) });
		// the grey title shown while none is typed is the one it gets
		return store.nodeCreate(dialog.treeId, { parentId: dialog.parentId, kind: isBookmark ? NODE_BOOKMARK : NODE_FOLDER, title: title.trim() || (isBookmark ? hostOf(urlText) : 'Folder'), url: isBookmark ? urlText : '' });
	};
	return (
		<FormDialog title={node ? `Edit the ${word}` : `New ${word}`} lead={node ? undefined : `In ${dialog.parentName || 'the folder'}, at its end.`} actionLabel={node ? 'Save' : 'Make'}
			isDisabled={Boolean(why) || isBusy} actionWhy={why || 'A moment.'} onClose={store.dialogClose} onAction={() => run(write)}>
			{isBookmark ? field('Address', url, urlSet, { autoFocus: !node, placeholder: 'https://' }) : null}
			{field('Title', title, titleSet, { autoFocus: Boolean(node) || !isBookmark, placeholder: titleDefault })}
		</FormDialog>
	);
});

const ConfirmDialog = observer(function ConfirmDialog({ store, dialog }) {
	const [isBusy, run] = useRun(store);
	return (
		<FormDialog title={dialog.title} lead={dialog.lead} width="xs" actionLabel={dialog.actionLabel ?? 'Remove'} actionColor="error" isDisabled={isBusy} actionWhy="A moment." onClose={store.dialogClose}
			onAction={() => run(dialog.act)} />
	);
});

const SnapshotLabelDialog = observer(function SnapshotLabelDialog({ store, dialog }) {
	const { snapshot } = dialog;
	const [label, labelSet] = useState(snapshot.label ?? '');
	const [isBusy, run] = useRun(store);
	const why = label.trim() === (snapshot.label ?? '') ? 'Nothing was changed.' : '';
	return (
		<FormDialog title="Relabel the snapshot" width="xs" actionLabel="Save" isDisabled={Boolean(why) || isBusy} actionWhy={why || 'A moment.'} onClose={store.dialogClose}
			onAction={() => run(() => store.snapshotSet(snapshot.snapshotId, { label: label.trim() }))}>
			{field('Label', label, labelSet, { autoFocus: true, placeholder: 'What it is: before a clean-up, the old laptop…' })}
		</FormDialog>
	);
});

// what a snapshot holds (the json the extension keeps, @tab-utils-mv3/doc/browser_state_data.md): its
// windows as folders and their tabs, read only; a tab clicked opens its address
function snapshotItemListOf(content) {
	const itemList = [];
	(content?.windows ?? []).forEach((window, windowIndex) => {
		const id = `w:${windowIndex}`;
		const tabList = window.tabs ?? [];
		const groupById = new Map((window.groups ?? []).map((group) => [group.groupSourceId, group]));
		itemList.push({ id, parentId: null, name: `Window ${windowIndex + 1}${window.isPrivate ? ' (private)' : ''}`, isFolder: true, text: plural(tabList.length, 'tab') });
		tabList.forEach((tab, tabIndex) => {
			const group = groupById.get(tab.groupSourceId);
			itemList.push({ id: `${id}:t:${tabIndex}`, parentId: id, name: tab.title || tab.url || 'Tab', url: tab.url, note: [tab.isPinned ? 'pinned' : '', group ? group.title || group.color || 'a group' : ''].filter(Boolean).join(' · '), text: hostOf(tab.url) });
		});
	});
	return itemList;
}

const SnapshotViewDialog = observer(function SnapshotViewDialog({ store, dialog }) {
	const [foldedIdList, foldedSet] = useState([]);
	const { snapshot } = dialog;
	const itemList = dialog.status === 'ready' ? snapshotItemListOf(dialog.content) : [];
	const taken = timeTextOf(snapshot.timeTakeMs, { zoneMin: snapshot.zoneMin });
	return (
		<DetailDialog title={snapshot.label ? `${snapshot.label}: what it holds` : 'What the snapshot holds'} width="md" onClose={store.dialogClose}
			lead={`Taken ${taken}${snapshot.deviceName ? ` on ${snapshot.deviceName}` : ''}${snapshot.browser ? ` in ${snapshot.browser}` : ''}: ${plural(snapshot.windowCount, 'window')}, ${plural(snapshot.tabCount, 'tab')}, ${sizeTextOf(snapshot.sizeStoredByte)}. Read only; a tab clicked opens its address.`}>
			{dialog.status === 'loading' ? <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}><CircularProgress size={16} /><Typography variant="body2" color="text.secondary">Reading the snapshot…</Typography></Box> : null}
			{dialog.status === 'error' ? <Alert severity="warning">{dialog.message}</Alert> : null}
			{dialog.status === 'ready' ? (
				<Box sx={{ flex: '1 1 0', minHeight: 0, overflow: 'auto', overscrollBehaviorY: 'contain', border: 1, borderColor: 'divider', borderRadius: 1.5, display: 'flex', flexDirection: 'column' }}>
					<TreeView label="The windows and tabs of the snapshot" itemList={itemList} selectedId={null} isSearchable searchPlaceholder="Find a tab"
						foldedIdList={foldedIdList} onFoldedChange={foldedSet} empty="It holds no window."
						iconOf={(item) => { const Icon = item.isFolder ? PLACE_ICON.window : PLACE_ICON.tab; return <Icon size={14} aria-hidden="true" />; }}
						textOf={(item) => item.text} noteOf={(item) => item.note}
						isDimmedOf={(item) => !item.isFolder && !urlIsOpenable(item.url)}
						onOpen={(item) => { if (item.url) urlOpen(store, item.url); }} sx={{ flex: '1 0 auto' }} />
				</Box>
			) : null}
		</DetailDialog>
	);
});

const DIALOG_BY_KIND = {
	[DIALOG_RENAME]: RenameDialog,
	[DIALOG_TAB_EDIT]: TabEditDialog,
	[DIALOG_TAB_TAGS]: TabTagsDialog,
	[DIALOG_TAB_MOVE]: TabMoveDialog,
	[DIALOG_TAG]: TagDialog,
	[DIALOG_TREE]: TreeDialog,
	[DIALOG_NODE]: NodeDialog,
	[DIALOG_CONFIRM]: ConfirmDialog,
	[DIALOG_SNAPSHOT_LABEL]: SnapshotLabelDialog,
	[DIALOG_SNAPSHOT_VIEW]: SnapshotViewDialog,
};

export const ConsoleDialog = observer(function ConsoleDialog({ store }) {
	const dialog = store.dialog;
	const Dialog = dialog ? DIALOG_BY_KIND[dialog.kind] : null;
	if (!Dialog) return null;
	// a key of its own: a dialog opened again starts from what it is given
	return <Dialog key={`${dialog.kind}:${dialog.id ?? dialog.tab?.tabId ?? dialog.node?.nodeId ?? dialog.snapshot?.snapshotId ?? dialog.tag?.tagId ?? ''}`} store={store} dialog={dialog} />;
});
