// What the console works out that is no state (../../doc/README.md#the-console): where the reader is,
// the places at the left, the bookmark trees as rows of a tree, where a thing dragged goes, how a time
// is said with its zone, what a refusal means in plain words. Pure: tested by console-format.test.js.

import { KIND_NODE, KIND_TAB, KIND_TAG, KIND_TREE, KIND_WINDOW, NODE_FOLDER, NODE_SEPARATOR } from './tab-utils-api.js';

export const PACKAGE_NAME = 'tab-utils';
// the name of the portal of the type (../../type.yaml)
export const PORTAL_CONSOLE = 'console';

// ------------------------------------------------------------------------- the place
//
// the place of the portal (its address, config.portal.at), in its own words:
//   ''                     the overview: what the cloud holds, whether search is on
//   windows                the windows, in their order
//   windows/{windowId}     the tabs of one window
//   trash                  the windows and tabs in the trash
//   tags                   the tags;  tags/{tagId}: the tabs carrying one
//   bookmarks              every bookmark tree, one tree of rows;  bookmarks/{treeId}: one tree
//   snapshots              the snapshots of the browser kept
//   search/{words}         what holds the words

export const PLACE_OVERVIEW = 'overview';
export const PLACE_WINDOWS = 'windows';
export const PLACE_WINDOW = 'window';
export const PLACE_TRASH = 'trash';
export const PLACE_TAGS = 'tags';
export const PLACE_TAG = 'tag';
export const PLACE_BOOKMARKS = 'bookmarks';
export const PLACE_TREE = 'tree';
export const PLACE_SNAPSHOTS = 'snapshots';
export const PLACE_SEARCH = 'search';

// a place of many things, and the place of one of them
const ONE_OF = { [PLACE_WINDOWS]: PLACE_WINDOW, [PLACE_TAGS]: PLACE_TAG, [PLACE_BOOKMARKS]: PLACE_TREE };
const MANY_OF = Object.fromEntries(Object.entries(ONE_OF).map(([many, one]) => [one, many]));
const PLAIN_SET = new Set([PLACE_WINDOWS, PLACE_TRASH, PLACE_TAGS, PLACE_BOOKMARKS, PLACE_SNAPSHOTS]);

export function placeRead(at) {
	const text = String(at ?? '').replace(/^\/+|\/+$/g, '');
	if (!text || text === PLACE_OVERVIEW) return { kind: PLACE_OVERVIEW, id: '' };
	const index = text.indexOf('/');
	const head = index < 0 ? text : text.slice(0, index);
	const rest = index < 0 ? '' : text.slice(index + 1);
	if (head === PLACE_SEARCH) {
		let words = rest;
		try {
			words = decodeURIComponent(rest);
		} catch {
			// an address typed by hand: its words as they are
		}
		return { kind: PLACE_SEARCH, id: words };
	}
	if (!PLAIN_SET.has(head)) return { kind: PLACE_OVERVIEW, id: '' };
	if (!rest) return { kind: head, id: '' };
	return ONE_OF[head] ? { kind: ONE_OF[head], id: rest } : { kind: head, id: '' };
}

export function placeBuild(kind = PLACE_OVERVIEW, id = '') {
	if (!kind || kind === PLACE_OVERVIEW) return '';
	if (kind === PLACE_SEARCH) return `${PLACE_SEARCH}/${encodeURIComponent(id)}`;
	if (MANY_OF[kind]) return id ? `${MANY_OF[kind]}/${id}` : MANY_OF[kind];
	return kind;
}

// the id of a place's row at the left: its address, the overview's its own word
export const placeKeyOf = (place) => placeBuild(place?.kind, place?.id) || PLACE_OVERVIEW;

// the row at the left a place stands under (a window: its row; search: none)
export function placeSideKeyOf(place) {
	if (!place || place.kind === PLACE_SEARCH) return null;
	return placeKeyOf(place);
}

// ------------------------------------------------------------------------ the side
//
// the places at the left: the same things the places list, each once, in their order (the windows
// and the bookmark trees in the order the person gave them, the tags by name), as one file tree:
//   Overview · Windows ▸ each window · Tags ▸ each tag · Bookmarks ▸ each tree · Snapshots · Trash
//   -> [{ id, parentId, name, isFolder, kind, thing?, text }]

