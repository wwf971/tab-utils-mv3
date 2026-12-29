import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseHTML } from 'linkedom';

import { pageReadBuild, readInfo } from '../../core/page-read.js';
import { fixtureHtml, fixtureRecipe } from '../../test/fixture.mjs';
import { fakeCloudBuild } from '../../test/fake-cloud.mjs';
import { WorkbenchStore } from '../workbench/WorkbenchStore.js';
import { EXTRACT_SYSTEM_TEXT, extractContextTextGet, extractToolListBuild } from './extract-tool.js';

// The tools of the assistant, run in the order an assistant runs them, on the workbench itself
// (its store, over a cloud in memory) and a made-up chat page: what a model would be answered.

const CAPTURE = { captureId: 'c001', title: 'Tide tables for a rowing trip', url: 'https://chat.example.org/c/tide-tables', timeCaptureMs: 1798450000000, zoneMin: 540, sizeByte: 2300 };

async function benchMake({ isEditing = true, confirm = null } = {}) {
	const { api, cloud } = fakeCloudBuild({ captureList: [CAPTURE] });
	const store = new WorkbenchStore({ api, storage: { getItem: () => null, setItem: () => {} } });
	// the page of the capture, read as a browser would read it
	const read = pageReadBuild(parseHTML(fixtureHtml()).document);
	store.pageByCaptureId.set(CAPTURE.captureId, { read, info: { ...readInfo(read), sizeByte: 2300 } });
	await store.load();
	store.editingSet(isEditing);
	const toolList = extractToolListBuild({ host: store, confirm });
	const run = (name, args) => Promise.resolve(toolList.find((tool) => tool.name === name).run(args ?? {}));
	return { store, cloud, toolList, run };
}

test('every tool says what it is and takes an object', async () => {
	const { toolList } = await benchMake();
	assert.equal(new Set(toolList.map((tool) => tool.name)).size, toolList.length);
	for (const tool of toolList) {
		assert.ok(tool.description.length > 40, tool.name);
		assert.equal(tool.parameters.type, 'object', tool.name);
		assert.ok(['look', 'show', 'run', 'write', 'delete'].includes(tool.kind), tool.name);
	}
	assert.ok(EXTRACT_SYSTEM_TEXT.includes('draft') && EXTRACT_SYSTEM_TEXT.includes('proven'));
	// what all of it costs a model to read, before anything is said
	assert.ok(JSON.stringify(toolList.map((tool) => [tool.name, tool.description, tool.parameters])).length + EXTRACT_SYSTEM_TEXT.length < 40000);
});

