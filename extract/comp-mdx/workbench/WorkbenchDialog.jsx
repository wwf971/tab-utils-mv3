import { useEffect, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { Plus, X } from 'lucide-react';
import { Box, Button, Checkbox, CircularProgress, FormControlLabel, IconButton, TextField, Tooltip, Typography } from '@wwf971/react-comp-misc/mui/material.js';
import { DataTable, FormDialog, SearchField, SelectField } from '@wwf971/react-comp-misc/mui';
import { CheckList } from '@wwf971/react-comp-misc/mui/FormFields.jsx';
import { FORM_LIST } from '../../core/chat-write.js';
import { PLACE_CAPTURE, PLACE_RECIPE, PLACE_TAB, PLACE_TARGET, RECIPE_BLANK, STATE_PROVEN, THING_BY_KIND, THING_CAPTURE, THING_EXTRACT, THING_RECIPE, THING_TARGET, plural, targetListOfUrl, thingNameOf, timeText } from './extract-format.js';
import { DIALOG_CAPTURE_SAYS, DIALOG_FORM, DIALOG_RECIPE_NEW, DIALOG_RECIPE_RUN, DIALOG_RECIPE_SAYS, DIALOG_RECIPE_STATE, DIALOG_REMOVE, DIALOG_TAB_PICK, DIALOG_TARGET } from './WorkbenchStore.js';

// The dialogs of the workbench, one at a time (store.dialog): every form is here, one level under
// the places, which show what there is. A dialog closes once its change is done and read back; a
// refusal is said where the workbench says what happened, and the dialog stays with its words.

// a write run from a dialog: the dialog waits, and closes once it is done
function useRun(store) {
	const [isBusy, busySet] = useState(false);
	const run = async (write, after) => {
		busySet(true);
		const result = await write();
		busySet(false);
		if (result?.code === 0) {
			store.dialogClose();
			after?.(result);
		}
	};
	return [isBusy, run];
}

const field = (label, value, onChange, { placeholder, autoFocus = false, multiline = false, helperText } = {}) => (
	<TextField label={label} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} autoFocus={autoFocus} multiline={multiline} minRows={multiline ? 2 : undefined}
		helperText={helperText} slotProps={{ inputLabel: { shrink: true } }} />
);

// texts written one a row (the addresses of an extract task): a row is typed, taken out, added
function TextRows({ label, valueList, onChange, placeholder, addLabel }) {
	return (
		<Box>
			<Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>{label}</Typography>
			<Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
				{valueList.map((value, index) => (
					// eslint-disable-next-line react/no-array-index-key -- rows have no identity but their place
					<Box key={index} sx={{ display: 'flex', gap: 0.5, alignItems: 'center' }}>
						<TextField size="small" fullWidth value={value} placeholder={placeholder} onChange={(event) => onChange(valueList.map((one, at) => (at === index ? event.target.value : one)))}
							slotProps={{ htmlInput: { 'aria-label': `${label} ${index + 1}` } }} />
						<Tooltip title="Take this row out"><IconButton size="small" aria-label="Take this row out" onClick={() => onChange(valueList.filter((_one, at) => at !== index))}><X size={14} /></IconButton></Tooltip>
					</Box>
				))}
				<Box><Button size="small" startIcon={<Plus size={14} />} onClick={() => onChange([...valueList, ''])}>{addLabel}</Button></Box>
			</Box>
		</Box>
	);
}

