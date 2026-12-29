import test from 'node:test';
import assert from 'node:assert/strict';
import {
	PLACE_BOOKMARKS, PLACE_OVERVIEW, PLACE_SEARCH, PLACE_SNAPSHOTS, PLACE_TAG, PLACE_TRASH, PLACE_TREE, PLACE_WINDOW, PLACE_WINDOWS,
	bookmarkItemListBuild, bookmarkMoveOf, colorCssOf, columnListFit, hitGroupListOf, hitPlaceOf, indexAmongOf, markListOf, nameNextOf, placeBuild, placeKeyOf, placeRead,
	plural, refusalOf, searchRefusalOf, sideItemListBuild, sizeTextOf, timeTextOf, urlIsOpenable, zoneTextOf,
} from './console-format.js';

test('a place is read from the address and written back', () => {
	assert.deepEqual(placeRead(''), { kind: PLACE_OVERVIEW, id: '' });
	assert.deepEqual(placeRead('/windows/'), { kind: PLACE_WINDOWS, id: '' });
	assert.deepEqual(placeRead('windows/w1'), { kind: PLACE_WINDOW, id: 'w1' });
	assert.deepEqual(placeRead('tags/g1'), { kind: PLACE_TAG, id: 'g1' });
	assert.deepEqual(placeRead('bookmarks/b1'), { kind: PLACE_TREE, id: 'b1' });
	assert.deepEqual(placeRead('trash/x'), { kind: PLACE_TRASH, id: '' });
	assert.deepEqual(placeRead('elsewhere'), { kind: PLACE_OVERVIEW, id: '' });
	assert.deepEqual(placeRead('search/a%2Fb%20c'), { kind: PLACE_SEARCH, id: 'a/b c' });
	assert.equal(placeBuild(PLACE_WINDOW, 'w1'), 'windows/w1');
	assert.equal(placeBuild(PLACE_TREE, 'b1'), 'bookmarks/b1');
	assert.equal(placeBuild(PLACE_SNAPSHOTS), 'snapshots');
	assert.equal(placeBuild(PLACE_OVERVIEW), '');
	assert.equal(placeBuild(PLACE_SEARCH, 'a/b c'), 'search/a%2Fb%20c');
	assert.equal(placeKeyOf({ kind: PLACE_OVERVIEW, id: '' }), 'overview');
	assert.equal(placeKeyOf({ kind: PLACE_WINDOW, id: 'w1' }), 'windows/w1');
});

test('the side holds each place once, the windows and trees in their order under theirs', () => {
	const itemList = sideItemListBuild({
		windowList: [{ windowId: 'w2', title: 'B', tabCount: 3 }, { windowId: 'w1', title: '', tabCount: 0 }],
		tagList: [{ tagId: 'g1', name: 'Later' }],
		treeList: [{ treeId: 'b1', name: 'Laptop', nodeCount: 7 }],
		count: { window: 2, windowTrashed: 1, tabTrashed: 2, tag: 1, tree: 1, snapshot: 4 },
	});
	assert.deepEqual(itemList.map((item) => [item.id, item.parentId]), [
		['overview', null], ['windows', null], ['windows/w2', 'windows'], ['windows/w1', 'windows'], ['tags', null], ['tags/g1', 'tags'],
		['bookmarks', null], ['bookmarks/b1', 'bookmarks'], ['snapshots', null], ['trash', null],
	]);
	assert.equal(itemList.find((item) => item.id === 'windows/w1').name, 'Window');
	assert.equal(itemList.find((item) => item.id === 'trash').text, '3');
	assert.equal(itemList.find((item) => item.id === 'windows/w2').text, '3');
});

test('a thing dropped among others goes to its index among the others without it', () => {
	const list = ['a', 'b', 'c', 'd'];
	assert.equal(indexAmongOf(list, 'a', { afterId: 'c' }), 2);
	assert.equal(indexAmongOf(list, 'd', { beforeId: 'a' }), 0);
	assert.equal(indexAmongOf(list, 'b', { beforeId: 'd' }), 2);
	assert.equal(indexAmongOf(list, 'x', { afterId: 'd' }), 4);
	assert.equal(indexAmongOf(list, 'a', {}), null);
});