export function sideItemListBuild({ windowList = [], tagList = [], treeList = [], count = null } = {}) {
	const countText = (value) => (value === null || value === undefined ? '' : String(value));
	const itemList = [{ id: PLACE_OVERVIEW, parentId: null, name: 'Overview', isFolder: false, kind: PLACE_OVERVIEW, text: '' }];
	itemList.push({ id: PLACE_WINDOWS, parentId: null, name: 'Windows', isFolder: true, kind: PLACE_WINDOWS, text: countText(count?.window) });
	for (const window of windowList) {
		itemList.push({ id: placeBuild(PLACE_WINDOW, window.windowId), parentId: PLACE_WINDOWS, name: window.title || 'Window', isFolder: false, kind: PLACE_WINDOW, thing: window, text: countText(window.tabCount) });
	}
	itemList.push({ id: PLACE_TAGS, parentId: null, name: 'Tags', isFolder: true, kind: PLACE_TAGS, text: countText(count?.tag) });
	for (const tag of tagList) {
		itemList.push({ id: placeBuild(PLACE_TAG, tag.tagId), parentId: PLACE_TAGS, name: tag.name || 'Tag', isFolder: false, kind: PLACE_TAG, thing: tag, text: '' });
	}
	itemList.push({ id: PLACE_BOOKMARKS, parentId: null, name: 'Bookmarks', isFolder: true, kind: PLACE_BOOKMARKS, text: countText(count?.tree) });
	for (const tree of treeList) {
		itemList.push({ id: placeBuild(PLACE_TREE, tree.treeId), parentId: PLACE_BOOKMARKS, name: tree.name || 'Bookmarks', isFolder: false, kind: PLACE_TREE, thing: tree, text: countText(tree.nodeCount) });
	}
	itemList.push({ id: PLACE_SNAPSHOTS, parentId: null, name: 'Snapshots', isFolder: false, kind: PLACE_SNAPSHOTS, text: countText(count?.snapshot) });
	const trashCount = count ? Number(count.windowTrashed ?? 0) + Number(count.tabTrashed ?? 0) : null;
	itemList.push({ id: PLACE_TRASH, parentId: null, name: 'Trash', isFolder: false, kind: PLACE_TRASH, text: trashCount ? String(trashCount) : '' });
	return itemList;
}

// ------------------------------------------------------------------- moving in order
//
// where a thing dropped among others goes, as the cloud takes it: its index among the others without
// it (null: the end). siblingIdList: the things there in their order (it among them, or not);
// beforeId / afterId: dropped right before or right after one of them (neither: the end)

export function indexAmongOf(siblingIdList, movedId, { beforeId = null, afterId = null } = {}) {
	const otherList = (siblingIdList ?? []).filter((one) => one !== movedId);
	if (beforeId) {
		const index = otherList.indexOf(beforeId);
		return index < 0 ? null : index;
	}
	if (afterId) {
		const index = otherList.indexOf(afterId);
		return index < 0 ? null : index + 1;
	}
	return null;
}

// ---------------------------------------------------------------- the bookmark trees
//
// one or every tree as rows of a file tree (TreeView of the kit): a folder holds its folders and
// bookmarks in their order. Every tree at once (isHeadShown): a tree is a row at the top holding what
// its root folder holds; one tree alone: what its root holds stands at the top.
//   treeList          the trees, in their order
//   nodeStateById     { treeId: { nodeList } }: the folders and bookmarks of a tree as nodeList answers
//                     them (the order a tree is read in, each with its parentId; its root first)
//   -> [{ id, parentId, name, isFolder, kind: tree | folder | bookmark | separator, treeId, tree?, node? }]

export const TREE_ROW_PREFIX = 't:';
export const NODE_ROW_PREFIX = 'n:';
export const treeRowIdOf = (treeId) => `${TREE_ROW_PREFIX}${treeId}`;
export const nodeRowIdOf = (nodeId) => `${NODE_ROW_PREFIX}${nodeId}`;

// what a folder or a bookmark is called in a row: its title, else (a bookmark) its address
export function nodeNameOf(node) {
	if (node?.kind === NODE_SEPARATOR) return '────────';
	const title = String(node?.title ?? '').trim();
	if (title) return title;
	if (node?.kind === NODE_FOLDER) return 'Folder';
	return String(node?.url ?? '') || 'Bookmark';
}