const TargetDialog = observer(function TargetDialog({ store, dialog }) {
	const target = dialog.target ?? null;
	const [name, nameSet] = useState(target?.name ?? dialog.name ?? '');
	const [description, descriptionSet] = useState(target?.description ?? '');
	const [patternList, patternListSet] = useState(target?.urlPatternList?.length ? target.urlPatternList : [dialog.pattern ?? '']);
	const [isBusy, run] = useRun(store);
	const patternSent = patternList.map((one) => one.trim()).filter(Boolean);
	const isTaken = store.targetList.some((one) => one.targetId !== target?.targetId && one.name.toLowerCase() === name.trim().toLowerCase());
	const isChanged = !target || name.trim() !== target.name || description.trim() !== (target.description ?? '') || JSON.stringify(patternSent) !== JSON.stringify(target.urlPatternList ?? []);
	const why = !name.trim() ? 'Type its name.' : isTaken ? 'Another extract task has that name.' : !isChanged ? 'Nothing was changed.' : '';
	return (
		<FormDialog title={target ? 'Edit the extract task' : 'New extract task'} lead="An extract task is a kind of page: the chats of one site. Its recipes say how the content of such pages is found." actionLabel={target ? 'Save' : 'Make'}
			isDisabled={Boolean(why) || isBusy} actionWhy={why || 'A moment.'} onClose={store.dialogClose}
			onAction={() => run(
				() => (target ? store.targetSet(target.targetId, { name: name.trim(), description: description.trim(), urlPatternList: patternSent }) : store.targetCreate({ name: name.trim(), description: description.trim(), urlPatternList: patternSent })),
				(result) => { if (!target && result.data?.targetId) store.placeGo(PLACE_TARGET, result.data.targetId); },
			)}>
			{field('Name', name, nameSet, { autoFocus: true, placeholder: 'ChatGPT' })}
			{field('What kind of page it is', description, descriptionSet, { multiline: true, placeholder: 'The chats of chatgpt.com' })}
			<TextRows label="The addresses its pages have (a * stands for anything)" valueList={patternList} onChange={patternListSet} placeholder="https://chatgpt.com/*" addLabel="Add an address" />
		</FormDialog>
	);
});

const RecipeNewDialog = observer(function RecipeNewDialog({ store, dialog }) {
	const [targetId, targetIdSet] = useState(dialog.targetId ?? store.targetList[0]?.targetId ?? '');
	const [name, nameSet] = useState(dialog.name ?? '');
	const [description, descriptionSet] = useState('');
	const [fromId, fromIdSet] = useState(dialog.fromRecipeId ?? '');
	const [isBusy, run] = useRun(store);
	const why = !targetId ? 'Choose the extract task it goes under.' : !name.trim() ? 'Type its name.' : '';
	const make = async () => {
		let content = RECIPE_BLANK;
		if (fromId) {
			const got = await store.recipeRead(fromId);
			if (got.code !== 0) return got;
			content = got.data.content;
		}
		return store.recipeSave({ targetId, name: name.trim(), description: description.trim(), content: JSON.parse(JSON.stringify(content)), by: 'person', pageUrl: dialog.pageUrl ?? '' });
	};
	return (
		<FormDialog title="New recipe" lead="A recipe says how the content of the pages of its extract task is found. It starts as a draft, and is proven once a run of it on a page passes its check." actionLabel="Make"
			isDisabled={Boolean(why) || isBusy} actionWhy={why || 'A moment.'} onClose={store.dialogClose}
			onAction={() => run(make, (result) => { if (result.data?.recipeId) store.placeGo(PLACE_RECIPE, result.data.recipeId); })}>
			<SelectField label="Extract task" value={targetId} onChange={targetIdSet} optionList={store.targetList.map((one) => ({ value: one.targetId, label: one.name }))} />
			{field('Name', name, nameSet, { autoFocus: true, placeholder: 'Turns by data-turn-key' })}
			{field('What pages it is for', description, descriptionSet, { multiline: true, placeholder: 'The build of December 2026' })}
			<SelectField label="It starts as" value={fromId} onChange={fromIdSet} emptyLabel="An empty recipe"
				optionList={[{ value: '', label: 'An empty recipe' }, ...store.recipeList.map((one) => ({ value: one.recipeId, label: `A copy of “${one.name}” (${store.targetGet(one.targetId)?.name ?? 'an extract task'})` }))]} />
		</FormDialog>
	);
});

