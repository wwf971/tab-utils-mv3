import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseHTML } from 'linkedom';

import { pageReadBuild, readInfo } from '../../core/page-read.js';
import { fakeCloudBuild } from '../../test/fake-cloud.mjs';
import { fixtureHtml, fixtureRecipe } from '../../test/fixture.mjs';
import { WorkbenchStore } from '../workbench/WorkbenchStore.js';
import { extensionHostBuild, extensionHostIs } from './extension-host.js';

// The workbench as the extension hosts it: what it asks of the plugins by their messages, with a
// browser made up for the test (the plugins themselves are tested in a real one:
// /plugin/page-extract/test-browser).

// a browser whose extension answers the messages of the plugin host as it is told to
function chromeFake({ answerOf, tabList = [] }) {
	const sentList = [];
	return {
		sentList,
		chrome: {
			runtime: {
				id: 'abcdefghijklmnop',
				lastError: null,
				sendMessage: (message, callback) => { sentList.push(message); Promise.resolve(answerOf(message)).then(callback); },
				getURL: (rest) => `chrome-extension://abcdefghijklmnop/${rest}`,
				onMessage: { addListener: () => {}, removeListener: () => {} },
			},
			tabs: {
				query: async () => tabList,
				get: async (tabId) => { const tab = tabList.find((one) => one.id === tabId); if (!tab) throw new Error('no tab'); return tab; },
			},
			storage: { onChanged: { addListener: () => {}, removeListener: () => {} } },
		},
	};
}

const TAB_LIST = [
	{ id: 7, title: 'Tide tables for a rowing trip', url: 'https://chat.example.org/c/tide-tables', windowId: 1, active: true },
	{ id: 8, title: 'Extensions', url: 'chrome://extensions/', windowId: 1, active: false },
];

test('a page of the web is not taken for a page of the extension', () => {
	assert.equal(extensionHostIs(), false);
});

test('the tabs that can be captured are the pages of the web', async () => {
	const fake = chromeFake({ answerOf: () => ({ code: 0 }), tabList: TAB_LIST });
	globalThis.chrome = fake.chrome;
	const host = extensionHostBuild();
	assert.deepEqual((await host.tabSource.tabListGet()).map((tab) => tab.tabId), [7]);
	assert.equal(await host.tabSource.tabGet(8), null);
	assert.equal(await host.tabSource.tabGet(99), null);
	delete globalThis.chrome;
});

test('a tab is captured by Page Capture into the tab cloud, and what went wrong is said', async () => {
	let job = { jobId: 'j1', state: 'done', errorText: '', resultList: [{ destinationId: 'tab-cloud', state: 'done', captureId: 'c001', message: '' }] };
	let started = { code: 0, data: { jobList: [{ jobId: 'j1' }] } };
	const fake = chromeFake({ tabList: TAB_LIST, answerOf: (message) => {
		if (message.method === 'captureStart') return started;
		if (message.method === 'jobWait') return { code: 0, data: { jobList: [job] } };
		return { code: 0 };
	} });
	globalThis.chrome = fake.chrome;
	const host = extensionHostBuild();
	const tab = await host.tabSource.tabGet(7);
	assert.deepEqual(await host.tabSource.tabCapture(tab), { code: 0, message: '', data: { captureId: 'c001', pageText: '', isPagePartly: false } });
	const start = fake.sentList.find((one) => one.method === 'captureStart');
	assert.equal(start.pluginId, 'page-capture');
	assert.deepEqual(start.params.destinationIdList, ['tab-cloud'], 'kept in the cloud: nothing is downloaded');
	assert.equal(start.params.isTabClosed, false);
	assert.equal(start.params.tabList[0].tabSourceId, 7);

	job = { jobId: 'j1', state: 'failed', errorText: 'The page did not answer', resultList: [] };
	assert.match((await host.tabSource.tabCapture(tab)).message, /did not answer/);
	started = { code: -4, message: 'off', data: { reason: 'pluginOff' } };
	const off = await host.tabSource.tabCapture(tab);
	assert.equal(off.data.reason, 'captureOff');
	assert.match(off.message, /not allowed yet/);
	delete globalThis.chrome;
});

