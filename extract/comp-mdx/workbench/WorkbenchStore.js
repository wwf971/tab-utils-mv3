import { makeAutoObservable, observable, runInAction } from 'mobx';
import { chatOfLines, chatOfWritten } from '../../core/chat-compose.js';
import { chatFileName, chatWrite, formRead } from '../../core/chat-write.js';
import { pageReadBuild, readFind, readInfo, readLines, readOutline, readSearch, readText, readWhole } from '../../core/page-read.js';
import { recipeCheck, recipeRun, recipeTidy, runReport } from '../../core/recipe-run.js';
import {
	PLACE_CAPTURE, PLACE_CAPTURES, PLACE_EXTRACT, PLACE_EXTRACTS, PLACE_OVERVIEW, PLACE_RECIPE, PLACE_TAB, PLACE_TARGET, PLACE_TARGETS, STATE_PROVEN,
	THING_BY_KIND, THING_CAPTURE, THING_EXTRACT, THING_RECIPE, THING_TARGET, captureFileName, checkLine, countText, pageFileRead, placeBuild, placeRead, refusalText, sideItemListBuild, sizeText, targetListOfUrl, zoneMinNow,
} from './extract-format.js';
import { STARTER_LIST, starterMendOf } from './starter.js';

// The state of the workbench (../../doc/README.md#the-workbench): what the cloud of the account
// keeps of page extraction as far as it was read (captures, targets, recipes, results), the place
// shown, the page of the capture open in its reading form, what the last run found, what is being
// changed, the dialog open. Nothing else of the portal talks to the cloud.
//
//   new WorkbenchStore({ api, storage?, tabSource? })
//     api         extractApiBuild(transportAccountBuild(…)) of ./extract-api.js
//     storage     where the choices of the person are kept (the form a chat is written in, the width
//                 of the side): localStorage of the browser when absent
//     tabSource   where the workbench can capture a page itself (in the browser extension):
//                 { tabListGet(), tabGet(tabId), tabCapture(tab) -> { captureId, pageText, isPagePartly } }. absent: a
//                 capture comes from the cloud, or from a file
//
// IT IS ALSO THE HOST OF THE ASSISTANT'S TOOLS (../assistant/extract-tool.js): what a tool does is
// a method here, the same one a button of the workbench calls, so the person sees what the
// assistant did where they would have done it themselves.
//
//   the cloud      status (idle | loading | ready | error), refusal; captureList (the latest first),
//                  targetList (by name), recipeList (without what they say), extractList
//   the place      place { kind, id }: the address of the portal (goSet, placeApply)
//   edit mode      isEditing: the portal's Edit; off, nothing changes
//   the page       page { captureId, status, message, info }: the capture whose page is read; the
//                  reading form itself (core/page-read.js) and the html are kept aside, never observed
//                  pageView: how it is shown, PAGE_VIEW_* below
//   a tab          tabState { tabId, status, title, url, message }: a tab of the browser being
//                  captured (the place tab:{id}); done, the place is its capture, and the recipes
//                  of its extract task are run
//   a result       result: what the last run (of a recipe, a recipe tried, messages pointed at or
//                  typed) found on a capture: { captureId, source, chat, check, previewList, … }
//   a recipe       recipeOpen { recipeId, status, recipe }: the one shown, with what it says;
//                  recipeDraft { recipeId, content }: what it says while it is being changed
//   a result     extractOpen { extractId, status, extract, content }
//   ticks          pickByTable { tableId: [id] }: the rows ticked in a table, to be removed together
//   a write        busy ('' or what runs), notice { text, isError, key, isOpen }
//   a dialog       dialog { kind, … }: one at a time (WorkbenchDialog.jsx)

const FORM_KEY = 'tab-utils-extract.form';
const SIDE_KEY = 'tab-utils-extract.side';
export const SIDE_WIDTH_DEFAULT = 250;
const PAGE_VIEW_KEY = 'tab-utils-extract.pageView';
const EDIT_KEY = 'tab-utils-extract.edit';
// how many things one call to the cloud removes (it takes 500)
const REMOVE_BATCH = 200;
const PAGE_KEEP_COUNT = 4;
// the page of a capture as it is seen; its elements line by line, as a recipe reads them; its shape
export const PAGE_VIEW_PAGE = 'page';
export const PAGE_VIEW_ELEMENT = 'element';
export const PAGE_VIEW_SHAPE = 'shape';
const PAGE_VIEW_LIST = [PAGE_VIEW_PAGE, PAGE_VIEW_ELEMENT, PAGE_VIEW_SHAPE];
const POLL_MS = 90000;

export const DIALOG_TARGET = 'target';
export const DIALOG_RECIPE_NEW = 'recipeNew';
export const DIALOG_RECIPE_SAYS = 'recipeSays';
export const DIALOG_RECIPE_STATE = 'recipeState';
export const DIALOG_RECIPE_RUN = 'recipeRun';
export const DIALOG_REMOVE = 'remove';
export const DIALOG_CAPTURE_SAYS = 'captureSays';
export const DIALOG_FORM = 'form';
export const DIALOG_TAB_PICK = 'tabPick';
// how many recipes are tried on a page that was just captured, the proven ones first
const RUN_AUTO_MAX = 6;

export const SOURCE_RECIPE = 'recipe';
export const SOURCE_TRY = 'try';
export const SOURCE_LINES = 'lines';
export const SOURCE_WRITTEN = 'written';

const ok = (data = null, message = '') => ({ code: 0, message, data });
const fail = (code, message, data = null) => ({ code, message, data });

function storageRead(storage, key, fallback) {
	try {
		const text = storage?.getItem?.(key);
		return text ? JSON.parse(text) : fallback;
	} catch {
		return fallback;
	}
}

function storageWrite(storage, key, value) {
	try {
		storage?.setItem?.(key, JSON.stringify(value));
	} catch {
		// a browser that keeps nothing: the choice lasts as long as the page
	}
}

async function gunzip(bytes) {
	const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
	return new Response(stream).text();
}