const RecipeSaysDialog = observer(function RecipeSaysDialog({ store, dialog }) {
	const { recipe } = dialog;
	const [name, nameSet] = useState(recipe.name ?? '');
	const [description, descriptionSet] = useState(recipe.description ?? '');
	const [pageUrl, pageUrlSet] = useState(recipe.pageUrl ?? '');
	const [isBusy, run] = useRun(store);
	const patch = {
		...(name.trim() !== recipe.name ? { name: name.trim() } : {}),
		...(description.trim() !== (recipe.description ?? '') ? { description: description.trim() } : {}),
		...(pageUrl.trim() !== (recipe.pageUrl ?? '') ? { pageUrl: pageUrl.trim() } : {}),
	};
	const why = !name.trim() ? 'A recipe has a name.' : Object.keys(patch).length === 0 ? 'Nothing was changed.' : '';
	return (
		<FormDialog title="Name and description of the recipe" actionLabel="Save" isDisabled={Boolean(why) || isBusy} actionWhy={why || 'A moment.'} onClose={store.dialogClose}
			onAction={() => run(() => store.recipeSave({ recipeId: recipe.recipeId, ...patch }))}>
			{field('Name', name, nameSet, { autoFocus: true })}
			{field('What pages it is for', description, descriptionSet, { multiline: true })}
			{field('The page it was written for', pageUrl, pageUrlSet, { placeholder: 'https://…' })}
		</FormDialog>
	);
});

const RecipeStateDialog = observer(function RecipeStateDialog({ store, dialog }) {
	const { recipe, state } = dialog;
	const [note, noteSet] = useState('');
	const [isBusy, run] = useRun(store);
	const isProven = state === STATE_PROVEN;
	const run0 = recipe.runList?.[recipe.runList.length - 1];
	return (
		<FormDialog title={isProven ? 'Mark the recipe proven?' : 'Set the recipe back to draft?'} width="xs" actionLabel={isProven ? 'Mark proven' : 'Set back to draft'} isDisabled={isBusy} actionWhy="A moment."
			lead={isProven
				? `Its latest run, on “${run0?.captureTitle || 'a page'}” (${timeText(run0?.timeMs, run0?.zoneMin)}), passed its check. Proven, what it says is not changed until it is set back to draft.`
				: 'A draft can be changed again. Its history keeps that it was proven, and on which capture.'}
			onClose={store.dialogClose} onAction={() => run(() => store.recipeStateSet(recipe.recipeId, state, { note: note.trim() }))}>
			{field(isProven ? 'A note (what was looked at)' : 'Why', note, noteSet, { autoFocus: true, multiline: true, placeholder: isProven ? 'Every message read through' : 'It misses the tables of newer pages' })}
		</FormDialog>
	);
});

const RecipeRunDialog = observer(function RecipeRunDialog({ store, dialog }) {
	const recipe = store.recipeGet(dialog.recipeId);
	const fitList = recipe ? store.captureList.filter((capture) => store.targetListOfCapture(capture).some((target) => target.targetId === recipe.targetId)) : [];
	const restList = store.captureList.filter((capture) => !fitList.includes(capture));
	const optionList = [...fitList, ...restList].map((capture) => ({ value: capture.captureId, label: `${capture.title || capture.url} · ${timeText(capture.timeCaptureMs, capture.zoneMin)}${fitList.includes(capture) ? '' : ' (of another extract task)'}` }));
	const [captureId, captureIdSet] = useState(optionList[0]?.value ?? '');
	const [isBusy, busySet] = useState(false);
	const why = !optionList.length ? 'No page is kept yet: add one in Single HTML first.' : !captureId ? 'Choose the page.' : '';
	const chosen = store.captureGet(captureId);
	return (
		<FormDialog title="Run the recipe on a page" lead="The recipe is run on a page you extracted as single HTML; what it found is shown with the page." actionLabel={chosen ? `Run on “${(chosen.title || chosen.url).slice(0, 40)}”` : 'Run'}
			isDisabled={Boolean(why) || isBusy} actionWhy={why || 'A moment.'} onClose={store.dialogClose}
			onAction={async () => {
				busySet(true);
				const answer = await store.recipeRunOn(dialog.recipeId, captureId);
				busySet(false);
				if (answer.code !== 0) {
					store.noticeSet(answer.message, true);
					return;
				}
				store.dialogClose();
				store.placeGo(PLACE_CAPTURE, captureId);
			}}>
			<SelectField label="Page" value={captureId} onChange={captureIdSet} optionList={optionList} isSearchable />
		</FormDialog>
	);
});