export function bookmarkItemListBuild(treeList, nodeStateById, { isHeadShown = true } = {}) {
	const itemList = [];
	for (const tree of treeList ?? []) {
		const headId = treeRowIdOf(tree.treeId);
		if (isHeadShown) itemList.push({ id: headId, parentId: null, name: tree.name || 'Bookmarks', isFolder: true, kind: KIND_TREE, treeId: tree.treeId, tree });
		const nodeList = nodeStateById?.[tree.treeId]?.nodeList ?? [];
		for (const node of nodeList) {
			if (node.nodeId === tree.rootId || !node.parentId) continue;
			const isUnderRoot = node.parentId === tree.rootId;
			const parentId = isUnderRoot ? (isHeadShown ? headId : null) : nodeRowIdOf(node.parentId);
			itemList.push({
				id: nodeRowIdOf(node.nodeId), parentId, name: nodeNameOf(node), isFolder: node.kind === NODE_FOLDER,
				kind: node.kind, treeId: tree.treeId, node, isNameDefault: node.kind !== NODE_SEPARATOR && !String(node.title ?? '').trim(),
			});
		}
	}
	return itemList;
}

// a row of the trees dragged and let go (TreeView onMove: { parentId, beforeId, afterId }), as the
// cloud is asked to move it:
//   { kind: 'tree', treeIdList, index }                                    a tree among the trees
//   { kind: 'node', treeId, nodeIdList, parentId, index, treeIdTo? }       into a folder (of another tree)
//   null: nowhere it may go (a tree into a tree, a folder or a bookmark among the trees)
//   treeById: { treeId: tree } (its rootId), for what lies at the top of one tree shown alone (treeIdAlone)

export function bookmarkMoveOf(itemList, item, where, { treeById = {}, treeIdAlone = '' } = {}) {
	if (!item) return null;
	const parentRowId = where?.parentId ?? null;
	const siblingIdList = (itemList ?? []).filter((one) => (one.parentId ?? null) === parentRowId).map((one) => one.id);
	const index = indexAmongOf(siblingIdList, item.id, where ?? {});
	if (item.kind === KIND_TREE) {
		if (parentRowId !== null) return null;
		return { kind: 'tree', treeIdList: [item.treeId], index };
	}
	let treeIdTo;
	let parentId;
	if (parentRowId === null) {
		if (!treeIdAlone) return null;
		treeIdTo = treeIdAlone;
		parentId = treeById[treeIdAlone]?.rootId ?? '';
	} else if (parentRowId.startsWith(TREE_ROW_PREFIX)) {
		treeIdTo = parentRowId.slice(TREE_ROW_PREFIX.length);
		parentId = treeById[treeIdTo]?.rootId ?? '';
	} else {
		const parent = (itemList ?? []).find((one) => one.id === parentRowId);
		if (!parent || parent.kind !== NODE_FOLDER) return null;
		treeIdTo = parent.treeId;
		parentId = parent.node.nodeId;
	}
	if (!parentId) return null;
	return {
		kind: 'node', treeId: item.treeId, nodeIdList: [item.node.nodeId], parentId, index,
		...(treeIdTo !== item.treeId ? { treeIdTo } : {}),
	};
}

// -------------------------------------------------------------------- the columns
//
// the columns of a table as wide as its box: each its least, and what the box has beyond that shared
// out by their shares; when the box is too narrow for all of them, those that may go (dropRank, the highest first)
// are left out until the rest fit. The last column fills what the others leave (the table does that)
//   columnList   [{ id, label, share, min, dropRank? }]
//   -> [{ id, label, width }]

export function columnListFit(columnList, boxWidth) {
	const width = Math.max(0, Number(boxWidth) || 0);
	let shown = [...(columnList ?? [])];
	const need = (list) => list.reduce((sum, column) => sum + column.min, 0);
	while (need(shown) > width) {
		const droppable = shown.filter((column) => column.dropRank);
		if (!droppable.length) break;
		const drop = droppable.reduce((one, other) => (other.dropRank > one.dropRank ? other : one));
		shown = shown.filter((column) => column !== drop);
	}
	// each its least, and what is left of the box shared out by the shares: never wider than the box
	const shareTotal = shown.reduce((sum, column) => sum + column.share, 0) || 1;
	const extra = Math.max(0, width - need(shown));
	return shown.map((column) => ({ id: column.id, label: column.label, width: column.min + Math.floor((extra * column.share) / shareTotal) }));
}

// --------------------------------------------------------------------------- words