test('the cloud is asked through the plugin, and says why it cannot be', async () => {
	let state = { code: 0, data: { isReady: true, reason: '', userName: 'ada', endpointUrl: 'https://cloud.example.org', message: '' } };
	const fake = chromeFake({ answerOf: (message) => {
		if (message.method === 'cloudState') return state;
		if (message.method === 'cloudApi') return { code: 0, message: '', data: { api: message.params.api, params: message.params.params } };
		return undefined;
	} });
	globalThis.chrome = fake.chrome;
	const host = extensionHostBuild();
	assert.deepEqual(await host.transport.call('targetList', { a: 1 }), { code: 0, message: '', data: { api: 'targetList', params: { a: 1 } } });
	assert.equal(fake.sentList[0].pluginId, 'page-extract');
	assert.equal((await host.stateGet()).userName, 'ada');
	state = { code: 0, data: { isReady: false, reason: 'signedOut', message: 'Not signed in' } };
	assert.deepEqual([(await host.stateGet()).isReady, (await host.stateGet()).reason], [false, 'signedOut']);
	state = { code: -4, message: 'off', data: { reason: 'pluginOff' } };
	assert.equal((await host.stateGet()).reason, 'pluginOff');
	state = undefined;
	assert.equal((await host.stateGet()).reason, 'down', 'an extension that answers nothing is not reached');
	delete globalThis.chrome;
});

test('a tab extracted: captured, shown as its capture, its recipes run until one passes', async () => {
	const { api, cloud } = fakeCloudBuild();
	const capture = { captureId: 'c001', title: 'Tide tables for a rowing trip', url: 'https://chat.example.org/c/tide-tables', timeCaptureMs: 1798450000000, zoneMin: 540, sizeByte: 2300 };
	const read = pageReadBuild(parseHTML(fixtureHtml()).document);
	const capturedList = [];
	const tabSource = {
		tabListGet: async () => [],
		tabGet: async (tabId) => (tabId === '7' ? { tabId: 7, title: capture.title, url: capture.url } : null),
		tabCapture: async (tab) => {
			capturedList.push(tab.tabId);
			cloud.captureList.push(capture);
			return { code: 0, message: '', data: { captureId: capture.captureId } };
		},
	};
	const store = new WorkbenchStore({ api, storage: { getItem: () => null, setItem: () => {} }, tabSource });
	// the page of the capture, as the browser would read it from the cloud
	store.pageByCaptureId.set(capture.captureId, { read, info: { ...readInfo(read), sizeByte: 2300 } });
	await store.load();
	store.editingSet(true);
	const target = await store.targetCreate({ name: 'Example Chat', urlPatternList: ['https://chat.example.org/*'] });
	await store.recipeSave({ targetId: target.data.targetId, name: 'Fits', content: fixtureRecipe() });
	await store.recipeSave({ targetId: target.data.targetId, name: 'An old build', content: { kind: 'chat', fit: [{ select: '[data-old]' }], message: [{ role: 'user', select: '[data-old]' }] } });

	store.placeApply('tab:7');
	assert.equal(store.tabState.status, 'capturing');
	// the place is asked for twice (a page drawn twice): the tab is captured once
	const again = await store.tabExtract('7');
	assert.equal(again.code, -8);
	while (store.place.kind === 'tab' || store.autoRunCaptureId || !store.result) await new Promise((resolve) => setTimeout(resolve, 5));
	assert.deepEqual(capturedList, [7]);
	assert.deepEqual([store.place.kind, store.place.id], ['capture', 'c001'], 'the tab became its capture');
	assert.equal(store.result.check.isPassed, true);
	assert.equal(store.result.source.name, 'Fits', 'the recipe that passed is the one shown, though one that does not fit was tried first');
	assert.equal(cloud.recipeList.every((recipe) => recipe.runList.length === 1), true, 'each run was told');
	assert.equal(store.tabState.status, 'idle');

	// a tab that is gone, and a workbench that captures nothing
	store.placeApply('tab:99');
	while (store.tabState.status === 'capturing') await new Promise((resolve) => setTimeout(resolve, 5));
	assert.equal(store.tabState.status, 'error');
	assert.match(store.tabState.message, /no longer open/);
	const plain = new WorkbenchStore({ api, storage: { getItem: () => null, setItem: () => {} } });
	assert.equal((await plain.tabExtract('7')).code, -8);
});