const TREE_LIST = [{ treeId: 't1', name: 'Laptop', rootId: 'r1' }, { treeId: 't2', name: 'Work', rootId: 'r2' }];
const NODE_STATE = {
	t1: {
		nodeList: [
			{ nodeId: 'r1', parentId: '', kind: 'folder', title: '' },
			{ nodeId: 'f1', parentId: 'r1', kind: 'folder', title: 'Bar' },
			{ nodeId: 'k1', parentId: 'f1', kind: 'bookmark', title: '', url: 'https://github.com/' },
			{ nodeId: 'k2', parentId: 'r1', kind: 'bookmark', title: 'News', url: 'https://news.example/' },
		],
	},
	t2: { nodeList: [{ nodeId: 'r2', parentId: '', kind: 'folder', title: '' }] },
};
const TREE_BY_ID = Object.fromEntries(TREE_LIST.map((tree) => [tree.treeId, tree]));

test('every tree is a row holding what its root holds; one tree alone has it at the top', () => {
	const itemList = bookmarkItemListBuild(TREE_LIST, NODE_STATE);
	assert.deepEqual(itemList.map((item) => [item.id, item.parentId, item.name]), [
		['t:t1', null, 'Laptop'], ['n:f1', 't:t1', 'Bar'], ['n:k1', 'n:f1', 'https://github.com/'], ['n:k2', 't:t1', 'News'], ['t:t2', null, 'Work'],
	]);
	assert.equal(itemList[1].isFolder, true);
	assert.equal(itemList[2].isNameDefault, true);
	const alone = bookmarkItemListBuild([TREE_LIST[0]], NODE_STATE, { isHeadShown: false });
	assert.deepEqual(alone.map((item) => [item.id, item.parentId]), [['n:f1', null], ['n:k1', 'n:f1'], ['n:k2', null]]);
});

test('a row of the trees let go is moved as the cloud takes it', () => {
	const itemList = bookmarkItemListBuild(TREE_LIST, NODE_STATE);
	const byId = Object.fromEntries(itemList.map((item) => [item.id, item]));
	// a bookmark into another tree, at its end
	assert.deepEqual(bookmarkMoveOf(itemList, byId['n:k2'], { parentId: 't:t2' }, { treeById: TREE_BY_ID }), { kind: 'node', treeId: 't1', nodeIdList: ['k2'], parentId: 'r2', index: null, treeIdTo: 't2' });
	// a bookmark into a folder of its own tree, before what it holds
	assert.deepEqual(bookmarkMoveOf(itemList, byId['n:k2'], { parentId: 'n:f1', beforeId: 'n:k1' }, { treeById: TREE_BY_ID }), { kind: 'node', treeId: 't1', nodeIdList: ['k2'], parentId: 'f1', index: 0 });
	// a tree among the trees
	assert.deepEqual(bookmarkMoveOf(itemList, byId['t:t2'], { parentId: null, beforeId: 't:t1' }), { kind: 'tree', treeIdList: ['t2'], index: 0 });
	// a tree never into a tree, a bookmark never among the trees
	assert.equal(bookmarkMoveOf(itemList, byId['t:t2'], { parentId: 't:t1' }), null);
	assert.equal(bookmarkMoveOf(itemList, byId['n:k1'], { parentId: null, afterId: 't:t2' }), null);
	// one tree alone: the top is its root folder
	const alone = bookmarkItemListBuild([TREE_LIST[0]], NODE_STATE, { isHeadShown: false });
	const aloneById = Object.fromEntries(alone.map((item) => [item.id, item]));
	assert.deepEqual(bookmarkMoveOf(alone, aloneById['n:k1'], { parentId: null, afterId: 'n:k2' }, { treeById: TREE_BY_ID, treeIdAlone: 't1' }), { kind: 'node', treeId: 't1', nodeIdList: ['k1'], parentId: 'r1', index: 2 });
});

test('a time is said with its zone, in the zone it was taken in when one is given', () => {
	const ms = Date.UTC(2026, 11, 16, 0, 0, 0);
	assert.equal(timeTextOf(ms, { zoneMin: 540 }), '2026-12-16 09:00 +09');
	assert.equal(timeTextOf(ms, { zoneMin: -300, isSecond: true }), '2026-12-15 19:00:00 -05');
	assert.equal(timeTextOf(ms, { zoneMin: 330 }), '2026-12-16 05:30 +0530');
	assert.match(timeTextOf(ms), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2} [+-]\d{2}(\d{2})?$/);
	assert.equal(timeTextOf(0), '');
	assert.equal(zoneTextOf(0), '+00');
});