export const countTextOf = (count) => (Number(count) || 0).toLocaleString('en-US');

// a count and its word: 1 tab, 3 tabs
export const plural = (count, word, words = `${word}s`) => `${countTextOf(count)} ${Number(count) === 1 ? word : words}`;

const FIGURE_UNIT_LIST = ['B', 'KB', 'MB', 'GB', 'TB'];

export function sizeTextOf(sizeInput) {
	let size = Number(sizeInput) || 0;
	let unit = 0;
	while (size >= 1024 && unit < FIGURE_UNIT_LIST.length - 1) {
		size /= 1024;
		unit += 1;
	}
	return `${unit === 0 || size >= 100 ? Math.round(size) : size.toFixed(1)} ${FIGURE_UNIT_LIST[unit]}`;
}

// a zone as a time says it: +09, -05, +0530 (minutes east of UTC)
export function zoneTextOf(zoneMin) {
	const value = Math.round(Number(zoneMin) || 0);
	const abs = Math.abs(value);
	const minute = abs % 60;
	return `${value < 0 ? '-' : '+'}${String(Math.floor(abs / 60)).padStart(2, '0')}${minute ? String(minute).padStart(2, '0') : ''}`;
}

// a moment (ms since 1970) as a person reads it, ALWAYS with its zone: 2026-12-16 09:00 +09.
//   zoneMin    the zone it is said in (a snapshot: the zone it was taken in); absent: this browser's
//   isSecond   its seconds too
// '' for none
export function timeTextOf(ms, { zoneMin = null, isSecond = false } = {}) {
	const time = Number(ms);
	if (!ms || !Number.isFinite(time)) return '';
	const zone = zoneMin === null || zoneMin === undefined ? -new Date(time).getTimezoneOffset() : Math.round(Number(zoneMin) || 0);
	const local = new Date(time + zone * 60000).toISOString();
	return `${local.slice(0, 10)} ${local.slice(11, isSecond ? 19 : 16)} ${zoneTextOf(zone)}`;
}

// the host of an address, what a row says of it when there is little room
export function hostOf(url) {
	try {
		return new URL(String(url)).host || String(url);
	} catch {
		return String(url ?? '');
	}
}

// an address the console opens in a new tab of the browser: one of the web (a page cannot open
// chrome://, about:, file: or a data address; javascript: never)
export const urlIsOpenable = (url) => /^https?:\/\//i.test(String(url ?? '').trim());

// the colors a tag is given: the names a browser gives a group of tabs (GROUP_COLOR_LIST of the cloud)
export const TAG_COLOR_LIST = Object.freeze(['grey', 'blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange']);
const COLOR_CSS_BY_NAME = Object.freeze({
	grey: '#6b7280', blue: '#2563eb', red: '#dc2626', yellow: '#ca8a04', green: '#16a34a', pink: '#db2777', purple: '#7c3aed', cyan: '#0891b2', orange: '#ea580c',
});