async function gzip(text) {
	const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function sha256Hex(bytes) {
	const digest = await crypto.subtle.digest('SHA-256', bytes);
	return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export class WorkbenchStore {
	status = 'idle';
	refusal = '';
	captureList = [];
	captureHead = {};
	targetList = [];
	recipeList = [];
	extractList = [];
	extractHead = {};
	limit = {};
	place = { kind: PLACE_OVERVIEW, id: '' };
	isEditing = false;
	pickByTable = {};
	busy = '';
	notice = { text: '', isError: false, key: 0, isOpen: false };
	dialog = null;
	sideFoldedIdList = [];
	sideWidth = SIDE_WIDTH_DEFAULT;
	page = { captureId: '', status: 'idle', message: '', info: null };
	tabState = { tabId: '', status: 'idle', title: '', url: '', message: '' };
	// the recipes of a capture are being run one after another: its capture ('' when none is)
	autoRunCaptureId = '';
	pageView = PAGE_VIEW_PAGE;
	// the page of the capture open, looked at by hand: every line of it, its shape, what was looked for,
	// the line gone to (jump: { offset, length, nonce } in the text of the lines)
	pageLook = { text: '', outline: '', query: '', hitList: null, total: 0, jump: null };
	// the address the page is shown at in its frame (a blob of this page)
	pageFrameUrl = '';
	result = null;
	recipeOpen = { recipeId: '', status: 'idle', recipe: null, message: '' };
	recipeDraft = null;
	extractOpen = { extractId: '', status: 'idle', extract: null, content: null, message: '' };
	form = formRead(null);

	constructor({ api, storage, tabSource = null } = {}) {
		this.api = api;
		this.tabSource = tabSource;
		this.storage = storage ?? (typeof localStorage === 'undefined' ? null : localStorage);
		this.go = null;
		this.editSetFn = null;
		this.pollTimer = null;
		this.isStarted = false;
		this.isEditStarted = false;
		// the pages read lately, by capture: { read, info, html, text, lineOffsetList, frameUrl }
		this.pageByCaptureId = new Map();
		this.pagePromiseByCaptureId = new Map();
		this.form = formRead(storageRead(this.storage, FORM_KEY, null));
		const side = storageRead(this.storage, SIDE_KEY, {});
		if (Number.isFinite(side.width)) this.sideWidth = side.width;
		if (Array.isArray(side.foldedIdList)) this.sideFoldedIdList = side.foldedIdList;
		const pageView = storageRead(this.storage, PAGE_VIEW_KEY, PAGE_VIEW_PAGE);
		if (PAGE_VIEW_LIST.includes(pageView)) this.pageView = pageView;
		makeAutoObservable(this, {
			api: false, storage: false, tabSource: false, go: false, editSetFn: false, pollTimer: false, isStarted: false, isEditStarted: false, isEditWanted: false, pageByCaptureId: false, pagePromiseByCaptureId: false,
			captureList: observable.ref, captureHead: observable.ref, targetList: observable.ref, recipeList: observable.ref, extractList: observable.ref, extractHead: observable.ref,
			limit: observable.ref, place: observable.ref, notice: observable.ref, dialog: observable.ref, page: observable.ref, tabState: observable.ref, pageLook: observable.ref, result: observable.ref,
			recipeOpen: observable.ref, recipeDraft: observable.ref, extractOpen: observable.ref, form: observable.ref, sideFoldedIdList: observable.ref, pickByTable: observable.ref,
		}, { autoBind: true });
	}

	// ------------------------------------------------------------------ what is read

	get sideItemList() {
		return sideItemListBuild({ captureList: this.captureList, targetList: this.targetList, recipeList: this.recipeList, extractTotal: this.extractList.length });
	}

	get captureShown() {
		return this.place.kind === PLACE_CAPTURE ? this.captureGet(this.place.id) : null;
	}

	get targetShown() {
		return this.place.kind === PLACE_TARGET ? this.targetGet(this.place.id) : null;
	}

	get recipeShown() {
		return this.place.kind === PLACE_RECIPE ? this.recipeGet(this.place.id) : null;
	}

	captureGet(captureId) {
		return this.captureList.find((one) => one.captureId === captureId) ?? null;
	}

	targetGet(targetId) {
		return this.targetList.find((one) => one.targetId === targetId) ?? null;
	}

	// a recipe as the list has it (without what it says)
	recipeGet(recipeId) {
		return this.recipeList.find((one) => one.recipeId === recipeId) ?? null;
	}

	recipeListOfTarget(targetId) {
		return this.recipeList.filter((one) => one.targetId === targetId);
	}

	// the extract tasks whose pages a capture is one of, by its address
	targetListOfCapture(capture) {
		return capture ? targetListOfUrl(this.targetList, capture.url) : [];
	}

	// the recipes that may fit a capture: those of the extract tasks its address is of, the proven first
	recipeListOfCapture(capture) {
		const targetIdSet = new Set(this.targetListOfCapture(capture).map((target) => target.targetId));
		const rank = (recipe) => (recipe.state === STATE_PROVEN ? 0 : 1);
		return this.recipeList.filter((recipe) => targetIdSet.has(recipe.targetId)).sort((one, other) => rank(one) - rank(other) || other.timeCreateMs - one.timeCreateMs);
	}

	extractListOfCapture(captureId) {
		return this.extractList.filter((one) => one.captureId === captureId);
	}

	// a write may run now: '' or why not (said beside what is greyed out)
	get writeWhy() {
		if (!this.isEditing) return 'Turn Edit on (at the top) to change things.';
		if (this.busy) return `${this.busy}: a moment.`;
		return '';
	}

	// ----------------------------------------------------------------- start, stop

	goSet(go) {
		this.go = go;
	}

	editSetFnSet(editSetFn) {
		this.editSetFn = editSetFn;
	}

	// Edit is on from the start: what is kept is the person's own. Someone who switched to View finds
	// View the next time
	get isEditWanted() {
		return storageRead(this.storage, EDIT_KEY, 'edit') !== 'view';
	}

	editSwitch(isEditing) {
		storageWrite(this.storage, EDIT_KEY, isEditing ? 'edit' : 'view');
		if (this.editSetFn) this.editSetFn(Boolean(isEditing));
		else this.editingSet(isEditing);
	}

	editingSet(isEditing) {
		this.isEditing = Boolean(isEditing);
		if (!this.isEditing) this.recipeDraft = null;
	}

	start() {
		if (this.isStarted) return;
		this.isStarted = true;
		if (this.status === 'idle') void this.load();
		// what the extension sent meanwhile (a capture): read again now and then, while the tab is seen
		this.pollTimer = setInterval(() => {
			if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
			if (this.status !== 'ready' || this.busy || this.dialog || this.recipeDraft) return;
			void this.load({ isQuiet: true });
		}, POLL_MS);
	}

	stop() {
		this.isStarted = false;
		clearInterval(this.pollTimer);
		this.pollTimer = null;
	}

	// what the cloud keeps, then what the place shows. isQuiet: what is shown stays while it is asked
	async load({ isQuiet = false } = {}) {
		if (!isQuiet) this.status = 'loading';
		const [capture, target, recipe, extract] = await Promise.all([this.api.captureListAll(), this.api.targetList(), this.api.recipeList(), this.api.extractListAll()]);
		const failed = [capture, target, recipe, extract].find((one) => one.code !== 0);
		runInAction(() => {
			if (failed) {
				if (!isQuiet || this.status !== 'ready') {
					this.status = 'error';
					this.refusal = refusalText(failed);
				} else this.noticeSet(refusalText(failed), true);
				return;
			}
			this.captureList = capture.data.list;
			this.captureHead = capture.data.head;
			this.targetList = target.data.targetList ?? [];
			this.recipeList = recipe.data.recipeList ?? [];
			this.extractList = extract.data.list;
			this.extractHead = extract.data.head;
			this.limit = { targetCountMax: target.data.countMax, recipeCountMax: recipe.data.countMax, extractCountMax: extract.data.head.countMax, captureCountMax: capture.data.head.countMax };
			this.status = 'ready';
			this.refusal = '';
		});
		if (!failed) await this.placeLoad();
		return failed ? fail(failed.code, refusalText(failed)) : ok();
	}

	// ------------------------------------------------------------------- the place

	// the place the address of the portal names: shown, and what it needs read
	placeApply(at) {
		const place = placeRead(at);
		if (place.kind === this.place.kind && place.id === this.place.id) return;
		this.place = place;
		if (this.recipeDraft && !(place.kind === PLACE_RECIPE && place.id === this.recipeDraft.recipeId)) this.recipeDraft = null;
		if (this.status === 'ready') void this.placeLoad();
	}

	// option.historyMode 'replace': the place before is not gone back to (a tab that became its capture)
	placeGo(kind, id = '', option = undefined) {
		const at = placeBuild(kind, id);
		if (this.go) this.go(at, option);
		else this.placeApply(at);
	}

	async placeLoad() {
		const { kind, id } = this.place;
		if (kind === PLACE_TAB && id) await this.tabExtract(id);
		if (kind === PLACE_CAPTURE && id) await this.pageEnsure(id);
		if (kind === PLACE_RECIPE && id) await this.recipeRead(id);
		if (kind === PLACE_EXTRACT && id) await this.extractRead(id);
	}

	sideFoldedSet(idList) {
		this.sideFoldedIdList = idList;
		storageWrite(this.storage, SIDE_KEY, { width: this.sideWidth, foldedIdList: idList });
	}

	sideWidthSet(width) {
		this.sideWidth = width;
		storageWrite(this.storage, SIDE_KEY, { width, foldedIdList: this.sideFoldedIdList });
	}

	// ------------------------------------------------------- a notice, a dialog, a write

	noticeSet(text, isError = false) {
		this.notice = { text: String(text ?? ''), isError, key: this.notice.key + 1, isOpen: true };
	}

	noticeClear() {
		this.notice = { ...this.notice, isOpen: false };
	}

	dialogOpen(dialog) {
		this.dialog = dialog;
	}

	dialogClose() {
		this.dialog = null;
	}

	// a change asked of the cloud: said while it runs, read back once it is done, refused in words.
	// says: what runs ('Keeping the result'); write() -> the answer of the service; done: what is
	// said when it worked. isAnyMode: done with Edit off too (a run told to the cloud is no edit of the person's)
	async change(says, write, { done = '', isReload = true, isAnyMode = false } = {}) {
		if (!isAnyMode && !this.isEditing) return fail(-8, 'Edit is off: the person turns Edit on at the top of the workbench before anything is changed.', { reason: 'editOff' });
		if (this.busy) return fail(-8, `${this.busy}: a moment.`, { reason: 'busy' });
		this.busy = says;
		let answer;
		try {
			answer = await write();
		} catch (error) {
			answer = fail(-9, String(error?.message ?? error));
		}
		if (answer?.code === 0 && isReload) await this.load({ isQuiet: true });
		runInAction(() => {
			this.busy = '';
			if (answer?.code !== 0) this.noticeSet(refusalText(answer), true);
			else if (done) this.noticeSet(done);
		});
		return answer?.code === 0 ? answer : fail(answer?.code ?? -1, refusalText(answer), answer?.data ?? null);
	}

	// ------------------------------------------------------------------- the page

	// the page of a capture in its reading form: read from the cloud once, kept for the captures
	// looked at lately -> { code, message, read, info }
	pageEnsure(captureId) {
		const held = this.pageByCaptureId.get(captureId);
		if (held) {
			if (this.page.captureId !== captureId || this.page.status !== 'ready') this.pageShow(captureId, held);
			return Promise.resolve({ code: 0, message: '', read: held.read, info: held.info });
		}
		const going = this.pagePromiseByCaptureId.get(captureId);
		if (going) return going;
		this.page = { captureId, status: 'loading', message: '', info: null };
		const promise = this.pageFetch(captureId).finally(() => this.pagePromiseByCaptureId.delete(captureId));
		this.pagePromiseByCaptureId.set(captureId, promise);
		return promise;
	}

	async pageFetch(captureId) {
		const said = (code, message) => {
			runInAction(() => { if (this.page.captureId === captureId) this.page = { captureId, status: 'error', message, info: null }; });
			return fail(code, message);
		};
		const got = await this.api.captureGet(captureId);
		if (got.code !== 0) return said(got.code, refusalText(got));
		let html;
		try {
			const response = await fetch(got.data.url);
			if (!response.ok) return said(-9, `The page was not read (${response.status})`);
			html = await gunzip(await response.arrayBuffer());
		} catch (error) {
			return said(-9, `The page was not read: ${error?.message ?? error}`);
		}
		const document = new DOMParser().parseFromString(html, 'text/html');
		const read = pageReadBuild(document);
		const file = new Blob([html], { type: 'text/html;charset=utf-8' });
		const held = { read, html, file, info: { ...readInfo(read), sizeByte: file.size }, text: '', lineOffsetList: null, frameUrl: '' };
		this.pageByCaptureId.set(captureId, held);
		while (this.pageByCaptureId.size > PAGE_KEEP_COUNT) this.pageLetGo(this.pageByCaptureId.keys().next().value);
		runInAction(() => this.pageShow(captureId, held));
		return { code: 0, message: '', read, info: held.info };
	}

	pageShow(captureId, held) {
		if (!held.lineOffsetList) {
			held.text = readWhole(held.read);
			let offset = 0;
			held.lineOffsetList = held.text.split('\n').map((line) => { const at = offset; offset += line.length + 1; return at; });
			held.outline = readOutline(held.read, { depth: 6, limit: 400 }).data?.text ?? '';
			held.frameUrl = held.file ? URL.createObjectURL(held.file) : '';
		}
		this.page = { captureId, status: 'ready', message: '', info: held.info };
		this.pageFrameUrl = held.frameUrl;
		this.pageLook = { text: held.text, outline: held.outline, query: '', hitList: null, total: 0, jump: null };
	}

	pageLetGo(captureId) {
		const held = this.pageByCaptureId.get(captureId);
		if (held?.frameUrl) URL.revokeObjectURL(held.frameUrl);
		this.pageByCaptureId.delete(captureId);
	}

	pageViewSet(view) {
		if (!PAGE_VIEW_LIST.includes(view)) return;
		this.pageView = view;
		storageWrite(this.storage, PAGE_VIEW_KEY, view);
	}

	// the reading form of the capture open, for what reads it by hand or by a tool
	pageReadOpen() {
		const captureId = this.place.kind === PLACE_CAPTURE ? this.place.id : this.page.captureId;
		const held = captureId ? this.pageByCaptureId.get(captureId) : null;
		return held ? { captureId, read: held.read, info: held.info } : null;
	}

	// a line of the page gone to, among its elements
	pageLineGo(lineNumber) {
		const open = this.pageReadOpen();
		const offsetList = open ? this.pageByCaptureId.get(open.captureId)?.lineOffsetList : null;
		if (!offsetList) return;
		const at = Math.max(1, Math.min(offsetList.length, Math.floor(Number(lineNumber) || 1))) - 1;
		const end = at + 1 < offsetList.length ? offsetList[at + 1] - 1 : this.pageLook.text.length;
		this.pageView = PAGE_VIEW_ELEMENT;
		this.pageLook = { ...this.pageLook, jump: { offset: offsetList[at], length: end - offsetList[at], nonce: (this.pageLook.jump?.nonce ?? 0) + 1 } };
	}

	pageSearch(query) {
		const open = this.pageReadOpen();
		if (!open) return;
		const text = String(query ?? '');
		if (!text.trim()) {
			this.pageLook = { ...this.pageLook, query: text, hitList: null, total: 0 };
			return;
		}
		const found = readSearch(open.read, { query: text.trim(), limit: 40 });
		this.pageLook = { ...this.pageLook, query: text, hitList: found.data?.foundList ?? [], total: found.data?.total ?? 0 };
	}

	// the html of a capture, as it was kept: in the clipboard, or as a file
	async captureHtmlGet(captureId) {
		const capture = this.captureGet(captureId);
		const page = capture ? await this.pageEnsure(captureId) : null;
		if (!page) return fail(-3, 'No such page');
		if (page.code !== 0) {
			this.noticeSet(page.message, true);
			return page;
		}
		const held = this.pageByCaptureId.get(captureId);
		return ok({ html: held.html, file: held.file, name: captureFileName(capture) });
	}

	async captureHtmlCopy(captureId) {
		const got = await this.captureHtmlGet(captureId);
		if (got.code === 0) await this.textCopy(got.data.html, 'The HTML was copied');
		return got;
	}

	async captureHtmlDownload(captureId) {
		const got = await this.captureHtmlGet(captureId);
		if (got.code === 0) this.fileDownload(got.data.file, got.data.name);
		return got;
	}

	async textCopy(text, done = 'Copied') {
		try {
			await navigator.clipboard.writeText(text);
			this.noticeSet(done);
		} catch {
			this.noticeSet('The browser did not let the text be copied', true);
		}
	}

	fileDownload(file, name) {
		const url = URL.createObjectURL(file);
		const link = document.createElement('a');
		link.href = url;
		link.download = name;
		document.body.appendChild(link);
		link.click();
		link.remove();
		setTimeout(() => URL.revokeObjectURL(url), 2000);
		this.noticeSet(`${name} was downloaded`);
	}

	// ----------------------------------------------------- a tab of the browser

	// a tab of the browser captured as one file into the cloud, shown as its capture, and the
	// recipes of its extract task run on it: what "Extract this page" of the extension is. nothing is
	// downloaded or uploaded by hand
	async tabExtract(tabId) {
		if (!this.tabSource) {
			this.tabState = { tabId, status: 'error', title: '', url: '', message: 'A tab is extracted by the extension Tab Utils: this page is not opened from it.' };
			return fail(-8, this.tabState.message);
		}
		if (this.tabState.tabId === tabId && this.tabState.status === 'capturing') return fail(-8, 'The tab is being extracted');
		this.tabState = { tabId, status: 'capturing', title: '', url: '', message: '' };
		const tab = await this.tabSource.tabGet(tabId);
		if (!tab) {
			runInAction(() => { this.tabState = { tabId, status: 'error', title: '', url: '', message: 'That tab is no longer open, or it is no page of the web.' }; });
			return fail(-3, this.tabState.message);
		}
		runInAction(() => { this.tabState = { tabId, status: 'capturing', title: tab.title, url: tab.url, message: '' }; });
		const captured = await this.tabSource.tabCapture(tab);
		if (captured.code !== 0) {
			runInAction(() => { this.tabState = { tabId, status: 'error', title: tab.title, url: tab.url, message: captured.message }; });
			return captured;
		}
		const { captureId, pageText = '', isPagePartly = false } = captured.data;
		await this.load({ isQuiet: true });
		runInAction(() => { this.tabState = { tabId: '', status: 'idle', title: '', url: '', message: '' }; });
		// the tab became its capture: Back does not capture it again
		this.placeGo(PLACE_CAPTURE, captureId, { historyMode: 'replace' });
		const page = await this.pageEnsure(captureId);
		if (page.code === 0) await this.recipeRunAuto(captureId);
		// last, so nothing the run says stands over it
		if (isPagePartly) this.noticeSet(pageText, true);
		return ok({ captureId });
	}

	// ------------------------------------------------------------ things removed

	// the rows ticked in a table, of those it shows
	pickOf(tableId, rowList, idKey) {
		const pickedSet = new Set(this.pickByTable[tableId] ?? []);
		return pickedSet.size ? rowList.map((row) => row[idKey]).filter((id) => pickedSet.has(id)) : [];
	}

	pickSet(tableId, idList) {
		this.pickByTable = { ...this.pickByTable, [tableId]: [...idList] };
	}

	pickToggle(tableId, id) {
		const idList = this.pickByTable[tableId] ?? [];
		this.pickSet(tableId, idList.includes(id) ? idList.filter((one) => one !== id) : [...idList, id]);
	}

	thingListAll(kind) {
		return { [THING_CAPTURE]: this.captureList, [THING_TARGET]: this.targetList, [THING_RECIPE]: this.recipeList, [THING_EXTRACT]: this.extractList }[kind] ?? [];
	}

	thingIdListAll(kind) {
		return this.thingListAll(kind).map((one) => one[THING_BY_KIND[kind].idKey]);
	}

	// what is kept, a line a kind
	get keptList() {
		return [THING_CAPTURE, THING_TARGET, THING_RECIPE, THING_EXTRACT].map((kind) => {
			const byteTotal = kind === THING_CAPTURE ? this.captureHead.byteTotal : kind === THING_EXTRACT ? this.extractHead.byteTotal : 0;
			return { kind, count: this.thingListAll(kind).length, sizeText: byteTotal ? sizeText(byteTotal) : '' };
		});
	}

	// what hangs on some things, by kind: the recipes under a task (they go with it), its pages, the
	// results found on a page, by a recipe, or for a task. the person says whether pages and results go too
	thingHeldBy(kind, idList) {
		const idSet = new Set(idList);
		const recipeIdSet = new Set(kind === THING_RECIPE ? idList : kind === THING_TARGET ? this.recipeList.filter((one) => idSet.has(one.targetId)).map((one) => one.recipeId) : []);
		const captureIdSet = new Set(kind === THING_CAPTURE ? idList : kind === THING_TARGET ? this.captureList.filter((one) => this.targetListOfCapture(one).some((target) => idSet.has(target.targetId))).map((one) => one.captureId) : []);
		return {
			recipeIdList: kind === THING_TARGET ? [...recipeIdSet] : [],
			captureIdList: kind === THING_TARGET ? [...captureIdSet] : [],
			extractIdList: kind === THING_EXTRACT ? [] : this.extractList.filter((one) => captureIdSet.has(one.captureId) || recipeIdSet.has(one.recipe?.recipeId ?? one.recipeId)).map((one) => one.extractId),
		};
	}

	// ids removed by one call after another. what another window removed meanwhile is no failure: the
	// rest of its batch is removed without it
	async removeInBatch(call, key, idList) {
		let removedCount = 0;
		for (let start = 0; start < idList.length; start += REMOVE_BATCH) {
			let batch = idList.slice(start, start + REMOVE_BATCH);
			let answer = await call(batch);
			if (answer.code === -3 && Array.isArray(answer.data?.[key])) {
				const goneSet = new Set(answer.data[key]);
				batch = batch.filter((id) => !goneSet.has(id));
				answer = batch.length ? await call(batch) : ok();
			}
			if (answer.code !== 0) return { ...answer, removedCount };
			removedCount += batch.length;
		}
		return { code: 0, message: '', removedCount };
	}

	// things removed for good, of any kinds together: { captureIdList, targetIdList, recipeIdList, extractIdList }
	async thingRemove({ captureIdList = [], targetIdList = [], recipeIdList = [], extractIdList = [] }) {
		const place = this.place;
		const recipeShown = this.recipeShown;
		const countByKind = {};
		const answer = await this.change('Removing', async () => {
			// what is found first, then what found it, then where it was found
			const stepList = [
				[THING_EXTRACT, (batch) => this.api.extractRemove(batch), 'extractIdList', extractIdList],
				[THING_RECIPE, (batch) => this.api.recipeRemove(batch), 'recipeIdList', recipeIdList],
				[THING_CAPTURE, (batch) => this.api.captureRemove(batch), 'captureIdList', captureIdList],
			];
			for (const [kind, call, key, idList] of stepList) {
				if (!idList.length) continue;
				const done = await this.removeInBatch(call, key, idList);
				countByKind[kind] = done.removedCount;
				if (done.code !== 0) return done;
			}
			for (const targetId of targetIdList) {
				const done = await this.api.targetRemove(targetId);
				if (done.code !== 0 && done.code !== -3) return done;
				countByKind[THING_TARGET] = (countByKind[THING_TARGET] ?? 0) + 1;
				if (done.code === 0) countByKind[THING_RECIPE] = (countByKind[THING_RECIPE] ?? 0) + Number(done.data?.recipeRemovedCount ?? 0);
			}
			return ok({ countByKind });
		}, { isReload: false });
		const isTold = answer.code === -8 && ['editOff', 'busy'].includes(answer.data?.reason);
		if (isTold) return answer;
		// read back whether all of it went or a part
		await this.load({ isQuiet: true });
		runInAction(() => {
			for (const captureId of captureIdList) if (!this.captureGet(captureId)) this.pageLetGo(captureId);
			if (this.result && !this.captureGet(this.result.captureId)) this.result = null;
			const said = countText(countByKind);
			if (answer.code === 0) this.noticeSet(said ? `Removed ${said}` : 'It was removed already');
			else this.noticeSet(`${said ? `Removed ${said}, then it stopped: ` : ''}${answer.message}`, true);
		});
		// the thing shown is gone: the place that lists its kind
		if (place.kind === PLACE_CAPTURE && !this.captureGet(place.id)) this.placeGo(PLACE_CAPTURES);
		if (place.kind === PLACE_TARGET && !this.targetGet(place.id)) this.placeGo(PLACE_TARGETS);
		if (place.kind === PLACE_RECIPE && !this.recipeGet(place.id)) {
			if (recipeShown && this.targetGet(recipeShown.targetId)) this.placeGo(PLACE_TARGET, recipeShown.targetId);
			else this.placeGo(PLACE_TARGETS);
		}
		if (place.kind === PLACE_EXTRACT && extractIdList.includes(place.id)) this.placeGo(PLACE_EXTRACTS);
		return answer;
	}

	// ------------------------------------------------------------------- captures

	captureOpen(captureId) {
		if (!this.captureGet(captureId)) return fail(-3, 'No such page');
		this.placeGo(PLACE_CAPTURE, captureId);
		return ok();
	}

	// a page kept as a file (what SingleFile saves) added as a capture of the cloud
	async captureAddFile(file) {
		return this.change('Adding the page', async () => {
			const html = await file.text();
			if (!/<html[\s>]/i.test(html.slice(0, 5000)) && !/<!doctype html/i.test(html.slice(0, 500))) return fail(-1, 'The file is no page (html)');
			const said = pageFileRead(html);
			const stored = await gzip(html);
			const pageBytes = new TextEncoder().encode(html);
			const started = await this.api.captureUploadStart({
				url: said.url || `file:///${encodeURIComponent(file.name)}`,
				title: said.title || file.name.replace(/\.html?$/i, ''),
				sizeStoredByte: stored.length, sizeByte: pageBytes.length,
				timeCaptureMs: said.timeMs || file.lastModified || Date.now(), zoneMin: said.zoneMin ?? zoneMinNow(),
				contentType: 'text/html', sha256: await sha256Hex(pageBytes), engine: 'file',
			});
			if (started.code !== 0) return started;
			const upload = started.data.upload;
			const put = await fetch(upload.url, { method: upload.method || 'PUT', headers: upload.headerMap ?? {}, body: stored });
			if (!put.ok) return fail(-9, `The page was not sent (${put.status})`);
			const ended = await this.api.captureUploadEnd(started.data.capture.captureId);
			if (ended.code === 0) setTimeout(() => this.placeGo(PLACE_CAPTURE, ended.data.capture.captureId), 0);
			return ended;
		}, { done: 'The page was added' });
	}

	captureSet(captureId, patch) {
		return this.change('Saving', () => this.api.captureSet(captureId, patch));
	}

	captureRemove(captureId) {
		return this.thingRemove({ captureIdList: [captureId] });
	}

	// -------------------------------------------------------------------- targets

	async targetCreate({ name, description = '', urlPatternList = [] }) {
		const answer = await this.change('Making the extract task', () => this.api.targetCreate({ name, description, urlPatternList, zoneMin: zoneMinNow() }), { done: `The extract task “${name}” was made` });
		return answer.code === 0 ? ok({ targetId: answer.data.target.targetId, name: answer.data.target.name }) : answer;
	}

	targetSet(targetId, patch) {
		return this.change('Saving the extract task', () => this.api.targetSet(targetId, patch));
	}

	// a starter added to the cloud (./starter.js): its extract task (the one of that name, when there is one)
	// and its recipe under it, a draft. then, where a capture of such a page is open, the recipe is run
	async starterAdd(starterId) {
		const starter = STARTER_LIST.find((one) => one.id === starterId);
		if (!starter) return fail(-3, 'No such starter');
		let target = this.targetList.find((one) => one.name.toLowerCase() === starter.target.name.toLowerCase()) ?? null;
		if (!target) {
			const made = await this.targetCreate(starter.target);
			if (made.code !== 0) return made;
			target = this.targetGet(made.data.targetId);
		}
		const saved = await this.recipeSave({ targetId: target.targetId, name: starter.recipe.name, description: starter.recipe.description, content: starter.recipe.content, by: 'person', pageUrl: '' });
		if (saved.code !== 0) return saved;
		const capture = this.captureShown;
		if (capture && this.targetListOfCapture(capture).some((one) => one.targetId === target.targetId) && this.page.status === 'ready') void this.recipeRunAuto(capture.captureId);
		return ok({ targetId: target.targetId, recipeId: saved.data.recipeId });
	}

	// a recipe that still says what a starter said before it was mended: what it says made the
	// starter's of now, as its next version, and run again on the capture open
	async starterMend(recipeId) {
		const got = await this.recipeRead(recipeId);
		if (got.code !== 0) return got;
		const mend = starterMendOf(got.data.content);
		if (!mend) return fail(-3, 'The recipe says something of its own: it is not changed');
		if (got.data.state === STATE_PROVEN) {
			const drafted = await this.recipeStateSet(recipeId, 'draft', { note: 'Changed to what the starter recipe says now' });
			if (drafted.code !== 0) return drafted;
		}
		const saved = await this.recipeSave({ recipeId, content: mend.content });
		if (saved.code !== 0) return saved;
		return this.captureShown ? this.recipeRunOn(recipeId, this.captureShown.captureId) : saved;
	}

	targetRemove(targetId) {
		return this.thingRemove({ targetIdList: [targetId] });
	}

	// -------------------------------------------------------------------- recipes

	// a recipe with what it says, read from the cloud (the one shown: kept in recipeOpen)
	async recipeRead(recipeId) {
		if (this.recipeOpen.recipeId !== recipeId) this.recipeOpen = { recipeId, status: 'loading', recipe: null, message: '' };
		const got = await this.api.recipeGet(recipeId);
		runInAction(() => {
			if (this.recipeOpen.recipeId !== recipeId) return;
			this.recipeOpen = got.code === 0 ? { recipeId, status: 'ready', recipe: got.data.recipe, message: '' } : { recipeId, status: 'error', recipe: null, message: refusalText(got) };
		});
		return got.code === 0 ? ok(got.data.recipe) : fail(got.code, refusalText(got));
	}

	// a recipe made (a draft under an extract task), or what a draft says changed.
	//   { recipeId?, targetId?, name?, description?, content?, pageUrl?, by?, model? }
	async recipeSave({ recipeId = '', targetId = '', name, description, content, pageUrl, by = 'person', model = '' }) {
		if (content !== undefined) {
			const problemList = recipeCheck(content);
			if (problemList.length > 0) return fail(-1, `The recipe does not read: ${problemList.join('; ')}`, { problemList });
		}
		const answer = await this.change(recipeId ? 'Saving the recipe' : 'Making the recipe', () => (recipeId
			? this.api.recipeSet(recipeId, { name, description, content: content === undefined ? undefined : recipeTidy(content), pageUrl })
			: this.api.recipeCreate({ targetId, name, content: recipeTidy(content), description: description ?? '', pageUrl: pageUrl ?? this.captureGet(this.page.captureId)?.url ?? '', by, model, zoneMin: zoneMinNow() })));
		if (answer.code !== 0) return answer;
		const recipe = answer.data.recipe;
		runInAction(() => {
			if (this.recipeOpen.recipeId === recipe.recipeId) this.recipeOpen = { recipeId: recipe.recipeId, status: 'ready', recipe, message: '' };
			if (this.recipeDraft?.recipeId === recipe.recipeId) this.recipeDraft = null;
		});
		return ok({ recipeId: recipe.recipeId, name: recipe.name, version: recipe.version, state: recipe.state, targetId: recipe.targetId });
	}

	async recipeStateSet(recipeId, state, { note = '', by = 'person' } = {}) {
		const answer = await this.change(state === STATE_PROVEN ? 'Marking the recipe proven' : 'Setting the recipe back to draft', () => this.api.recipeStateSet(recipeId, { state, note, by, zoneMin: zoneMinNow() }),
			{ done: state === STATE_PROVEN ? 'The recipe is proven' : 'The recipe is a draft again' });
		if (answer.code !== 0) return answer;
		if (this.recipeOpen.recipeId === recipeId) await this.recipeRead(recipeId);
		return ok({ recipeId, state: answer.data.recipe.state, stateList: answer.data.recipe.stateList.slice(-2) });
	}

	recipeRemove(recipeId) {
		return this.thingRemove({ recipeIdList: [recipeId] });
	}

	// what a recipe says, changed by hand: a draft of the page until it is saved
	recipeDraftBegin() {
		const recipe = this.recipeOpen.recipe;
		if (recipe) this.recipeDraft = { recipeId: recipe.recipeId, content: recipe.content };
	}

	recipeDraftSet(content) {
		if (this.recipeDraft) this.recipeDraft = { ...this.recipeDraft, content };
	}

	recipeDraftEnd() {
		this.recipeDraft = null;
	}

	// ----------------------------------------------------------------------- runs

	resultSet(captureId, source, data) {
		this.result = { captureId, source, chat: data.chat, check: data.check, previewList: data.previewList, selectorList: data.selectorList ?? [], report: runReport(data), timeMs: Date.now(), extractId: '' };
	}

	resultClear() {
		this.result = null;
	}

	// what a tool or a button needs before a run: the capture open with its page read
	async runPageGet(captureId) {
		const id = captureId || (this.place.kind === PLACE_CAPTURE ? this.place.id : this.page.captureId);
		const capture = id ? this.captureGet(id) : null;
		if (!capture) return fail(-3, 'No page is open: open one first (a recipe is run on a page)');
		const page = await this.pageEnsure(id);
		return page.code === 0 ? { code: 0, capture, read: page.read } : fail(page.code, page.message);
	}

	// a recipe that is kept run on a capture: what it found shown, and the run told to the cloud
	// (the runs a recipe keeps, what it is proven by)
	async recipeRunOn(recipeId, captureId = '') {
		const page = await this.runPageGet(captureId);
		if (page.code !== 0) return page;
		const got = await this.recipeRead(recipeId);
		if (got.code !== 0) return got;
		const recipe = got.data;
		const answer = recipeRun(page.read, recipe.content);
		if (answer.code !== 0) return fail(answer.code, answer.message, answer.data);
		const { check } = answer.data;
		runInAction(() => this.resultSet(page.capture.captureId, { kind: SOURCE_RECIPE, recipeId, version: recipe.version, name: recipe.name, state: recipe.state, mend: starterMendOf(recipe.content) }, answer.data));
		const told = await this.change('Keeping the run', () => this.api.recipeRunKeep(recipeId, {
			version: recipe.version, captureId: page.capture.captureId, isPassed: check.isPassed, messageCount: check.messageCount,
			coveragePermille: Math.round(check.coverage.share * 1000), lostCount: check.lostCount, text: check.itemList.map((item) => `${item.isPassed ? 'ok' : 'NOT OK'} · ${item.text}`).join('\n'), zoneMin: zoneMinNow(),
		}), { isAnyMode: true });
		if (this.recipeOpen.recipeId === recipeId) void this.recipeRead(recipeId);
		return ok({ recipe: { recipeId, name: recipe.name, version: recipe.version, state: recipe.state }, capture: { captureId: page.capture.captureId, title: page.capture.title }, isRunKept: told.code === 0, ...this.result.report });
	}

	// the recipes of the extract task of a capture run on it one after another, the proven ones first,
	// until one passes its check. none passed: what the one that came closest found is shown
	async recipeRunAuto(captureId) {
		const capture = this.captureGet(captureId);
		if (!capture) return fail(-3, 'No such page');
		const candidateList = this.recipeListOfCapture(capture).slice(0, RUN_AUTO_MAX);
		if (candidateList.length === 0) return ok({ isRun: false, isPassed: false, triedCount: 0 });
		this.autoRunCaptureId = captureId;
		let best = null;
		let passedId = '';
		for (const recipe of candidateList) {
			const answer = await this.recipeRunOn(recipe.recipeId, captureId);
			if (answer.code !== 0) continue;
			const result = this.result;
			if (!best || result.check.coverage.share - result.check.lostCount / 1000 > best.check.coverage.share - best.check.lostCount / 1000) best = result;
			if (result.check.isPassed) {
				best = result;
				passedId = recipe.recipeId;
				break;
			}
		}
		runInAction(() => {
			this.autoRunCaptureId = '';
			if (best) this.result = best;
			if (!passedId) this.noticeSet(`None of the ${candidateList.length === 1 ? 'recipe' : `${candidateList.length} recipes`} of its extract task passed on this page: tune one, or ask the assistant.`, true);
		});
		return ok({ isRun: true, isPassed: Boolean(passedId), recipeId: passedId, triedCount: candidateList.length });
	}

	// a recipe that is not kept (one being written) tried on the capture open: nothing is told to the cloud
	async recipeTry(content, captureId = '') {
		const page = await this.runPageGet(captureId);
		if (page.code !== 0) return page;
		const answer = recipeRun(page.read, content);
		if (answer.code !== 0) return fail(answer.code, answer.message, answer.data);
		runInAction(() => this.resultSet(page.capture.captureId, { kind: SOURCE_TRY, name: 'a recipe that is not kept yet' }, answer.data));
		return ok({ capture: { captureId: page.capture.captureId, title: page.capture.title }, ...this.result.report });
	}

	// messages pointed at by their lines, or typed: no recipe (core/chat-compose.js)
	async chatCompose(kind, spec, captureId = '') {
		const page = await this.runPageGet(captureId);
		if (page.code !== 0) return page;
		const answer = kind === SOURCE_LINES ? chatOfLines(page.read, spec) : chatOfWritten(page.read, spec);
		if (answer.code !== 0) return fail(answer.code, answer.message, answer.data);
		runInAction(() => this.resultSet(page.capture.captureId, { kind, name: kind === SOURCE_LINES ? 'messages pointed at' : 'messages written by the assistant' }, answer.data));
		return ok({ capture: { captureId: page.capture.captureId, title: page.capture.title }, ...this.result.report });
	}

	// ------------------------------------------------------------------- extracts

	// what the last run found kept as a result of its capture
	async extractKeepResult({ by = '', model = '', note = '' } = {}) {
		const result = this.result;
		if (!result) return fail(-8, 'Nothing was found yet: run a recipe on a page first');
		if (result.extractId) return ok({ extractId: result.extractId, isKeptBefore: true });
		const capture = this.captureGet(result.captureId);
		const isOfRecipe = result.source.kind === SOURCE_RECIPE;
		const answer = await this.change('Keeping the result', () => this.api.extractKeep({
			content: { ...result.chat, url: capture?.url ?? '', zoneMin: capture?.zoneMin ?? zoneMinNow() },
			captureId: capture ? result.captureId : null,
			recipeId: isOfRecipe ? result.source.recipeId : null, recipeVersion: isOfRecipe ? result.source.version : 0,
			by: isOfRecipe ? 'recipe' : by || (result.source.kind === SOURCE_TRY ? 'person' : 'assistant'), model,
			title: result.chat.title || capture?.title || '', note,
			isCheckPassed: result.check.isPassed, checkText: result.check.itemList.map((item) => `${item.isPassed ? 'ok' : 'NOT OK'} · ${item.text}`).join('\n'), zoneMin: zoneMinNow(),
		}), { done: 'Kept in Results' });
		if (answer.code !== 0) return answer;
		runInAction(() => { if (this.result === result) this.result = { ...result, extractId: answer.data.extract.extractId }; });
		return ok({ extractId: answer.data.extract.extractId, title: answer.data.extract.title, messageCount: answer.data.extract.messageCount });
	}

	async extractRead(extractId) {
		if (this.extractOpen.extractId !== extractId) this.extractOpen = { extractId, status: 'loading', extract: null, content: null, message: '' };
		const got = await this.api.extractGet(extractId);
		runInAction(() => {
			if (this.extractOpen.extractId !== extractId) return;
			this.extractOpen = got.code === 0 ? { extractId, status: 'ready', extract: got.data.extract, content: got.data.content, message: '' } : { extractId, status: 'error', extract: null, content: null, message: refusalText(got) };
		});
		return got.code === 0 ? ok(got.data) : fail(got.code, refusalText(got));
	}

	extractSet(extractId, patch) {
		return this.change('Saving', async () => {
			const answer = await this.api.extractSet(extractId, patch);
			if (answer.code === 0) await this.extractRead(extractId);
			return answer;
		});
	}

	extractRemove(extractId) {
		return this.thingRemove({ extractIdList: [extractId] });
	}

	// ----------------------------------------------------- a chat written as a file

	// the form a chat is written in: the person's choice, kept in the browser
	formSet(patch) {
		this.form = formRead({ ...this.form, ...patch, roleName: { ...this.form.roleName, ...(patch.roleName ?? {}) } });
		storageWrite(this.storage, FORM_KEY, this.form);
	}

	// a chat as the file the form says: { text, extension, mime, name }
	chatWritten(chat, more = {}) {
		const whole = { ...chat, ...more };
		const written = chatWrite(whole, this.form);
		return { ...written, name: chatFileName(whole, written.extension) };
	}

	chatDownload(chat, more = {}) {
		const written = this.chatWritten(chat, more);
		this.fileDownload(new Blob([written.text], { type: `${written.mime};charset=utf-8` }), written.name);
	}

	chatCopy(chat, more = {}) {
		return this.textCopy(this.chatWritten(chat, more).text);
	}

	// ------------------------------------------------- what the assistant is told

	// where the person is, in a line a model reads with each message
	contextText() {
		const partList = [];
		const capture = this.captureGet(this.place.kind === PLACE_CAPTURE ? this.place.id : this.page.captureId);
		if (capture && this.page.status === 'ready') {
			const targetList = this.targetListOfCapture(capture);
			partList.push(`the page "${capture.title}" (id ${capture.captureId}, ${capture.url}) is open: ${this.page.info.lineCount} lines in its reading form`);
			partList.push(targetList.length ? `its address is of the extract task${targetList.length === 1 ? '' : 's'} ${targetList.map((target) => `"${target.name}" (id ${target.targetId})`).join(', ')}` : 'its address is of no extract task yet');
		} else partList.push('no page is open');
		if (this.place.kind === PLACE_RECIPE && this.recipeShown) partList.push(`the recipe "${this.recipeShown.name}" (id ${this.recipeShown.recipeId}, ${this.recipeShown.state}) is shown`);
		if (this.result) partList.push(`the last run (${this.result.source.name}) ${this.result.check.isPassed ? 'passed' : 'did not pass'} its check: ${checkLine(this.result.check)}`);
		partList.push(this.isEditing ? 'Edit is on' : 'Edit is off: nothing can be saved, kept or removed until the person turns it on at the top');
		return partList.join('; ');
	}

	// the reading form of the capture open, as the tools of the assistant read it
	pageTool(name, args = {}) {
		const open = this.pageReadOpen();
		if (!open) return fail(-3, 'No page is open: call pageOpen first');
		if (name === 'outline') return readOutline(open.read, args);
		if (name === 'search') return readSearch(open.read, args);
		if (name === 'find') return readFind(open.read, args);
		if (name === 'lines') return readLines(open.read, args.from, args.to);
		if (name === 'text') return readText(open.read, args);
		return fail(-1, `no such way to read a page: ${name}`);
	}
}