test('a starter recipe mended here is offered to a cloud that holds its earlier form', async () => {
	const { STARTER_LIST, starterMendOf } = await import('../workbench/starter.js');
	const [starter] = STARTER_LIST;
	const { api, cloud } = fakeCloudBuild();
	const store = new WorkbenchStore({ api, storage: { getItem: () => null, setItem: () => {} } });
	await store.load();
	store.editingSet(true);
	const target = await store.targetCreate(starter.target);
	const saved = await store.recipeSave({ targetId: target.data.targetId, name: 'x', content: starter.recipe.contentBeforeList[0] });
	assert.equal(starterMendOf(starter.recipe.contentBeforeList[0]).id, 'chatgpt');
	assert.equal(starterMendOf(starter.recipe.content), null, 'the one of now is not mended');
	assert.equal(starterMendOf({ ...starter.recipe.contentBeforeList[0], area: 'main' }), null, 'nor one that a person changed');
	assert.equal((await store.starterMend(saved.data.recipeId)).code, 0);
	assert.deepEqual([JSON.parse(cloud.recipeList[0].content), cloud.recipeList[0].version], [JSON.parse(JSON.stringify(starter.recipe.content)), 2]);
	assert.equal((await store.starterMend(saved.data.recipeId)).code, -3);
});

test('things are removed one, several or all together, with what the person lets go with them', async () => {
	const captureOf = (id, host) => ({ captureId: id, title: id, url: `https://${host}/c/${id}`, timeCaptureMs: 1798450000000, zoneMin: 540, sizeByte: 10 });
	const { api, cloud } = fakeCloudBuild({ captureList: [captureOf('c1', 'chat.example.org'), captureOf('c2', 'chat.example.org'), captureOf('c3', 'other.example.org')] });
	const store = new WorkbenchStore({ api, storage: { getItem: () => null, setItem: () => {} } });
	await store.load();
	assert.equal((await store.thingRemove({ captureIdList: ['c1'] })).code, -8, 'nothing is removed while Edit is off');
	store.editingSet(true);
	const target = (await store.targetCreate({ name: 'Example Chat', urlPatternList: ['https://chat.example.org/*'] })).data.targetId;
	const recipe = (await store.recipeSave({ targetId: target, name: 'one', content: fixtureRecipe() })).data.recipeId;
	await store.recipeSave({ targetId: target, name: 'two', content: fixtureRecipe() });
	const extractOf = (id, captureId, recipeId) => ({ extractId: id, captureId, recipeId, recipe: recipeId ? { recipeId } : null, title: id });
	cloud.extractList.push(extractOf('e1', 'c1', recipe), extractOf('e2', 'c2', null), extractOf('e3', 'c3', recipe), extractOf('e4', 'c3', null));
	await store.load();

	// what hangs on each: a task has its recipes, its pages, what was found on them or by them
	const held = store.thingHeldBy('target', [target]);
	assert.deepEqual([held.recipeIdList.length, held.captureIdList, held.extractIdList], [2, ['c1', 'c2'], ['e1', 'e2', 'e3']]);
	assert.deepEqual(store.thingHeldBy('capture', ['c1']).extractIdList, ['e1']);
	assert.deepEqual(store.thingHeldBy('recipe', [recipe]).extractIdList, ['e1', 'e3']);
	assert.deepEqual(store.thingHeldBy('extract', ['e1']), { recipeIdList: [], captureIdList: [], extractIdList: [] });

	// ticks: those of the rows that are still there
	store.pickSet('t', ['c1', 'gone']);
	store.pickToggle('t', 'c2');
	assert.deepEqual(store.pickOf('t', store.captureList, 'captureId'), ['c1', 'c2']);

	// one another window removed meanwhile is no failure; the page shown goes back to its list
	store.placeApply('capture:c1');
	cloud.captureList = cloud.captureList.filter((one) => one.captureId !== 'c2');
	const answer = await store.thingRemove({ captureIdList: ['c1', 'c2'], extractIdList: ['e1'] });
	assert.equal(answer.code, 0);
	assert.deepEqual([cloud.captureList.map((one) => one.captureId), cloud.extractList.map((one) => one.extractId)], [['c3'], ['e2', 'e3', 'e4']]);
	assert.deepEqual([store.place.kind, store.notice.text], ['captures', 'Removed 1 result, 1 single HTML file']);

	// a task with its recipes, and the rest of the results
	store.placeApply(`target:${target}`);
	await store.thingRemove({ targetIdList: [target], extractIdList: store.thingIdListAll('extract') });
	assert.deepEqual([cloud.targetList.length, cloud.recipeList.length, cloud.extractList.length, store.place.kind], [0, 0, 0, 'targets']);
	assert.equal(store.notice.text, 'Removed 3 results, 1 extract task, 2 recipes');
	assert.deepEqual(store.keptList.map((one) => one.count), [1, 0, 0, 0]);
});

