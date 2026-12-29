import test from 'node:test';
import assert from 'node:assert/strict';
import { API, TEMPLATE_INDEX, TEMPLATE_NAME, listAllRead, tabUtilsApiBuild, transportAccountBuild } from './tab-utils-api.js';

// a service layer of a page, made up: what it was asked, and answers given by the test
function serviceStoreMake({ answerOf, jobList = [], instanceList = [] } = {}) {
	const asked = [];
	const store = {
		asked,
		ensureCount: 0,
		instanceOfTemplateEnsure: async (templateName) => {
			store.ensureCount += 1;
			return { code: 0, data: { serviceId: 's1', template: { name: templateName } } };
		},
		apiCall: async (target, api, params) => {
			asked.push({ target, api, params });
			return answerOf ? answerOf(api, params) : { code: 0, data: {} };
		},
		jobGet: async () => jobList.shift() ?? { code: 0, data: { job: { status: 'done', result: { code: 0, data: { done: true } } } } },
		requireGet: (templateName) => (templateName === TEMPLATE_NAME ? { state: { backendId: 'desk' } } : undefined),
		backendGet: (backendId) => (backendId === 'desk' ? { state: { instanceList } } : undefined),
		instanceCreate: async (input) => {
			asked.push({ api: 'instanceCreate', params: input });
			return { code: 0, data: { serviceId: 'i1' } };
		},
	};
	return store;
}

test('the cloud of the account is made once, then every api is asked by the name of the template', async () => {
	const serviceStore = serviceStoreMake();
	const api = tabUtilsApiBuild(transportAccountBuild({ serviceStore }));
	await api.cloudGet();
	await api.windowMove(['w1', 'w2'], 0);
	await api.tabMove('t1', 'w2');
	assert.equal(serviceStore.ensureCount, 1);
	assert.deepEqual(serviceStore.asked.map((one) => one.api), [API.cloudGet, API.windowMove, API.tabMove]);
	assert.deepEqual(serviceStore.asked[0].target, { templateName: TEMPLATE_NAME });
	assert.deepEqual(serviceStore.asked[1].params, { windowIdList: ['w1', 'w2'], index: 0 });
	// an index that is absent is not sent: the end
	assert.deepEqual(serviceStore.asked[2].params, { tabIdList: ['t1'], windowId: 'w2' });
});

test('an api answering a job is read until the job is done, its progress told', async () => {
	const serviceStore = serviceStoreMake({
		answerOf: () => ({ code: 0, data: { job: { serviceId: 's1', jobId: 'j1', status: 'queued' } } }),
		jobList: [
			{ code: 0, data: { job: { status: 'running', progress: 0.5, progressMessage: '3 of 6 removed' } } },
			{ code: 0, data: { job: { status: 'done', result: { code: 0, data: { treeId: 'b1', nodeRemovedCount: 6 } } } } },
		],
	});
	const progressList = [];
	const transport = transportAccountBuild({ serviceStore, sleep: async () => {} });
	const result = await tabUtilsApiBuild(transport).treeRemove('b1', { onProgress: (fraction, message) => progressList.push([fraction, message]) });
	assert.deepEqual(result, { code: 0, message: '', data: { treeId: 'b1', nodeRemovedCount: 6 } });
	assert.deepEqual(progressList, [[0.5, '3 of 6 removed']]);
	assert.deepEqual(serviceStore.asked[0].params, { treeId: 'b1' });
});

test('a list of many pages is read whole', async () => {
	const pageList = [{ code: 0, data: { tabList: [1, 2], total: 3, cursor: '2' } }, { code: 0, data: { tabList: [3], total: 3, cursor: '' } }];
	const cursorList = [];
	const read = await listAllRead(async (cursor) => { cursorList.push(cursor); return pageList.shift(); }, 'tabList');
	assert.deepEqual(read.data, { list: [1, 2, 3], total: 3 });
	assert.deepEqual(cursorList, [null, '2']);
	const failed = await listAllRead(async () => ({ code: -3, message: 'no such window' }), 'tabList');
	assert.equal(failed.code, -3);
});

test('a refusal of making the cloud is answered, and asked again the next time', async () => {
	const serviceStore = serviceStoreMake();
	let isSignedIn = false;
	serviceStore.instanceOfTemplateEnsure = async () => (isSignedIn ? { code: 0, data: { serviceId: 's1' } } : { code: -7, message: 'sign in' });
	const api = tabUtilsApiBuild(transportAccountBuild({ serviceStore }));
	assert.equal((await api.tagList()).code, -7);
	assert.equal(serviceStore.asked.length, 0);
	isSignedIn = true;
	assert.equal((await api.tagList()).code, 0);
	assert.equal(serviceStore.asked.length, 1);
});

test('search names its kinds only when some are chosen', async () => {
	const serviceStore = serviceStoreMake();
	const api = tabUtilsApiBuild(transportAccountBuild({ serviceStore }));
	await api.search('py');
	await api.search('py', { kindList: ['tab'], isTrashIncluded: true, offset: 50 });
	assert.deepEqual(serviceStore.asked[0].params, { query: 'py', isTrashIncluded: false, limit: 50, offset: 0 });
	assert.deepEqual(serviceStore.asked[1].params, { query: 'py', kindList: ['tab'], isTrashIncluded: true, limit: 50, offset: 50 });
});

test('the index space of the account: whether it is there and ready, and made at the backend of the cloud', async () => {
	const none = tabUtilsApiBuild(transportAccountBuild({ serviceStore: serviceStoreMake({ instanceList: [{ template: { name: TEMPLATE_NAME }, dependencyStatusList: [{ name: TEMPLATE_INDEX, status: 'unavailable' }] }] }) }));
	assert.deepEqual(none.infraStateGet(), { isThere: false, isReady: false, message: '' });
	const serviceStore = serviceStoreMake({ instanceList: [
		{ template: { name: TEMPLATE_NAME }, dependencyStatusList: [{ name: TEMPLATE_INDEX, status: 'available', serviceId: 'i1' }] },
		{ template: { name: TEMPLATE_INDEX }, status: 'ready', message: '' },
	] });
	const api = tabUtilsApiBuild(transportAccountBuild({ serviceStore }));
	assert.deepEqual(api.infraStateGet(), { isThere: true, isReady: true, message: '' });
	await api.infraMake();
	assert.deepEqual(serviceStore.asked.at(-1), { api: 'instanceCreate', params: { backendId: 'desk', templateName: TEMPLATE_INDEX } });
});
