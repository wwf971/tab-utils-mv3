// The tab cloud as the workbench asks it: one function per thing it does. THIS IS THE ONE PLACE
// the names of the apis of the service template "tab-utils" are written in the package (the
// provider declares them: ../../../backend_aws/backend/tab_cloud_service.py; what each does:
// backend_aws/backend/tab_cloud_extract.py for targets, recipes and results, tab_cloud.py for
// captures).
//
// How it asks (a transport: { call(api, params) -> { code, message, data } }):
//   transportAccountBuild({ serviceStore, templateName })
//       the one cloud of the account signed in, through the service layer of the page (the backend
//       service subsystem its .doc-page/service.yaml names). The cloud is made the first time it is
//       asked for (one per account).
//
// Pure: it is handed what asks, so it is tested with a made-up one (extract-api.test.js).

export const TEMPLATE_NAME = 'tab-utils';

const CODE_NOT_FOUND = -3;
const PAGE_COUNT_MAX = 50;

const fail = (code, message, data = null) => ({ code, message, data });

export function answerRead(result) {
	if (!result || typeof result.code !== 'number') return fail(-1, 'the service answered nothing that reads');
	return { code: result.code, message: String(result.message ?? ''), data: result.data ?? null };
}

// the account signed in. serviceStore: the service layer of the page (DocServiceStore):
// instanceOfTemplateEnsure, apiCall
export function transportAccountBuild({ serviceStore, templateName = TEMPLATE_NAME }) {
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
	return { call, forget: () => { instancePromise = null; } };
}

// every page of a paged list, one after another -> { code, data: { list, total, head } }
// head: what the first page says beside its list (the limits, the totals)
export async function listAllRead(pageGet, listKey) {
	const list = [];
	let cursor = null;
	let total = 0;
	let head = {};
	for (let count = 0; count < PAGE_COUNT_MAX; count++) {
		const result = await pageGet(cursor);
		if (result.code !== 0) return result;
		if (count === 0) head = { ...(result.data ?? {}) };
		list.push(...(result.data?.[listKey] ?? []));
		total = Number(result.data?.total ?? list.length);
		cursor = result.data?.cursor || null;
		if (!cursor) break;
	}
	delete head[listKey];
	return { code: 0, message: '', data: { list, total, head } };
}

const idListOf = (value) => (Array.isArray(value) ? value : [value]).filter((one) => typeof one === 'string' && one);
// what a call names only when it is given
const given = (params) => Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined && value !== null));

// every api the workbench uses as a function, over a transport
export function extractApiBuild(transport) {
	const call = (api, params) => transport.call(api, params);
	return {
		transport,
		cloudGet: () => call('cloudGet'),

		// ------------------------------------------------------------------ captures
		captureListAll: () => listAllRead((cursor) => call('captureList', given({ cursor })), 'captureList'),
		// a signed address its bytes are read from (the gzip of the page)
		captureGet: (captureId) => call('captureGet', { captureId }),
		captureUploadStart: (params) => call('captureUploadStart', given(params)),
		captureUploadEnd: (captureId) => call('captureUploadEnd', { captureId }),
		captureSet: (captureId, { title, note } = {}) => call('captureSet', given({ captureId, title, note })),
		captureRemove: (captureIdList) => call('captureRemove', { captureIdList: idListOf(captureIdList) }),

		// ------------------------------------------------------------------- targets
		targetList: () => call('targetList'),
		targetCreate: ({ name, description = '', urlPatternList = [], zoneMin = 0 }) => call('targetCreate', { name, description, urlPatternList, zoneMin }),
		targetSet: (targetId, { name, description, urlPatternList } = {}) => call('targetSet', given({ targetId, name, description, urlPatternList })),
		targetRemove: (targetId) => call('targetRemove', { targetId }),

		// ------------------------------------------------------------------- recipes
		recipeList: (targetId = null) => call('recipeList', given({ targetId })),
		recipeGet: (recipeId) => call('recipeGet', { recipeId }),
		recipeCreate: ({ targetId, name, content, description = '', pageUrl = '', by = 'person', model = '', zoneMin = 0 }) => call('recipeCreate', { targetId, name, content, description, pageUrl, by, model, zoneMin }),
		recipeSet: (recipeId, { name, description, content, pageUrl, targetId } = {}) => call('recipeSet', given({ recipeId, name, description, content, pageUrl, targetId })),
		recipeRunKeep: (recipeId, { version, captureId, isPassed, messageCount = 0, coveragePermille = 0, lostCount = 0, text = '', zoneMin = 0 }) => call('recipeRunKeep', { recipeId, version, captureId, isPassed, messageCount, coveragePermille, lostCount, text, zoneMin }),
		recipeStateSet: (recipeId, { state, note = '', by = 'person', zoneMin = 0 }) => call('recipeStateSet', { recipeId, state, note, by, zoneMin }),
		recipeRemove: (recipeIdList) => call('recipeRemove', { recipeIdList: idListOf(recipeIdList) }),

		// ------------------------------------------------------------------ extracts
		extractListAll: (captureId = null) => listAllRead((cursor) => call('extractList', given({ captureId, cursor })), 'extractList'),
		extractKeep: (params) => call('extractKeep', given(params)),
		extractGet: (extractId) => call('extractGet', { extractId }),
		extractSet: (extractId, { title, note } = {}) => call('extractSet', given({ extractId, title, note })),
		extractRemove: (extractIdList) => call('extractRemove', { extractIdList: idListOf(extractIdList) }),
	};
}