test('an assistant reads a page in parts, writes a recipe, proves it and keeps what it found', async () => {
	const { store, cloud, run } = await benchMake();
	const state = await run('workbenchState');
	assert.ok(state.data.now.includes('no page is open'));
	assert.equal(state.data.pageCount, 1);
	const opened = await run('pageOpen', { pageId: CAPTURE.captureId });
	assert.equal(opened.code, 0);
	assert.deepEqual(opened.data.taskList, [], 'its address is of no extract task yet');
	assert.ok(opened.data.page.lineCount > 60);

	// the page, in parts
	const outline = await run('pageOutline', { depth: 5 });
	assert.ok(outline.data.text.includes('data-turn-key=t1'));
	assert.ok(outline.data.text.length < 4000, 'the shape of a page is small');
	const find = await run('pageFind', { selector: '[data-response-body]' });
	assert.equal(find.data.total, 2);
	const lines = await run('pageLines', { from: find.data.foundList[0].line, to: find.data.foundList[0].line + 12 });
	assert.ok(lines.data.text.includes('<p>'));
	assert.equal((await run('pageSearch', { query: 'You said' })).data.total, 2);
	assert.ok((await run('pageText', { line: find.data.foundList[1].line })).data.text.startsWith('On Tuesday'));

	// a first try misses things, and the report says which
	const weak = { kind: 'chat', area: '[data-turn-key]', message: [{ role: 'user', select: '[data-user-message-bubble=true]', content: 'text' }, { role: 'assistant', select: '[data-response-body]' }] };
	const first = await run('recipeTry', { recipe: weak });
	assert.equal(first.code, 0);
	assert.equal(first.data.isPassed, false);
	assert.ok(first.data.checkList.some((line) => line.startsWith('NOT OK')));
	assert.ok(first.data.uncoveredList.some((one) => one.text === 'You said:' && one.line > 0));
	assert.ok(JSON.stringify(first.data).length < 9000, 'a report is read whole: it is small');
	assert.equal(cloud.callList.includes('recipeRunKeep'), false, 'a try is told to nobody');
	assert.equal((await run('recipeTry', { recipe: { kind: 'chat', message: [{ role: 'user', select: 'div[' }] } })).code, -1);

	// mended, it passes; saved under an extract task made for the address, run, proven, kept
	const good = fixtureRecipe();
	assert.equal((await run('recipeTry', { recipe: good })).data.isPassed, true);
	assert.equal((await run('recipeSave', { name: 'Turns', recipe: good })).code, -1, 'a new recipe names its extract task');
	const target = await run('taskCreate', { name: 'Example Chat', description: 'the chats of chat.example.org', urlPatternList: ['https://chat.example.org/*'] });
	assert.equal(target.code, 0);
	assert.equal(store.targetListOfCapture(store.captureGet(CAPTURE.captureId)).length, 1, 'the page is of the extract task now');
	const saved = await run('recipeSave', { taskId: target.data.taskId, name: 'Turns by data-turn-key', description: 'the build with data-turn-key', recipe: good });
	assert.equal(saved.code, 0);
	assert.deepEqual([saved.data.state, saved.data.version], ['draft', 1]);
	assert.equal(cloud.recipeList[0].by, 'assistant');
	assert.equal(Object.keys(JSON.parse(cloud.recipeList[0].content))[0], 'kind', 'its parts are kept in the order they are read in');
	const refused = await run('recipeStateSet', { recipeId: saved.data.recipeId, state: 'proven' });
	assert.equal(refused.code, -8);
	assert.ok(refused.message.includes('run it on a page first'));
	const ran = await run('recipeRun', { recipeId: saved.data.recipeId });
	assert.equal(ran.code, 0);
	assert.equal(ran.data.isPassed, true);
	assert.equal(ran.data.isRunKept, true);
	assert.equal(ran.data.messageList.length, 4);
	const proven = await run('recipeStateSet', { recipeId: saved.data.recipeId, state: 'proven', note: 'every message read' });
	assert.equal(proven.data.state, 'proven');
	assert.equal(cloud.recipeList[0].stateList[1].by, 'assistant');
	assert.equal(cloud.recipeList[0].stateList[1].captureId, CAPTURE.captureId);
	const changed = await run('recipeSave', { recipeId: saved.data.recipeId, recipe: { ...good, drop: ['button'] } });
	assert.equal(changed.code, -8);
	assert.ok(changed.message.includes('set it back to draft'));
	const kept = await run('resultKeep');
	assert.equal(kept.code, 0);
	assert.equal(cloud.extractList[0].by, 'recipe');
	assert.equal(cloud.extractList[0].recipeVersion, 1);
	assert.equal(cloud.extractList[0].content.messageList.length, 4);
	assert.equal(cloud.extractList[0].content.url, CAPTURE.url);
	assert.equal((await run('resultKeep')).data.isKeptBefore, true, 'kept once');
	assert.equal(cloud.extractList.length, 1);
	assert.ok((await run('recipeList', { taskId: target.data.taskId })).data.recipeList[0].lastRun.isPassed);
	assert.ok((await run('recipeGet', { recipeId: saved.data.recipeId })).data.content.message.length === 2);
});

