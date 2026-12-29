// What the workbench says in words and how it names its places (../../doc/README.md). Pure.

import { fileNameClean, timeShow } from '../../core/chat-write.js';

export const PLACE_OVERVIEW = 'overview';
export const PLACE_CAPTURES = 'captures';
export const PLACE_CAPTURE = 'capture';
export const PLACE_TARGETS = 'targets';
export const PLACE_TARGET = 'target';
export const PLACE_RECIPE = 'recipe';
export const PLACE_EXTRACTS = 'extracts';
export const PLACE_EXTRACT = 'extract';
// a tab of the browser being captured (where the workbench can capture one: in the extension)
export const PLACE_TAB = 'tab';
const PLACE_KIND_LIST = [PLACE_OVERVIEW, PLACE_CAPTURES, PLACE_CAPTURE, PLACE_TARGETS, PLACE_TARGET, PLACE_RECIPE, PLACE_EXTRACTS, PLACE_EXTRACT, PLACE_TAB];

export const STATE_DRAFT = 'draft';
export const STATE_PROVEN = 'proven';

// a place as the address of the portal says it: kind, or kind:id
export function placeBuild(kind, id = '') {
	return id ? `${kind}:${id}` : kind === PLACE_OVERVIEW ? '' : kind;
}

export function placeRead(at) {
	const text = String(at ?? '');
	const cut = text.indexOf(':');
	const kind = cut < 0 ? text : text.slice(0, cut);
	if (!PLACE_KIND_LIST.includes(kind)) return { kind: PLACE_OVERVIEW, id: '' };
	return { kind, id: cut < 0 ? '' : text.slice(cut + 1) };
}

// the kinds of things that are kept and removed: how each is called, where it is listed, its id
export const THING_CAPTURE = 'capture';
export const THING_TARGET = 'target';
export const THING_RECIPE = 'recipe';
export const THING_EXTRACT = 'extract';
export const THING_BY_KIND = Object.freeze({
	[THING_CAPTURE]: { title: 'Single HTML', word: 'single HTML file', wordMany: 'single HTML files', idKey: 'captureId', place: PLACE_CAPTURES },
	[THING_TARGET]: { title: 'Extract tasks', word: 'extract task', wordMany: 'extract tasks', idKey: 'targetId', place: PLACE_TARGETS },
	[THING_RECIPE]: { title: 'Recipes', word: 'recipe', wordMany: 'recipes', idKey: 'recipeId', place: PLACE_TARGETS },
	[THING_EXTRACT]: { title: 'Results', word: 'result', wordMany: 'results', idKey: 'extractId', place: PLACE_EXTRACTS },
});
export const thingNameOf = (kind, thing) => String((kind === THING_CAPTURE || kind === THING_EXTRACT ? thing?.title || thing?.url : thing?.name) || '(no title)');

// "2 recipes, 1 result": the counts that are not 0, in words
export function countText(countByKind) {
	return Object.entries(countByKind).filter(([, count]) => count > 0).map(([kind, count]) => plural(count, THING_BY_KIND[kind].word, THING_BY_KIND[kind].wordMany)).join(', ');
}

export const plural = (count, word, wordMany = `${word}s`) => `${Number(count ?? 0).toLocaleString('en-US')} ${Number(count) === 1 ? word : wordMany}`;

