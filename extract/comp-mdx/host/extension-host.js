// The workbench as the browser extension Tab Utils hosts it (../../doc/README.md#in-the-extension):
// the same portal, opened as a page of the extension, where the person is in the browser. Here is
// what the extension gives it in place of a doc page's service layer:
//
//   the cloud     asked through the background part of the plugin Page Extract, which holds the
//                 sign-in of the extension's popup (../../../plugin/page-extract/background). The
//                 page keeps no session of its own
//   a tab         captured by the plugin Page Capture into the tab cloud (the engine of SingleFile,
//                 in the extension): the page as one file, with nothing downloaded or uploaded by hand
//   the tabs      the open tabs of the browser, to choose one from
//
// Everything goes by the messages of the plugin host (/doc/plugin.md): { action: 'pluginCall',
// pluginId, method, params } -> { code, message, data }. Nothing else of the package names the
// extension.

export const PLUGIN_EXTRACT = 'page-extract';
export const PLUGIN_CAPTURE = 'page-capture';
const DESTINATION_TAB_CLOUD = 'tab-cloud';
const CODE_PLUGIN_OFF = -4;

const ok = (data = null) => ({ code: 0, message: '', data });
const fail = (code, message, data = null) => ({ code, message, data });

// whether the page runs as a page of a browser extension
export function extensionHostIs() {
	const runtime = globalThis.chrome?.runtime;
	return Boolean(runtime?.id) && /-extension:$/.test(String(globalThis.location?.protocol ?? ''));
}

function pluginCall(pluginId, method, params = {}) {
	return new Promise((resolve) => {
		try {
			chrome.runtime.sendMessage({ action: 'pluginCall', pluginId, method, params }, (answer) => {
				const lastError = chrome.runtime.lastError;
				if (lastError || !answer || typeof answer.code !== 'number') resolve(fail(-9, lastError?.message ?? 'The extension did not answer'));
				else resolve({ code: answer.code, message: String(answer.message ?? ''), data: answer.data ?? null });
			});
		} catch (error) {
			resolve(fail(-9, String(error?.message ?? error)));
		}
	});
}

const isPluginOff = (answer) => answer.code === CODE_PLUGIN_OFF && ['pluginOff', 'permission'].includes(answer.data?.reason);

// a tab of the browser as the workbench lists it; null for a page no extension captures
function tabSay(tab) {
	if (!tab || tab.id === undefined || !/^https?:/i.test(String(tab.url ?? ''))) return null;
	return { tabId: tab.id, title: tab.title || tab.url, url: tab.url, favIconUrl: tab.favIconUrl ?? '', windowId: tab.windowId, isActive: Boolean(tab.active) };
}

export function extensionHostBuild() {
	const tabSource = {
		// the open tabs that can be captured (pages of the web), this page's own left out
		tabListGet: async () => {
			try {
				return (await chrome.tabs.query({})).map(tabSay).filter(Boolean);
			} catch {
				return [];
			}
		},
		tabGet: async (tabId) => {
			try {
				return tabSay(await chrome.tabs.get(Number(tabId)));
			} catch {
				return null;
			}
		},
		// the page of a tab captured as one file and kept in the tab cloud -> { captureId, pageText,
		// isPagePartly }: what is said of the page (a long chat read to its end), and whether a part of it is missing
		tabCapture: async (tab) => {
			const started = await pluginCall(PLUGIN_CAPTURE, 'captureStart', {
				tabList: [{ tabSourceId: tab.tabId, url: tab.url, title: tab.title, favIconUrl: tab.favIconUrl ?? '' }],
				destinationIdList: [DESTINATION_TAB_CLOUD],
				cloudTab: { mode: 'none', tabId: '', windowId: null, tagIdList: [] },
				isTabClosed: false,
			});
			if (isPluginOff(started)) return fail(started.code, 'Extracting pages is not allowed yet. Allow it in the popup of Tab Utils (the tab Extract), then try again.', { reason: 'captureOff' });
			if (started.code !== 0) return fail(started.code, started.message || 'The page was not extracted');
			const jobIdList = (started.data?.jobList ?? []).map((job) => job.jobId);
			const waited = await pluginCall(PLUGIN_CAPTURE, 'jobWait', { jobIdList });
			const job = waited.data?.jobList?.[0];
			const sent = job?.resultList?.find((one) => one.destinationId === DESTINATION_TAB_CLOUD);
			if (!job || job.state !== 'done' || !sent?.captureId) {
				return fail(-1, job?.errorText || sent?.message || waited.message || 'The page was not extracted');
			}
			// the job is done with: it stays in no list of the popup
			void pluginCall(PLUGIN_CAPTURE, 'jobDismiss', { jobIdList });
			return ok({ captureId: sent.captureId, pageText: String(job.pageText ?? ''), isPagePartly: Boolean(job.isPagePartly) });
		},
	};
	return {
		kind: 'extension',
		transport: {
			call: async (api, params) => {
				const answer = await pluginCall(PLUGIN_EXTRACT, 'cloudApi', { api, params: params ?? {} });
				return isPluginOff(answer) ? fail(answer.code, 'Page Extract is turned off in Tab Utils', { reason: 'pluginOff' }) : answer;
			},
		},
		// whether the cloud can be asked now: { isReady, reason, userName, endpointUrl, message }
		//   reason: '' | pluginOff | signedOut | down
		stateGet: async () => {
			const answer = await pluginCall(PLUGIN_EXTRACT, 'cloudState');
			if (isPluginOff(answer)) return { isReady: false, reason: 'pluginOff', userName: '', endpointUrl: '', message: answer.message };
			if (answer.code !== 0) return { isReady: false, reason: 'down', userName: '', endpointUrl: '', message: answer.message };
			return { isReady: Boolean(answer.data?.isReady), reason: String(answer.data?.reason ?? ''), userName: String(answer.data?.userName ?? ''), endpointUrl: String(answer.data?.endpointUrl ?? ''), message: String(answer.data?.message ?? '') };
		},
		tabSource,
		// the popup of the extension as a page of its own: where a person signs in and turns plugins on
		popupOpen: () => { void chrome.tabs.create({ url: chrome.runtime.getURL('popup/build/index.html?view=page') }); },
		// told when the sign-in or a plugin changed: () => stop listening
		changeListen: (onChange) => {
			const onMessage = (message) => { if (message?.action === 'pluginChanged') onChange(); };
			const onStorage = (_changes, area) => { if (area === 'local') onChange(); };
			chrome.runtime.onMessage.addListener(onMessage);
			chrome.storage?.onChanged?.addListener(onStorage);
			return () => {
				chrome.runtime.onMessage.removeListener(onMessage);
				chrome.storage?.onChanged?.removeListener(onStorage);
			};
		},
	};
}
