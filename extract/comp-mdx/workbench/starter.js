// Starter targets: kinds of pages the workbench knows a recipe for from the start, so the first
// page of such a site is read without anything being written first. A starter is DATA a person adds
// to their cloud by one press: an extract task, and a recipe under it, a draft like any other (it is
// proven, or mended, on the person's own pages; sites change how their pages are built).
//
// A starter goes in here only with a recipe that was run on real captures of the site and passed.
//
// A starter that is mended here says what it said before (contentBeforeList): a recipe in a cloud that
// still says that is offered the mended one (starterMendOf).
// Pure.

import { urlPatternMatch } from './extract-format.js';

export const STARTER_LIST = Object.freeze([
	{
		id: 'chatgpt',
		target: {
			name: 'ChatGPT',
			description: 'The chats of ChatGPT (chatgpt.com).',
			urlPatternList: ['https://chatgpt.com/*', 'https://chat.openai.com/*'],
		},
		recipe: {
			name: 'Turns by data-turn-key',
			description: 'A starter recipe that came with Tab Utils, for the pages of chatgpt.com as they were built in December 2026: a turn is marked data-turn-key, what the person typed stands in data-user-message-bubble, an answer in data-response-body, a code block in data-code-block; where an answer is drawn by the widgets of late December 2026, bold words and dividing lines are data-w-component. It passed on pages of both kinds; an older or newer build may need a recipe of its own.',
			content: {
				kind: 'chat',
				fit: [{ select: '[data-turn-key]' }],
				area: '[data-turn-key]',
				message: [
					{ role: 'user', select: '[data-user-message-bubble=true]', content: 'text' },
					{ role: 'assistant', select: '[data-response-body]' },
				],
				drop: ['h4[data-conversation-role]', '[data-markdown-copy=exclude]', 'button', 'svg'],
				block: [
					{ select: '[data-code-block]', as: 'code', language: { attr: 'data-language' }, text: { select: 'code' } },
					{ select: '[data-w-component=bold]', as: 'strong' },
					{ select: '[data-w-component=divider]', as: 'divider' },
				],
				time: { select: 'time[datetime]', attr: 'datetime' },
			},
			contentBeforeList: [
				{
					kind: 'chat',
					fit: [{ select: '[data-turn-key]' }],
					area: '[data-turn-key]',
					message: [
						{ role: 'user', select: '[data-user-message-bubble=true]', content: 'text' },
						{ role: 'assistant', select: '[data-response-body]' },
					],
					drop: ['h4[data-conversation-role]', '[data-markdown-copy=exclude]', 'button', 'svg'],
					block: [{ select: '[data-code-block]', as: 'code', language: { attr: 'data-language' }, text: { select: 'code' } }],
					time: { select: 'time[datetime]', attr: 'datetime' },
				},
			],
			mendSays: 'It keeps bold words and dividing lines of the answers ChatGPT draws since late December 2026.',
		},
	},
]);

// the starter whose pages an address is one of, or null
export function starterOfUrl(url) {
	return STARTER_LIST.find((starter) => starter.target.urlPatternList.some((pattern) => urlPatternMatch(pattern, url))) ?? null;
}

// the starters a cloud does not hold yet: none of its extract tasks has the starter's name
export function starterListMissing(targetList) {
	const nameSet = new Set((targetList ?? []).map((target) => String(target.name).toLowerCase()));
	return STARTER_LIST.filter((starter) => !nameSet.has(starter.target.name.toLowerCase()));
}

// a value with the keys of its objects in one order, so two that say the same are the same text
function sayOf(value) {
	if (Array.isArray(value)) return `[${value.map(sayOf).join(',')}]`;
	if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((key) => `${key}:${sayOf(value[key])}`).join(',')}}`;
	return JSON.stringify(value) ?? '';
}

// the starter whose earlier form a recipe still says, or null: { id, content, says }
export function starterMendOf(content) {
	const said = sayOf(content);
	const starter = STARTER_LIST.find((one) => (one.recipe.contentBeforeList ?? []).some((before) => sayOf(before) === said));
	return starter ? { id: starter.id, content: starter.recipe.content, says: starter.recipe.mendSays ?? '' } : null;
}
