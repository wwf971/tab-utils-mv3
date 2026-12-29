// The tab cloud as the console asks it: one function per thing it does. THIS IS THE ONE PLACE the
// names of the apis of the service template "tab-utils" are written in the package (the provider
// declares them: ../../../backend_aws/backend/tab_cloud_service.py; what each does:
// backend_aws/backend/tab_cloud.py).
//
// How it asks (a transport: { kind, call(api, params) -> { code, message, data }, callJob, ... }):
//
//   the account   transportAccountBuild({ serviceStore, templateName })
//                 the one cloud of the account signed in, through the service layer of the page (the
//                 backend service subsystem its .doc-page/service.yaml names). The cloud is made the
//                 first time it is asked for (one per account). Beside it, what the console asks of the
//                 account's index space (the infra service text-index): whether there is one, and one
//                 made when the person turns search on
//
// Pure: it is handed what asks, so it is tested with a made-up one (tab-utils-api.test.js).

export const TEMPLATE_NAME = 'tab-utils';
// the infra service the cloud finds things with (tab_cloud_index.py): an index space of the account
export const TEMPLATE_INDEX = 'text-index';

export const TRANSPORT_ACCOUNT = 'account';

export const API = Object.freeze({
	cloudGet: 'cloudGet',
	windowList: 'windowList', windowCreate: 'windowCreate', windowSet: 'windowSet', windowMove: 'windowMove',
	tabList: 'tabList', tabCreate: 'tabCreate', tabSet: 'tabSet', tabTag: 'tabTag', tabMove: 'tabMove',
	trash: 'trash', trashList: 'trashList', restore: 'restore', remove: 'remove',
	tagList: 'tagList', tagCreate: 'tagCreate', tagSet: 'tagSet', tagRemove: 'tagRemove',
	treeList: 'treeList', treeCreate: 'treeCreate', treeSet: 'treeSet', treeMove: 'treeMove', treeRemove: 'treeRemove',
	nodeList: 'nodeList', nodeCreate: 'nodeCreate', nodeSet: 'nodeSet', nodeMove: 'nodeMove', nodeRemove: 'nodeRemove', nodeImport: 'nodeImport',
	snapshotList: 'snapshotList', snapshotGet: 'snapshotGet', snapshotContentGet: 'snapshotContentGet', snapshotSet: 'snapshotSet', snapshotRemove: 'snapshotRemove',
	search: 'search', indexSync: 'indexSync',
});

// the kinds search finds (KIND_SEARCH_LIST of tab_cloud_row.py); a snapshot is never searched
export const KIND_WINDOW = 'window';
export const KIND_TAB = 'tab';
export const KIND_TAG = 'tag';
export const KIND_TREE = 'tree';
export const KIND_NODE = 'node';
export const KIND_SEARCH_LIST = Object.freeze([KIND_WINDOW, KIND_TAB, KIND_TAG, KIND_TREE, KIND_NODE]);

// the kinds of a thing of a bookmark tree (NODE_KIND_LIST)
export const NODE_FOLDER = 'folder';
export const NODE_BOOKMARK = 'bookmark';
export const NODE_SEPARATOR = 'separator';

const CODE_NOT_FOUND = -3;
const JOB_POLL_MS = 800;
const JOB_WAIT_MS = 10 * 60 * 1000;
// pages of a list read one after another at most (a window of 2000 tabs a page: far more than any)
const PAGE_COUNT_MAX = 50;

const fail = (code, message, data = null) => ({ code, message, data });

export function answerRead(result) {
	if (!result || typeof result.code !== 'number') return fail(-1, 'the service answered nothing that reads');
	return { code: result.code, message: String(result.message ?? ''), data: result.data ?? null };
}