export function sizeText(byteCount) {
	const size = Number(byteCount ?? 0);
	if (size < 1024) return `${size} B`;
	if (size < 1024 * 1024) return `${(size / 1024).toFixed(size < 10240 ? 1 : 0)} KB`;
	return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

// the zone of this browser, in minutes (+09:00 = 540)
export const zoneMinNow = () => -new Date().getTimezoneOffset();

// a moment with the zone it was said in: 2026-12-28 18:08 +09
export function timeText(timeMs, zoneMin) {
	return timeShow(Number(timeMs), Number.isFinite(zoneMin) ? zoneMin : zoneMinNow()) || '–';
}

// the name of the html of a capture as a file, as the extension names one it downloads:
// Tide tables (2026-12-28 23.30.05 +09).html
export function captureFileName(capture) {
	const zoneMin = Number.isFinite(capture?.zoneMin) ? capture.zoneMin : zoneMinNow();
	const time = Number(capture?.timeCaptureMs);
	const second = Number.isFinite(time) ? String(new Date(time).getUTCSeconds()).padStart(2, '0') : '';
	const [date = '', clock = '', zone = ''] = time > 0 ? timeText(time, zoneMin).split(' ') : [];
	const when = date ? ` (${date} ${clock.replace(':', '.')}.${second} ${zone.replace(':', '')})` : '';
	return `${fileNameClean(capture?.title) || 'page'}${when}.html`;
}

// whether an address is one a pattern names: a * stands for any run of characters
export function urlPatternMatch(pattern, url) {
	const text = String(pattern ?? '').trim();
	if (!text) return false;
	const source = text.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*');
	try {
		return new RegExp(`^${source}$`, 'i').test(String(url ?? '').trim());
	} catch {
		return false;
	}
}

// the extract tasks whose pages an address is one of
export function targetListOfUrl(targetList, url) {
	return (targetList ?? []).filter((target) => (target.urlPatternList ?? []).some((pattern) => urlPatternMatch(pattern, url)));
}

// what a refusal of the service says, in words a person reads
export function refusalText(answer) {
	const reason = answer?.data?.reason ?? answer?.data?.limit ?? '';
	const message = String(answer?.message ?? '').trim();
	if (answer?.code === -9) return `The service was not reached${message ? `: ${message}` : ''}`;
	if (reason === 'proven') return 'A proven recipe is not changed: set it back to draft first, or copy it as a new recipe.';
	if (reason === 'notRun') return 'A recipe is proven by a run: run it on a page first.';
	if (reason === 'runStale') return 'The recipe changed since its last run: run it again first.';
	if (reason === 'runFailed') return 'The last run of the recipe did not pass its check: it stays a draft.';
	if (reason === 'nameTaken') return 'Another extract task has that name.';
	return message ? message[0].toUpperCase() + message.slice(1) : `The service refused (${answer?.code ?? '?'})`;
}

// a run in a line: 4 messages · 100.0% of the words · nothing lost
export function checkLine(check) {
	if (!check) return '';
	const share = check.coverage ? `${(Number(check.coverage.share) * 100).toFixed(1)}% of the words` : '';
	return [plural(check.messageCount, 'message'), share, check.lostCount ? `${plural(check.lostCount, 'word')} not written` : 'every word written'].filter(Boolean).join(' · ');
}

export function runLine(run) {
	if (!run) return '';
	return [plural(run.messageCount, 'message'), `${(Number(run.coveragePermille ?? 0) / 10).toFixed(1)}% of the words`, run.lostCount ? `${plural(run.lostCount, 'word')} not written` : 'every word written'].join(' · ');
}

// the latest run of a recipe on a capture, among the runs it keeps
export function runOfCapture(recipe, captureId) {
	const runList = (recipe?.runList ?? []).filter((run) => run.captureId === captureId);
	return runList[runList.length - 1] ?? null;
}

// what a file a person adds says of itself: SingleFile writes the address and the moment it saved
// the page into a comment at the top of the file
//   -> { url, timeMs, zoneMin, title }  (each '' / 0 when the file does not say)
export function pageFileRead(html) {
	const head = String(html ?? '').slice(0, 20000);
	const comment = head.match(/<!--([\s\S]*?)-->/)?.[1] ?? '';
	const url = comment.match(/^\s*url:\s*(\S+)\s*$/m)?.[1] ?? head.match(/<link[^>]+rel=["']?canonical["']?[^>]*href=["']?([^"'\s>]+)/i)?.[1] ?? '';
	const saved = comment.match(/^\s*saved date:\s*(.+?)\s*$/m)?.[1] ?? '';
	let timeMs = 0;
	let zoneMin = null;
	if (saved) {
		const parsed = Date.parse(saved.replace(/\s*\([^)]*\)\s*$/, ''));
		if (Number.isFinite(parsed)) timeMs = parsed;
		const zone = saved.match(/GMT([+-])(\d{2}):?(\d{2})/);
		if (zone) zoneMin = (zone[1] === '-' ? -1 : 1) * (Number(zone[2]) * 60 + Number(zone[3]));
	}
	const title = (head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').replace(/\s+/g, ' ').trim();
	return { url, timeMs, zoneMin, title };
}

// a recipe to start from: the shape, with selectors that stand for those of a page (they name
// nothing on a real page until they are written)
export const RECIPE_BLANK = Object.freeze({
	kind: 'chat',
	fit: [{ select: 'main' }],
	message: [
		{ role: 'user', select: '[data-role=user]', content: 'text' },
		{ role: 'assistant', select: '[data-role=assistant]', content: 'markdown' },
	],
	drop: ['button', 'svg'],
});

// the rows of the places at the left, as a tree of the kit takes them: [{ id, parentId, name, isFolder, kind, text, thing }]
// (text: how many it holds). an extract task holds its recipes
export function sideItemListBuild({ captureList = [], targetList = [], recipeList = [], extractTotal = 0 } = {}) {
	const itemList = [
		{ id: PLACE_OVERVIEW, parentId: null, name: 'Overview', isFolder: false, kind: PLACE_OVERVIEW, text: '' },
		{ id: PLACE_CAPTURES, parentId: null, name: 'Single HTML', isFolder: false, kind: PLACE_CAPTURES, text: String(captureList.length) },
		{ id: PLACE_TARGETS, parentId: null, name: 'Extract tasks', isFolder: true, kind: PLACE_TARGETS, text: String(targetList.length) },
	];
	for (const target of targetList) {
		const ownList = recipeList.filter((recipe) => recipe.targetId === target.targetId);
		const targetPlace = placeBuild(PLACE_TARGET, target.targetId);
		itemList.push({ id: targetPlace, parentId: PLACE_TARGETS, name: target.name, isFolder: ownList.length > 0, kind: PLACE_TARGET, text: String(ownList.length), thing: target });
		for (const recipe of ownList) {
			itemList.push({ id: placeBuild(PLACE_RECIPE, recipe.recipeId), parentId: targetPlace, name: recipe.name, isFolder: false, kind: PLACE_RECIPE, text: recipe.state, thing: recipe });
		}
	}
	itemList.push({ id: PLACE_EXTRACTS, parentId: null, name: 'Results', isFolder: false, kind: PLACE_EXTRACTS, text: String(extractTotal) });
	return itemList;
}

// the row of the side that is marked for a place: a capture and a result have no row of their own
export function placeSideKeyOf(place) {
	if (place.kind === PLACE_CAPTURE || place.kind === PLACE_TAB) return PLACE_CAPTURES;
	if (place.kind === PLACE_EXTRACT) return PLACE_EXTRACTS;
	return place.id ? placeBuild(place.kind, place.id) : place.kind;
}