// a color of a tag or a group as CSS: its name's, a #rrggbb as it is, none grey
export function colorCssOf(color) {
	const value = String(color ?? '').trim();
	if (/^#[0-9a-f]{6}$/i.test(value)) return value;
	return COLOR_CSS_BY_NAME[value] ?? COLOR_CSS_BY_NAME.grey;
}

// the name a new thing gets when none is typed: its word and the first number no other name has
export function nameNextOf(word, nameList) {
	const taken = new Set((nameList ?? []).map((one) => String(one).toLowerCase()));
	for (let count = (nameList ?? []).length + 1; ; count++) if (!taken.has(`${word} ${count}`.toLowerCase())) return `${word} ${count}`;
}

// what search found, by kind, in the order the kinds are shown
export const SEARCH_KIND_LIST = Object.freeze([
	{ id: KIND_TAB, label: 'Tabs' },
	{ id: KIND_WINDOW, label: 'Windows' },
	{ id: KIND_NODE, label: 'Folders and bookmarks' },
	{ id: KIND_TREE, label: 'Bookmark trees' },
	{ id: KIND_TAG, label: 'Tags' },
]);

// the parts of one field a hit matched, as MarkedText takes them: [[start, end]] (UTF-16 units of the text)
export function markListOf(matchList, field, length = Infinity) {
	const out = [];
	for (const match of matchList ?? []) {
		if (match?.field !== field) continue;
		const start = Math.max(0, Number(match.start));
		const end = Math.min(length, Number(match.end));
		if (Number.isFinite(start) && Number.isFinite(end) && end > start) out.push([start, end]);
	}
	return out.sort((one, other) => one[0] - other[0]);
}

// hits grouped by kind, in the order of SEARCH_KIND_LIST -> [{ kind, label, hitList }]
export function hitGroupListOf(hitList) {
	return SEARCH_KIND_LIST.map((kind) => ({ kind: kind.id, label: kind.label, hitList: (hitList ?? []).filter((hit) => hit.kind === kind.id) })).filter((group) => group.hitList.length > 0);
}

// where a hit is gone to by a click: the place showing it
export function hitPlaceOf(hit) {
	if (hit.kind === KIND_TAB) return hit.isTrashed ? { kind: PLACE_TRASH, id: '' } : { kind: PLACE_WINDOW, id: hit.item?.windowId ?? '' };
	if (hit.kind === KIND_WINDOW) return hit.item?.timeTrashMs ? { kind: PLACE_TRASH, id: '' } : { kind: PLACE_WINDOW, id: hit.id };
	if (hit.kind === KIND_TAG) return { kind: PLACE_TAG, id: hit.id };
	if (hit.kind === KIND_TREE) return { kind: PLACE_TREE, id: hit.id };
	if (hit.kind === KIND_NODE) return { kind: PLACE_TREE, id: hit.tree?.treeId ?? '' };
	return { kind: PLACE_OVERVIEW, id: '' };
}

// ---------------------------------------------------------------------- refusals
//
// what an answer that is no success means, in plain words: { reason, text } (text '' for a success)

const REFUSAL_TEXT_BY_REASON = {
	windowTrashed: 'That window is in the trash: restore it first.',
	tabTrashed: 'A tab in the trash is restored, not moved.',
	notTrashed: 'Only what is in the trash is removed for good: put it in the trash first.',
	nameTaken: 'Another tag has that name already.',
	root: 'The top folder of a tree stays where it is; it is named by the tree.',
	intoItself: 'A folder is not put into itself, nor into what it holds.',
	notFolder: 'Things are put into a folder, not into a bookmark.',
	notUploaded: 'That snapshot is still being uploaded by the browser.',
	contentBroken: 'The snapshot kept here cannot be read: its file is broken.',
	instanceMissing: 'Your cloud was not found. Ask again in a moment.',
	infraUnavailable: 'Search is not set up for your cloud.',
};

const LIMIT_TEXT_BY_KEY = {
	snapshotReadMax: 'That snapshot is too large to be shown here: download it instead.',
	batchCountMax: 'Too many at once: choose fewer.',
};

export function refusalOf(result) {
	if (!result || result.code === 0) return { reason: '', text: '', code: 0 };
	const code = Number(result.code);
	const reason = String(result.data?.reason ?? '');
	let text = REFUSAL_TEXT_BY_REASON[reason] ?? '';
	if (!text && code === -10) text = LIMIT_TEXT_BY_KEY[result.data?.limit] ?? `Your cloud keeps no more of that: ${result.message}`;
	if (!text && code === -7) text = 'Nobody is signed in. Sign in to see your cloud.';
	if (!text && code === -9) text = 'The service was not reached. Check the connection and try again.';
	if (!text && code === -3) text = 'It is not there any more: someone (perhaps the extension) changed it. The view was read again.';
	if (!text) text = String(result.message || 'The service refused, without saying why.');
	return { reason, text, code };
}

// what search says when it finds nothing to say (a refusal of search):
//   { state: 'off' | 'away' | 'error', text }
//   off    the account has no index space: search can be turned on
//   away   the index space is there but does not answer now (its engine away, not ready)
export function searchRefusalOf(result, { isIndexThere = false } = {}) {
	const reason = String(result?.data?.reason ?? '');
	if (Number(result?.code) === -4 && reason === 'infraUnavailable' && !isIndexThere) {
		return { state: 'off', text: 'Search is off for your cloud. Turning it on makes a search index for your account and fills it with your windows, tabs, tags and bookmarks; after that, everything you keep is found by any part of its title or address.' };
	}
	if (Number(result?.code) === -4) {
		return { state: 'away', text: 'Search does not answer right now: the search index of your account is not ready or its engine is away. Your windows, tabs and bookmarks are all still here; try searching again in a while.' };
	}
	return { state: 'error', text: refusalOf(result).text };
}