const CaptureSaysDialog = observer(function CaptureSaysDialog({ store, dialog }) {
	const { capture } = dialog;
	const [title, titleSet] = useState(capture.title ?? '');
	const [note, noteSet] = useState(capture.note ?? '');
	const [isBusy, run] = useRun(store);
	const patch = { ...(title.trim() !== (capture.title ?? '') ? { title: title.trim() } : {}), ...(note.trim() !== (capture.note ?? '') ? { note: note.trim() } : {}) };
	const why = Object.keys(patch).length === 0 ? 'Nothing was changed.' : '';
	return (
		<FormDialog title="Title and note of the page" actionLabel="Save" isDisabled={Boolean(why) || isBusy} actionWhy={why || 'A moment.'} onClose={store.dialogClose}
			onAction={() => run(() => store.captureSet(capture.captureId, patch))}>
			{field('Title', title, titleSet, { autoFocus: true })}
			{field('Note', note, noteSet, { multiline: true })}
		</FormDialog>
	);
});

const CHECK_OPTION_LIST = [
	{ value: 'isTitleShown', label: 'The title of the chat' },
	{ value: 'isSourceShown', label: 'The address of the page and when it was captured' },
	{ value: 'isFrontMatter', label: 'A head of front matter (title, source, time)' },
	{ value: 'isModelShown', label: 'The model, beside who speaks (when the page says it)' },
	{ value: 'isTimeShown', label: 'The time of a message (when the page says it)' },
	{ value: 'isHeadingShifted', label: 'Headings inside a message go below the heading of the message' },
	{ value: 'isMathKept', label: 'MDX: formulas ($…$) left as they are' },
];

// how a chat is written as a file: the person's choice, used by every file written after
const FormDialogOfFile = observer(function FormDialogOfFile({ store }) {
	const [form, formSet] = useState(store.form);
	const patch = (more) => formSet({ ...form, ...more });
	const isMdx = form.form === 'mdx';
	return (
		<FormDialog title="How a chat is written as a file" lead="Used for every file written from here on; what was found on a page is kept as it is, and can be written again another way." actionLabel="Use"
			isDisabled={false} onClose={store.dialogClose} onAction={() => { store.formSet(form); store.dialogClose(); }}>
			<SelectField label="Form" value={form.form} onChange={(value) => patch({ form: value })} optionList={FORM_LIST.map((one) => ({ value: one.id, label: `${one.label} (.${one.extension})` }))} />
			<CheckList optionList={CHECK_OPTION_LIST.filter((one) => (one.value === 'isMathKept' ? isMdx : one.value === 'isHeadingShifted' ? form.form === 'heading' : true))}
				valueList={CHECK_OPTION_LIST.filter((one) => form[one.value]).map((one) => one.value)}
				onChange={(valueList) => patch(Object.fromEntries(CHECK_OPTION_LIST.map((one) => [one.value, valueList.includes(one.value)])))} />
			{form.form === 'heading' ? <SelectField label="The heading of a message" value={String(form.headingLevel)} onChange={(value) => patch({ headingLevel: Number(value) })}
				optionList={[1, 2, 3, 4].map((level) => ({ value: String(level), label: `${'#'.repeat(level)}  (level ${level})` }))} /> : null}
			<SelectField label="Lines of a message that was typed" value={form.plainBreak} onChange={(value) => patch({ plainBreak: value })}
				optionList={[{ value: 'hard', label: 'Every line break kept (a hard break)' }, { value: 'keep', label: 'Left as they are (a line break alone joins the lines)' }]} />
			<Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>
				{field('The person is called', form.roleName.user, (value) => patch({ roleName: { ...form.roleName, user: value } }))}
				{field('The assistant is called', form.roleName.assistant, (value) => patch({ roleName: { ...form.roleName, assistant: value } }))}
				{isMdx ? field('The component of the chat', form.componentChat, (value) => patch({ componentChat: value }), { helperText: 'A name beginning with a capital' }) : null}
				{isMdx ? field('The component of a message', form.componentMessage, (value) => patch({ componentMessage: value })) : null}
			</Box>
		</FormDialog>
	);
});