test('the html of a capture has the name the extension gives a download', async () => {
	const { captureFileName } = await import('../workbench/extract-format.js');
	assert.equal(captureFileName({ title: 'Tides: a/b?', timeCaptureMs: Date.UTC(2026, 11, 28, 13, 22, 56), zoneMin: 540 }), 'Tides a b (2026-12-28 22.22.56 +09).html');
	assert.equal(captureFileName({ title: '', timeCaptureMs: Date.UTC(2026, 11, 28, 13, 22, 56), zoneMin: 330 }), 'page (2026-12-28 18.52.56 +0530).html');
});

test('a starter is added by one press: its target, its recipe as a draft, and it reads a page of its site', async () => {
	const { STARTER_LIST, starterListMissing, starterOfUrl } = await import('../workbench/starter.js');
	assert.equal(starterOfUrl('https://chatgpt.com/c/abc')?.id, 'chatgpt');
	assert.equal(starterOfUrl('https://chat.example.org/c/abc'), null);
	const { api, cloud } = fakeCloudBuild();
	const store = new WorkbenchStore({ api, storage: { getItem: () => null, setItem: () => {} } });
	await store.load();
	assert.equal((await store.starterAdd('chatgpt')).code, -8, 'nothing is added while Edit is off');
	store.editingSet(true);
	const added = await store.starterAdd('chatgpt');
	assert.equal(added.code, 0);
	assert.deepEqual(cloud.targetList.map((one) => one.name), ['ChatGPT']);
	assert.deepEqual([cloud.recipeList[0].targetId, cloud.recipeList[0].stateList.at(-1).state], [added.data.targetId, 'draft']);
	assert.deepEqual(starterListMissing(store.targetList), []);
	assert.equal((await store.starterAdd('nope')).code, -3);
	// the recipe of the starter, on a page built the way it says (made up: the marks alone are the site's)
	const { recipeRun } = await import('../../core/recipe-run.js');
	const html = `<html><head><title>t</title></head><body><main>
		<section data-turn-key="1"><h4 data-conversation-role="user" class="sr-only"><span>You said:</span></h4><div data-user-message-bubble="true"><div>hello\nthere</div></div><button>Copy</button></section>
		<section data-turn-key="2"><h4 data-conversation-role="assistant" class="sr-only"><span>It said:</span></h4><div data-response-body="true"><p>An answer.</p>
			<div data-code-block="true" data-language="json"><div data-markdown-copy="exclude"><span>json</span><button>Copy</button></div><div data-code-block-source="true"><code data-language="json">{ "a": 1 }</code></div></div></div></section>
		</main></body></html>`;
	const run = recipeRun(pageReadBuild(parseHTML(html).document), STARTER_LIST[0].recipe.content);
	assert.equal(run.data.check.isPassed, true, JSON.stringify(run.data.check.itemList));
	assert.equal(run.data.chat.messageList[1].text, 'An answer.\n\n```json\n{ "a": 1 }\n```');
});