// the instances of the account at the backend the page relies on for a template, as its service layer
// read them last: [{ serviceId, status, template: { name }, dependencyStatusList, … }]
function instanceListOf(serviceStore, templateName) {
	const require = serviceStore?.requireGet?.(templateName);
	const backend = serviceStore?.backendGet?.(require?.state?.backendId);
	return { backendId: require?.state?.backendId ?? '', instanceList: backend?.state?.instanceList ?? [] };
}

// the account signed in. serviceStore: the service layer of the page (DocServiceStore):
// instanceOfTemplateEnsure, apiCall, jobGet, instanceCreate, requireGet, backendGet, backendRefresh
export function transportAccountBuild({ serviceStore, templateName = TEMPLATE_NAME, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) {
	let instancePromise = null;
	const instanceEnsure = () => {
		if (!instancePromise) {
			instancePromise = Promise.resolve(serviceStore.instanceOfTemplateEnsure(templateName)).then((result) => {
				const answer = answerRead(result);
				// an answer that is none is asked again next time (signed out now, signed in later)
				if (answer.code !== 0) instancePromise = null;
				return answer;
			}, (error) => {
				instancePromise = null;
				return fail(-9, String(error?.message ?? error));
			});
		}
		return instancePromise;
	};
	const call = async (api, params) => {
		const instance = await instanceEnsure();
		if (instance.code !== 0) return instance;
		let result;
		try {
			result = answerRead(await serviceStore.apiCall({ templateName }, api, params ?? {}));
		} catch (error) {
			return fail(-9, String(error?.message ?? error));
		}
		// the cloud went (removed elsewhere): the next call makes it again
		if (result.code === CODE_NOT_FOUND && result.data?.reason === 'instanceMissing') instancePromise = null;
		return result;
	};
	// an api answered with a job (treeRemove, indexSync): read until it is done -> its own answer.
	// onProgress(fraction 0..1, message) while it runs
	const callJob = async (api, params, { onProgress } = {}) => {
		const called = await call(api, params);
		const job = called.data?.job ?? called.data;
		if (called.code !== 0 || !job || typeof job.jobId !== 'string') return called;
		const end = Date.now() + JOB_WAIT_MS;
		for (;;) {
			let read;
			try {
				read = answerRead(await serviceStore.jobGet(String(job.serviceId ?? ''), job.jobId));
			} catch (error) {
				return fail(-9, String(error?.message ?? error));
			}
			if (read.code !== 0) return read;
			const now = read.data?.job ?? read.data;
			if (now?.status === 'done' || now?.status === 'failed' || now?.status === 'error') return answerRead(now.result ?? fail(-1, now.progressMessage || 'the job ended without a result'));
			onProgress?.(Number(now?.progress) || 0, String(now?.progressMessage ?? ''));
			if (Date.now() > end) return fail(-6, 'the job did not end in time; it may still be running');
			await sleep(JOB_POLL_MS);
		}
	};
	// what the account has of an infra service the cloud relies on (text-index):
	//   { isThere: an instance of it is held, isReady: the cloud finds it ready, message }
	const infraStateGet = (name = TEMPLATE_INDEX) => {
		const held = instanceListOf(serviceStore, templateName).instanceList;
		const index = held.find((one) => one?.template?.name === name);
		const cloud = held.find((one) => one?.template?.name === templateName);
		const depend = (cloud?.dependencyStatusList ?? []).find((one) => one?.name === name);
		const isReady = depend ? depend.status === 'available' : index?.status === 'ready';
		return { isThere: Boolean(index), isReady: Boolean(index) && isReady, message: String(index?.message ?? '') };
	};
	// an instance of an infra service made for the account, at the backend of the cloud (the page's
	// service layer reads the backend again once it is made)
	const infraMake = async (name = TEMPLATE_INDEX) => {
		const { backendId } = instanceListOf(serviceStore, templateName);
		if (!backendId) return fail(-3, 'the page names no backend for the cloud');
		try {
			return answerRead(await serviceStore.instanceCreate({ backendId, templateName: name }));
		} catch (error) {
			return fail(-9, String(error?.message ?? error));
		}
	};
	return { kind: TRANSPORT_ACCOUNT, call, callJob, infraStateGet, infraMake, forget: () => { instancePromise = null; } };
}

// every page of a paged list, one after another -> { code, data: { list, total } }
//   pageGet(cursor) -> { code, data: { [listKey]: [...], total, cursor } }
export async function listAllRead(pageGet, listKey) {
	const list = [];
	let cursor = null;
	let total = 0;
	for (let count = 0; count < PAGE_COUNT_MAX; count++) {
		const result = await pageGet(cursor);
		if (result.code !== 0) return result;
		list.push(...(result.data?.[listKey] ?? []));
		total = Number(result.data?.total ?? list.length);
		cursor = result.data?.cursor || null;
		if (!cursor) break;
	}
	return { code: 0, message: '', data: { list, total } };
}

// an id list without what is no id
const idListOf = (value) => (Array.isArray(value) ? value : [value]).filter((one) => typeof one === 'string' && one);
// what a call names only when it is given
const given = (params) => Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined && value !== null));