const NAME_SHOWN_MAX = 6;

// some things of one kind removed: which, what goes with them, and what the person lets go with them
const RemoveDialog = observer(function RemoveDialog({ store, dialog }) {
	const { thingKind: kind, idList } = dialog;
	const { word, wordMany, idKey } = THING_BY_KIND[kind];
	const [isPageToo, isPageTooSet] = useState(false);
	const [isResultToo, isResultTooSet] = useState(false);
	const [isBusy, run] = useRun(store);
	const idSet = new Set(idList);
	const thingList = store.thingListAll(kind).filter((one) => idSet.has(one[idKey]));
	const held = store.thingHeldBy(kind, idList);
	const captureIdList = isPageToo ? held.captureIdList : [];
	const extractIdList = isResultToo ? held.extractIdList : [];
	const total = thingList.length + held.recipeIdList.length + captureIdList.length + extractIdList.length;
	const isOne = thingList.length === 1;
	const it = isOne ? 'it' : 'them';
	const sent = {
		captureIdList: kind === THING_CAPTURE ? idList : captureIdList,
		targetIdList: kind === THING_TARGET ? idList : [],
		recipeIdList: kind === THING_RECIPE ? idList : [],
		extractIdList: kind === THING_EXTRACT ? idList : extractIdList,
	};
	const tick = (isOn, set, label) => <FormControlLabel control={<Checkbox size="small" checked={isOn} onChange={(event) => set(event.target.checked)} sx={{ py: 0.25 }} />} label={<Typography variant="body2">{label}</Typography>} />;
	return (
		<FormDialog title={isOne ? `Remove the ${word}?` : `Remove ${plural(thingList.length, word, wordMany)}?`} width="xs" actionColor="error" actionLabel={total > 1 ? `Remove all ${total}` : 'Remove'}
			isDisabled={isBusy || !thingList.length} actionWhy={thingList.length ? 'A moment.' : 'It was removed already.'} onClose={store.dialogClose} onAction={() => run(() => store.thingRemove(sent))}>
			<Box component="ul" sx={{ m: 0, pl: 2.25, fontSize: 14, overflowWrap: 'anywhere' }}>
				{thingList.slice(0, NAME_SHOWN_MAX).map((one) => <li key={one[idKey]}>{thingNameOf(kind, one)}{kind === THING_CAPTURE ? <Typography component="span" variant="body2" color="text.secondary"> · {timeText(one.timeCaptureMs, one.zoneMin)}</Typography> : null}</li>)}
				{thingList.length > NAME_SHOWN_MAX ? <li>and {(thingList.length - NAME_SHOWN_MAX).toLocaleString('en-US')} more</li> : null}
			</Box>
			<Typography variant="body2" color="text.secondary">
				{held.recipeIdList.length ? `${plural(held.recipeIdList.length, 'recipe')} under ${it} ${held.recipeIdList.length === 1 ? 'goes' : 'go'} with ${it}. ` : ''}What is removed cannot be brought back.
			</Typography>
			{held.captureIdList.length || held.extractIdList.length ? (
				<Box sx={{ display: 'flex', flexDirection: 'column' }}>
					{held.captureIdList.length ? tick(isPageToo, isPageTooSet, `Also remove ${isOne ? 'its' : 'their'} ${plural(held.captureIdList.length, 'single HTML file')}`) : null}
					{held.extractIdList.length ? tick(isResultToo, isResultTooSet, `Also remove the ${plural(held.extractIdList.length, 'result')} ${kind === THING_CAPTURE ? `found on ${it}` : kind === THING_RECIPE ? `${isOne ? 'it' : 'they'} found` : `of ${it}`}`) : null}
				</Box>
			) : null}
		</FormDialog>
	);
});