test('a page is extracted without a recipe: pointed at, or typed and checked', async () => {
	const { cloud, run } = await benchMake();
	await run('pageOpen', { pageId: CAPTURE.captureId });
	const user = (await run('pageFind', { selector: '[data-user-message-bubble=true]' })).data.foundList;
	const answer = (await run('pageFind', { selector: '[data-response-body]' })).data.foundList;
	const pointed = await run('extractByLines', {
		messageList: [{ role: 'user', line: user[0].line, content: 'text' }, { role: 'assistant', line: answer[0].line }, { role: 'user', line: user[1].line, content: 'text' }, { role: 'assistant', line: answer[1].line }],
		drop: ['[data-markdown-copy=exclude]', '.katex-html'], block: [{ select: '.katex', as: 'math', isInline: true, text: { select: 'annotation' } }],
	});
	assert.equal(pointed.code, 0);
	assert.equal(pointed.data.isPassed, true, JSON.stringify(pointed.data.checkList));
	assert.equal(pointed.data.messageList[3].begins.startsWith('On Tuesday it is 06:25.'), true);
	assert.equal((await run('extractByLines', { messageList: [{ role: 'user', line: 99999 }] })).code, -1);
	const kept = await run('resultKeep', { note: 'pointed at' });
	assert.equal(kept.code, 0);
	assert.equal(cloud.extractList[0].by, 'assistant');
	assert.equal(cloud.extractList[0].recipeId, null);

	const typed = await run('extractWrite', { messageList: [{ role: 'user', text: 'And on Tuesday?' }, { role: 'assistant', text: 'On Tuesday it is **06:25**, I promise.' }] });
	assert.equal(typed.code, 0);
	assert.equal(typed.data.isPassed, false, 'words that do not stand on the page are told');
	assert.deepEqual(typed.data.lostList.map((one) => one.word), ['promise'], 'the word that was made up, and no word the page holds');
	assert.equal((await run('extractWrite', { messageList: [{ role: 'user', text: 'And on Tuesday?' }, { role: 'assistant', text: 'On Tuesday it is 06:25.' }] })).data.isPassed, true);
});

test('with Edit off an assistant looks and runs, and is told why nothing is kept', async () => {
	const { cloud, run, store } = await benchMake({ isEditing: false });
	await run('pageOpen', { pageId: CAPTURE.captureId });
	assert.equal((await run('recipeTry', { recipe: fixtureRecipe() })).data.isPassed, true);
	const refused = await run('taskCreate', { name: 'Example Chat', urlPatternList: ['https://chat.example.org/*'] });
	assert.equal(refused.code, -8);
	assert.ok(refused.message.includes('Edit is off'));
	assert.equal((await run('resultKeep')).code, -8);
	assert.equal(cloud.targetList.length + cloud.extractList.length, 0);
	assert.ok(extractContextTextGet({ host: store, confirm: null }).includes('Edit is off'));
});

test('removing a recipe is always asked about first; saving only when the person says so', async () => {
	const asked = { write: false };
	const { run, toolList, cloud } = await benchMake({ confirm: { isAsked: (kind) => kind === 'delete' || asked[kind] === true } });
	await run('pageOpen', { pageId: CAPTURE.captureId });
	const target = await run('taskCreate', { name: 'Example Chat', urlPatternList: ['https://chat.example.org/*'] });
	const saved = await run('recipeSave', { taskId: target.data.taskId, name: 'Turns', recipe: fixtureRecipe() });
	const tool = (name) => toolList.find((one) => one.name === name);
	const ask = tool('recipeRemove').confirmGet({ recipeId: saved.data.recipeId });
	assert.equal(ask.isDanger, true);
	assert.ok(ask.title.includes('Turns'));
	assert.equal(tool('recipeSave').confirmGet({ name: 'x' }), null);
	asked.write = true;
	assert.ok(tool('recipeSave').confirmGet({ name: 'x' }).title.includes('x'));
	assert.equal(tool('pageOutline').confirmGet, undefined);
	assert.equal((await run('recipeRemove', { recipeId: saved.data.recipeId })).code, 0);
	assert.equal(cloud.recipeList.length, 0);
	assert.equal((await run('recipeRemove', { recipeId: saved.data.recipeId })).code, -3);
});