// every api as a function, over a transport
export function tabUtilsApiBuild(transport) {
	const call = (api, params) => transport.call(api, params);
	return {
		transport,
		infraStateGet: () => transport.infraStateGet?.(TEMPLATE_INDEX) ?? { isThere: false, isReady: false, message: '' },
		infraMake: () => transport.infraMake?.(TEMPLATE_INDEX) ?? Promise.resolve(fail(-1, 'this page cannot make an index space')),

		// ------------------------------------------------------------------- the cloud
		cloudGet: () => call(API.cloudGet),

		// ------------------------------------------------------------ windows and tabs
		windowList: ({ isTrashIncluded = false } = {}) => call(API.windowList, { isTrashIncluded }),
		windowRename: (windowId, title) => call(API.windowSet, { windowId, title }),
		// windows put at index among the others (null: the end), in the order named
		windowMove: (windowIdList, index = null) => call(API.windowMove, given({ windowIdList: idListOf(windowIdList), index })),
		// one page of the tabs of a window, or of a tag (absent: of every window)
		tabPageGet: ({ windowId, tagId, cursor, limit } = {}) => call(API.tabList, given({ windowId, tagId, cursor, limit })),
		// every tab of a window, or of a tag -> { list, total }
		tabListAll: ({ windowId, tagId } = {}) => listAllRead((cursor) => call(API.tabList, given({ windowId, tagId, cursor })), 'tabList'),
		// how many tabs a tag is on: one row asked, its total read
		tabCountOfTag: async (tagId) => {
			const result = await call(API.tabList, { tagId, limit: 1 });
			return result.code === 0 ? { code: 0, message: '', data: { total: Number(result.data?.total ?? 0) } } : result;
		},
		// title, url, note: what is absent is kept
		tabSet: (tabId, { title, url, note } = {}) => call(API.tabSet, given({ tabId, title, url, note })),
		tabTag: (tabIdList, { addList = [], removeList = [] } = {}) => call(API.tabTag, { tabIdList: idListOf(tabIdList), tagIdAddList: idListOf(addList), tagIdRemoveList: idListOf(removeList) }),
		// tabs put into a window at index among those it shows (null: its end), in the order named
		tabMove: (tabIdList, windowId, index = null) => call(API.tabMove, given({ tabIdList: idListOf(tabIdList), windowId, index })),

		// ------------------------------------------------------------------- the trash
		trash: ({ windowIdList = [], tabIdList = [] } = {}) => call(API.trash, { windowIdList: idListOf(windowIdList), tabIdList: idListOf(tabIdList) }),
		trashList: () => call(API.trashList),
		restore: ({ windowIdList = [], tabIdList = [] } = {}) => call(API.restore, { windowIdList: idListOf(windowIdList), tabIdList: idListOf(tabIdList) }),
		// what is in the trash removed for good
		remove: ({ windowIdList = [], tabIdList = [] } = {}) => call(API.remove, { windowIdList: idListOf(windowIdList), tabIdList: idListOf(tabIdList) }),

		// ------------------------------------------------------------------------ tags
		tagList: () => call(API.tagList),
		tagCreate: (name, color = '') => call(API.tagCreate, { name, color }),
		tagSet: (tagId, { name, color } = {}) => call(API.tagSet, given({ tagId, name, color })),
		tagRemove: (tagId) => call(API.tagRemove, { tagId }),

		// -------------------------------------------------------------- bookmark trees
		treeList: () => call(API.treeList),
		treeCreate: (name = '') => call(API.treeCreate, { name }),
		treeRename: (treeId, name) => call(API.treeSet, { treeId, name }),
		treeMove: (treeIdList, index = null) => call(API.treeMove, given({ treeIdList: idListOf(treeIdList), index })),
		// a job: every folder and bookmark of it removed
		treeRemove: (treeId, option) => transport.callJob(API.treeRemove, { treeId }, option),

		// ---------------------------------------------- the folders and bookmarks of a tree
		// the whole tree, as it is read (a folder, then what it holds), each with its parentId -> { list, total, tree }
		nodeListAll: async (treeId) => {
			let tree = null;
			const read = await listAllRead(async (cursor) => {
				const result = await call(API.nodeList, given({ treeId, cursor }));
				if (result.code === 0) tree = result.data?.tree ?? tree;
				return result;
			}, 'nodeList');
			return read.code === 0 ? { ...read, data: { ...read.data, tree } } : read;
		},
		nodeCreate: (treeId, { parentId, kind, title = '', url = '', index = null }) => call(API.nodeCreate, given({ treeId, parentId, kind, title, url, index })),
		nodeSet: (treeId, nodeId, { title, url } = {}) => call(API.nodeSet, given({ treeId, nodeId, title, url })),
		// into the folder parentId at index among what it holds (null: its end); of another tree: treeIdTo
		nodeMove: (treeId, nodeIdList, { parentId, index = null, treeIdTo = null }) => call(API.nodeMove, given({ treeId, nodeIdList: idListOf(nodeIdList), parentId, index, treeIdTo })),
		nodeRemove: (treeId, nodeIdList) => call(API.nodeRemove, { treeId, nodeIdList: idListOf(nodeIdList) }),

		// ------------------------------------------------------------------- snapshots
		// every snapshot kept, the latest taken first -> { list, total } (+ keepCountMax, byteTotal of the first page)
		snapshotListAll: async () => {
			let head = {};
			const read = await listAllRead(async (cursor) => {
				const result = await call(API.snapshotList, given({ cursor }));
				if (result.code === 0 && !cursor) head = { keepCountMax: result.data?.keepCountMax, byteTotal: result.data?.byteTotal };
				return result;
			}, 'snapshotList');
			return read.code === 0 ? { ...read, data: { ...read.data, ...head } } : read;
		},
		// a signed address its bytes are read from (the gzip of its json)
		snapshotGet: (snapshotId) => call(API.snapshotGet, { snapshotId }),
		// what it holds (its json), read by the service
		snapshotContentGet: (snapshotId) => call(API.snapshotContentGet, { snapshotId }),
		snapshotSet: (snapshotId, { label, isPinned } = {}) => call(API.snapshotSet, given({ snapshotId, label, isPinned })),
		snapshotRemove: (snapshotIdList) => call(API.snapshotRemove, { snapshotIdList: idListOf(snapshotIdList) }),

		// ---------------------------------------------------------------------- search
		search: (query, { kindList = null, isTrashIncluded = false, limit = 50, offset = 0 } = {}) => call(API.search, given({ query, kindList: kindList?.length ? kindList : null, isTrashIncluded, limit, offset })),
		// a job: the index made again from what the cloud keeps
		indexSync: (option) => transport.callJob(API.indexSync, {}, option),
	};
}