// a tab of the browser chosen to be extracted: choosing marks it, the button captures it
const TabPickDialog = observer(function TabPickDialog({ store }) {
	const [tabList, tabListSet] = useState(null);
	const [tabId, tabIdSet] = useState(null);
	const [text, textSet] = useState('');
	useEffect(() => {
		let isLive = true;
		void store.tabSource.tabListGet().then((list) => {
			if (!isLive) return;
			tabListSet(list);
			// the tab the person was last on stands first, and is the one offered
			tabIdSet((list.find((tab) => tab.isActive) ?? list[0])?.tabId ?? null);
		});
		return () => { isLive = false; };
	}, [store]);
	const wordList = text.toLowerCase().split(/\s+/).filter(Boolean);
	const shownList = (tabList ?? []).filter((tab) => wordList.every((word) => `${tab.title} ${tab.url}`.toLowerCase().includes(word)))
		.sort((one, other) => Number(other.isActive) - Number(one.isActive));
	const chosen = (tabList ?? []).find((tab) => tab.tabId === tabId) ?? null;
	const why = tabList === null ? 'Reading the tabs…' : !tabList.length ? 'No tab of this browser shows a page of the web.' : !chosen ? 'Choose the tab.' : '';
	return (
		<FormDialog title="Extract a tab" lead="The page of the tab is extracted as a single HTML file and kept in your tab cloud; then the recipes of its extract task are run on it." width="md"
			actionLabel={chosen ? `Extract “${chosen.title.slice(0, 40)}${chosen.title.length > 40 ? '…' : ''}”` : 'Extract'} isDisabled={Boolean(why)} actionWhy={why} onClose={store.dialogClose}
			onAction={() => { store.dialogClose(); store.placeGo(PLACE_TAB, String(chosen.tabId)); }}>
			<SearchField value={text} onChange={textSet} placeholder="Find a tab by its title or address" label="Find a tab by its title or address" autoFocus />
			{tabList === null ? <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}><CircularProgress size={16} /><Typography variant="body2" color="text.secondary">Reading the tabs…</Typography></Box> : (
				<Box sx={{ height: 320, display: 'flex', flexDirection: 'column', border: 1, borderColor: 'divider', borderRadius: 1.5, overflow: 'hidden' }}>
					<DataTable tableId="tab-utils-extract-tab-pick" isPane rowList={shownList} rowKey={(row) => String(row.tabId)} chosenKey={chosen ? String(chosen.tabId) : undefined} onRowClick={(row) => tabIdSet(row.tabId)}
						empty={tabList.length ? 'No tab has those words.' : 'No tab of this browser shows a page of the web.'}
						columnList={[
							{ key: 'title', title: 'Tab', render: (row) => <Box sx={{ minWidth: 0 }}><Box component="span" className="tab-utils-extract-cell">{row.title}</Box><Box component="span" className="tab-utils-extract-cell" sx={{ color: 'text.secondary' }}>{row.url}</Box></Box> },
							{ key: 'target', title: 'Extract task', isNoWrap: true, render: (row) => targetListOfUrl(store.targetList, row.url).map((one) => one.name).join(', ') || <Typography component="span" variant="inherit" color="text.disabled">none yet</Typography> },
						]} />
				</Box>
			)}
		</FormDialog>
	);
});

const DIALOG_BY_KIND = {
	[DIALOG_TARGET]: TargetDialog,
	[DIALOG_RECIPE_NEW]: RecipeNewDialog,
	[DIALOG_RECIPE_SAYS]: RecipeSaysDialog,
	[DIALOG_RECIPE_STATE]: RecipeStateDialog,
	[DIALOG_RECIPE_RUN]: RecipeRunDialog,
	[DIALOG_CAPTURE_SAYS]: CaptureSaysDialog,
	[DIALOG_FORM]: FormDialogOfFile,
	[DIALOG_TAB_PICK]: TabPickDialog,
	[DIALOG_REMOVE]: RemoveDialog,
};

export const WorkbenchDialog = observer(function WorkbenchDialog({ store }) {
	const { dialog } = store;
	const Dialog = dialog ? DIALOG_BY_KIND[dialog.kind] : null;
	// a dialog is made anew for each thing it is about: what was typed for one never shows for the next
	return Dialog ? <Dialog key={`${dialog.kind}:${dialog.key ?? ''}`} store={store} dialog={dialog} /> : null;
});