test('words: counts, sizes, colors, names', () => {
	assert.equal(plural(1, 'tab'), '1 tab');
	assert.equal(plural(1200, 'tab'), '1,200 tabs');
	assert.equal(sizeTextOf(189), '189 B');
	assert.equal(sizeTextOf(1536), '1.5 KB');
	assert.equal(colorCssOf('blue'), '#2563eb');
	assert.equal(colorCssOf('#AbCdEf'), '#AbCdEf');
	assert.equal(colorCssOf(''), colorCssOf('grey'));
	assert.equal(nameNextOf('Tag', ['Read later']), 'Tag 2');
	assert.equal(nameNextOf('Tag', ['Tag 2', 'x']), 'Tag 3');
	assert.equal(urlIsOpenable('https://a.example/'), true);
	assert.equal(urlIsOpenable('chrome://settings'), false);
	assert.equal(urlIsOpenable('javascript:alert(1)'), false);
});

test('what search matched, marked; hits grouped by kind and gone to', () => {
	const matchList = [{ field: 'url', start: 13, end: 15 }, { field: 'title', start: 24, end: 26 }, { field: 'title', start: 0, end: 2 }];
	assert.deepEqual(markListOf(matchList, 'title'), [[0, 2], [24, 26]]);
	assert.deepEqual(markListOf(matchList, 'title', 10), [[0, 2]]);
	const hitList = [
		{ kind: 'node', id: 'k1', tree: { treeId: 't1' } },
		{ kind: 'tab', id: 'a', item: { windowId: 'w1' }, isTrashed: false },
		{ kind: 'tab', id: 'b', item: { windowId: 'w1' }, isTrashed: true },
	];
	assert.deepEqual(hitGroupListOf(hitList).map((group) => [group.kind, group.hitList.length]), [['tab', 2], ['node', 1]]);
	assert.deepEqual(hitPlaceOf(hitList[1]), { kind: PLACE_WINDOW, id: 'w1' });
	assert.deepEqual(hitPlaceOf(hitList[2]), { kind: PLACE_TRASH, id: '' });
	assert.deepEqual(hitPlaceOf(hitList[0]), { kind: PLACE_TREE, id: 't1' });
	assert.equal(PLACE_BOOKMARKS, 'bookmarks');
});

test('a refusal is said in plain words; search off is told from search away', () => {
	assert.equal(refusalOf({ code: 0 }).text, '');
	assert.match(refusalOf({ code: -8, message: 'x', data: { reason: 'nameTaken' } }).text, /Another tag/);
	assert.match(refusalOf({ code: -10, message: 'a cloud keeps 500 tags at most', data: { limit: 'tagCountMax' } }).text, /500 tags/);
	assert.equal(refusalOf({ code: -1, message: 'name is a text' }).text, 'name is a text');
	const off = { code: -4, message: 'unavailable', data: { reason: 'infraUnavailable' } };
	assert.equal(searchRefusalOf(off).state, 'off');
	assert.equal(searchRefusalOf(off, { isIndexThere: true }).state, 'away');
	assert.equal(searchRefusalOf({ code: -4, data: { reason: 'engineUnreachable' } }).state, 'away');
	assert.equal(searchRefusalOf({ code: -1, message: 'query is a text' }).state, 'error');
});

test('the columns fit the box: shares of its width, the least kept, those that may go left out when narrow', () => {
	const columnList = [
		{ id: 'title', label: 'Title', share: 3, min: 200 },
		{ id: 'url', label: 'Address', share: 3, min: 160 },
		{ id: 'tags', label: 'Tags', share: 2, min: 110, dropRank: 2 },
		{ id: 'added', label: 'Added', share: 2, min: 160, dropRank: 1 },
	];
	const wide = columnListFit(columnList, 1000);
	assert.deepEqual(wide.map((one) => one.width), [311, 271, 184, 234]);
	assert.ok(wide.reduce((sum, one) => sum + one.width, 0) <= 1000);
	assert.deepEqual(columnListFit(columnList, 560).map((one) => one.id), ['title', 'url', 'added']);
	assert.deepEqual(columnListFit(columnList, 300).map((one) => [one.id, one.width]), [['title', 200], ['url', 160]]);
});
