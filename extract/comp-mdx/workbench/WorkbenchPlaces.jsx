import { useEffect, useRef, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { AppWindow, ArrowRight, BadgeCheck, Check, Copy, Download, Ellipsis, ListChecks, ListTree, Maximize2, PanelTop, PencilLine, Play, Plus, Settings2, TableOfContents, TriangleAlert, Undo2, Upload } from 'lucide-react';
import { Alert, Box, Button, Card, CardActionArea, CardContent, CircularProgress, IconButton, Link, Tooltip, Typography } from '@wwf971/react-comp-misc/mui/material.js';
import { ActionButton, DataTable, Empty, KeyValue, SearchField, Section, SelectField } from '@wwf971/react-comp-misc/mui';
import { CodeEditor } from '@wwf971/react-comp-misc/mui/CodeEditor.jsx';
import { PointMenu } from '@wwf971/react-comp-misc/mui/MenuBar.jsx';
import { ObjectEditor, ObjectView } from '@wwf971/react-comp-misc/mui/ObjectEditor.jsx';
import { PageModeSwitch } from '@wwf971/react-comp-misc/mui/PageModeSwitch.jsx';
import { FORM_LIST } from '../../core/chat-write.js';
import { recipeCheck } from '../../core/recipe-run.js';
import {
	PLACE_CAPTURE, PLACE_CAPTURES, PLACE_EXTRACT, PLACE_EXTRACTS, PLACE_OVERVIEW, PLACE_RECIPE, PLACE_TAB, PLACE_TARGET, PLACE_TARGETS, STATE_PROVEN,
	THING_CAPTURE, THING_EXTRACT, THING_RECIPE, THING_TARGET, plural, runLine, runOfCapture, sizeText, timeText,
} from './extract-format.js';
import { starterListMissing, starterOfUrl } from './starter.js';
import { CellText, CheckChip, MENU_ICON, PLACE_ICON, PlaceHead, PlaceLead, StateChip, pointUnder } from './workbench-parts.jsx';
import { KeptTable, RemoveButton, RemovePickedButton, ThingTable } from './workbench-remove.jsx';
import { DIALOG_CAPTURE_SAYS, DIALOG_FORM, DIALOG_RECIPE_NEW, DIALOG_RECIPE_RUN, DIALOG_RECIPE_SAYS, DIALOG_RECIPE_STATE, DIALOG_TAB_PICK, DIALOG_TARGET, PAGE_VIEW_ELEMENT, PAGE_VIEW_PAGE, PAGE_VIEW_SHAPE, SOURCE_RECIPE } from './WorkbenchStore.js';

// The places of the workbench (../../doc/README.md#the-workbench), one a kind of thing:
//
//   Overview    what leads to what: a capture, a recipe of its extract task run on it, the result kept
//   Captures    the pages kept; one opened is where recipes are run and what they found is read
//   a tab       a tab of the browser being captured (in the extension): it becomes its capture
//   Targets     the kinds of pages; one opened lists its recipes
//   a recipe    what it is for, its state (a history), what it says (changed by rows), its runs
//   Extracts    what was kept; one opened is written as a file in the form chosen
//
// With Edit off a place shows and runs (a run changes nothing a person wrote); what makes, changes,
// keeps or removes is not shown.

const wait = (text) => <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', py: 2 }}><CircularProgress size={16} /><Typography variant="body2" color="text.secondary">{text}</Typography></Box>;

// the ⋯ of a row or a head, and its menu
function MenuButton({ itemList, label = 'What can be done with it' }) {
	const [point, pointSet] = useState(null);
	if (!itemList.length) return null;
	return (
		<>
			<IconButton size="small" aria-label={label} onClick={(event) => { event.stopPropagation(); pointSet(pointUnder(event)); }}><Ellipsis size={15} /></IconButton>
			<PointMenu at={point} itemList={itemList} onClose={() => pointSet(null)} />
		</>
	);
}

// ----------------------------------------------------------------------- overview

export const OverviewPlace = observer(function OverviewPlace({ store }) {
	const provenCount = store.recipeList.filter((one) => one.state === STATE_PROVEN).length;
	const stepList = [
		{ kind: PLACE_CAPTURES, title: 'Single HTML', main: plural(store.captureList.length, 'file'), sub: 'whole pages as they were, one file each: extracted by the extension, or added here' },
		{ kind: PLACE_TARGETS, title: 'Extract tasks and recipes', main: `${plural(store.targetList.length, 'extract task')} · ${plural(store.recipeList.length, 'recipe')}`, sub: `an extract task is a kind of page; its recipes say how its content is found (${provenCount} proven)`, arrow: 'a recipe of its extract task is run on it' },
		{ kind: PLACE_EXTRACTS, title: 'Results', main: plural(store.extractList.length, 'result'), sub: 'what was found, kept; written as Markdown or MDX in the form you choose', arrow: 'what it found is kept' },
	];
	return (
		<>
			<PlaceHead icon={PLACE_ICON[PLACE_OVERVIEW]} title="Page Extract" sub="The content of a page as Markdown, found by a recipe" />
			<PlaceLead>A page is first extracted as a single HTML file: all of it as it was, in one file. A recipe then says where its content stands (for a chat: its messages), as data that the workbench reads; nothing of a recipe is run as code. Run a recipe on a page to see what it finds and what it misses, tune it until its check passes, then keep what it found. The assistant does the same work with you: it reads a page in parts and writes recipes.</PlaceLead>
			<Box className="tab-utils-extract-flow">
				{stepList.map((step) => {
					const Icon = PLACE_ICON[step.kind];
					return (
						<Box key={step.kind} sx={{ display: 'contents' }}>
							{step.arrow ? <Box className="tab-utils-extract-flow-arrow"><ArrowRight size={18} aria-hidden="true" /><span>{step.arrow}</span></Box> : null}
							<Card variant="outlined" sx={{ flex: '1 1 200px', minWidth: 190 }}>
								<CardActionArea onClick={() => store.placeGo(step.kind)} sx={{ height: '100%' }}>
									<CardContent>
										<Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5, color: 'text.secondary' }}>
											<Icon size={16} aria-hidden="true" />
											<Typography variant="subtitle2" color="text.secondary">{step.title}</Typography>
										</Box>
										<Typography variant="h6" className="tab-utils-extract-num">{step.main}</Typography>
										<Typography variant="body2" color="text.secondary">{step.sub}</Typography>
									</CardContent>
								</CardActionArea>
							</Card>
						</Box>
					);
				})}
			</Box>
			<Section title="What is kept" lead="Everything of page extraction in your tab cloud. Each list removes single ones too: the bin at the end of a row, or several ticked together.">
				<KeptTable store={store} />
			</Section>
		</>
	);
});

// ----------------------------------------------------------------------- captures

function FileAddButton({ store }) {
	const inputRef = useRef(null);
	return (
		<>
			<input ref={inputRef} type="file" accept=".html,.htm,text/html" hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void store.captureAddFile(file); }} />
			<Tooltip describeChild title="A page you saved as one file (what SingleFile saves) is added to your cloud">
				<span><ActionButton variant="outlined" icon={<Upload size={14} />} disabled={Boolean(store.busy)} disabledWhy={store.writeWhy} onClick={() => inputRef.current?.click()}>Add a page file…</ActionButton></span>
			</Tooltip>
		</>
	);
}

const captureMenuOf = (store, capture) => [
	{ id: 'open', label: 'Open', Icon: MENU_ICON.open, act: () => store.placeGo(PLACE_CAPTURE, capture.captureId) },
	{ id: 'copy', label: 'Copy the HTML', Icon: MENU_ICON.copy, act: () => void store.captureHtmlCopy(capture.captureId) },
	{ id: 'download', label: 'Download the HTML', Icon: MENU_ICON.download, act: () => void store.captureHtmlDownload(capture.captureId) },
	...(store.isEditing ? [
		{ kind: 'divider' },
		{ id: 'says', label: 'Title and note…', Icon: MENU_ICON.edit, act: () => store.dialogOpen({ kind: DIALOG_CAPTURE_SAYS, capture, key: capture.captureId }) },
	] : []),
];

export const CapturesPlace = observer(function CapturesPlace({ store }) {
	return (
		<>
			<PlaceHead icon={PLACE_ICON[PLACE_CAPTURES]} title="Single HTML" sub={`${plural(store.captureList.length, 'file')}${store.captureHead.byteTotal ? `, ${sizeText(store.captureHead.byteTotal)} kept` : ''}`}
				action={(
					<>
						<RemovePickedButton store={store} kind={THING_CAPTURE} tableId="tab-utils-extract-capture" rowList={store.captureList} />
						{store.isEditing && store.tabSource ? (
							<Tooltip describeChild title="A tab of this browser is extracted as a single HTML file, kept here, and the recipes of its extract task are run on it">
								<span><ActionButton variant="contained" icon={<PanelTop size={14} />} disabled={Boolean(store.busy)} disabledWhy={store.writeWhy} onClick={() => store.dialogOpen({ kind: DIALOG_TAB_PICK, key: String(Date.now()) })}>Extract a tab…</ActionButton></span>
							</Tooltip>
						) : null}
						{store.isEditing ? <FileAddButton store={store} /> : null}
					</>
				)} />
			<PlaceLead>{store.tabSource
				? 'Each is a whole page as it was at one time, in one file. Extract a tab: it is kept here, and the recipes of its extract task are run on it. A file SingleFile saved is added too. Open one to see the page and to run recipes on it.'
				: 'Each is a whole page as it was at one time, in one file. The extension Tab Utils sends them (Extract as Single HTML, to the tab cloud); a file SingleFile saved is added here. Open one to see the page and to run recipes on it.'}</PlaceLead>
			{store.captureList.length ? (
				<ThingTable store={store} kind={THING_CAPTURE} tableId="tab-utils-extract-capture" rowList={store.captureList} slotOf={(row) => [{ key: 'menu', node: <MenuButton itemList={captureMenuOf(store, row)} /> }]} onRowClick={(row) => store.placeGo(PLACE_CAPTURE, row.captureId)}
					columnList={[
						{ key: 'title', title: 'Page', render: (row) => <Box sx={{ minWidth: 0 }}><CellText>{row.title || '(no title)'}</CellText><CellText isMuted>{row.url}</CellText></Box> },
						{ key: 'time', title: 'Extracted', isNoWrap: true, widthSample: '2026-12-28 18:08 +0530', render: (row) => <span className="tab-utils-extract-num">{timeText(row.timeCaptureMs, row.zoneMin)}</span> },
						{ key: 'target', title: 'Extract task', render: (row) => store.targetListOfCapture(row).map((one) => one.name).join(', ') || <Typography component="span" variant="inherit" color="text.disabled">none yet</Typography> },
						{ key: 'extract', title: 'Results', isNum: true, render: (row) => store.extractListOfCapture(row.captureId).length || '' },
						{ key: 'size', title: 'Size', isNum: true, widthSample: '000.0 KB', render: (row) => sizeText(row.sizeByte) },
					]} />
			) : <Empty>No page is kept yet. {store.isEditing ? 'Add a page file, or send one from the extension (Extract as Single HTML, to the tab cloud).' : 'Turn Edit on to add a page file, or send one from the extension (Extract as Single HTML, to the tab cloud).'}</Empty>}
		</>
	);
});

// a tab of the browser being captured: what is going on, or why it did not work and what to do
export const TabPlace = observer(function TabPlace({ store }) {
	const { tabState } = store;
	const isFailed = tabState.status === 'error';
	return (
		<>
			<PlaceHead icon={PLACE_ICON[PLACE_CAPTURE]} title={tabState.title || 'A tab of this browser'} sub={tabState.url}
				badge={!isFailed ? <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}><CircularProgress size={14} /><Typography variant="body2" color="text.secondary" component="span">being extracted</Typography></Box> : null} />
			{isFailed ? (
				<>
					<Alert severity="warning" sx={{ mt: 1.5, maxWidth: 760 }}>The page was not extracted: {tabState.message}</Alert>
					<Box sx={{ mt: 1.5, display: 'flex', gap: 1 }}>
						<Button variant="outlined" size="small" onClick={() => void store.tabExtract(store.place.id)}>Try again</Button>
						<Button size="small" onClick={() => store.placeGo(PLACE_CAPTURES)}>Single HTML</Button>
					</Box>
				</>
			) : (
				<PlaceLead>The page of the tab is being made into a single HTML file (the engine of SingleFile, in the extension) and kept in your tab cloud. A long chat draws only the part on the screen: its tab is shown for a moment while it is scrolled from start to end, so all of it is in the file. Then the recipes of its extract task are run on it.</PlaceLead>
			)}
		</>
	);
});

// what a run found: the check line by line, the messages, what stands outside, what was not written
const ResultPart = observer(function ResultPart({ store, capture }) {
	const { result } = store;
	if (!result || result.captureId !== capture.captureId) return null;
	const { check, source } = result;
	const recipe = source.kind === SOURCE_RECIPE ? store.recipeGet(source.recipeId) : null;
	const canProve = recipe && recipe.state !== STATE_PROVEN && check.isPassed && recipe.version === source.version;
	const proveWhy = store.writeWhy || (!recipe ? 'What was found came from no recipe that is kept.' : recipe.state === STATE_PROVEN ? 'The recipe is proven already.' : !check.isPassed ? 'The check did not pass: the recipe stays a draft until it does.' : recipe.version !== source.version ? 'The recipe changed since this run: run it again.' : '');
	return (
		<Section title="What was found"
			titleAction={<CheckChip isPassed={check.isPassed} />}
			lead={`By ${source.kind === SOURCE_RECIPE ? `the recipe “${source.name}”, version ${source.version}` : source.name}, ${timeText(result.timeMs)}.`}
			action={store.isEditing ? (
				<>
					{source.kind === SOURCE_RECIPE ? <ActionButton variant="outlined" icon={<BadgeCheck size={14} />} disabled={!canProve || Boolean(store.busy)} disabledWhy={proveWhy} onClick={() => store.dialogOpen({ kind: DIALOG_RECIPE_STATE, recipe, state: STATE_PROVEN, key: recipe.recipeId })}>Mark the recipe proven…</ActionButton> : null}
					<ActionButton variant="contained" icon={result.extractId ? <Check size={14} /> : <Download size={14} />} disabled={Boolean(result.extractId) || Boolean(store.busy)}
						disabledWhy={result.extractId ? 'Kept already: it is in Results.' : store.writeWhy} onClick={() => void store.extractKeepResult()}>{result.extractId ? 'Kept' : 'Keep the result'}</ActionButton>
				</>
			) : null}>
			<Box className="tab-utils-extract-check">
				{check.itemList.map((item) => (
					<Box key={item.name} className="tab-utils-extract-check-line" data-passed={item.isPassed}>
						{item.isPassed ? <Check size={15} aria-label="ok" /> : <TriangleAlert size={15} aria-label="not ok" />}
						<span>{item.text}</span>
					</Box>
				))}
				{source.mend ? (
					<Box className="tab-utils-extract-check-line" data-note="true"><span />
						<span>The recipe is an earlier form of the starter that came with the workbench. {source.mend.says}{store.isEditing
							? <> <Link component="button" type="button" underline="hover" sx={{ font: 'inherit', verticalAlign: 'baseline' }} disabled={Boolean(store.busy)} onClick={() => void store.starterMend(source.recipeId)}>Bring it up to date and run it again</Link></>
							: ' Turn Edit on to bring it up to date.'}</span>
					</Box>
				) : null}
				{check.noteList.map((note) => <Box key={note} className="tab-utils-extract-check-line" data-note="true"><span /><span>{note}</span></Box>)}
			</Box>
			{check.uncoveredList.length ? (
				<Box sx={{ mt: 2 }}>
					<Typography variant="subtitle2" sx={{ mb: 0.5 }}>Words that stand in no message{check.uncoveredCount > check.uncoveredList.length ? ` (the first ${check.uncoveredList.length} of ${check.uncoveredCount})` : ''}</Typography>
					<DataTable tableId="tab-utils-extract-uncovered" rowList={check.uncoveredList} rowKey={(row) => `${row.line}`} onRowClick={(row) => store.pageLineGo(row.line)}
						columnList={[
							{ key: 'line', title: 'Line', isNum: true, isTight: true, render: (row) => row.line },
							{ key: 'text', title: 'Words', render: (row) => <CellText>{row.text}</CellText> },
							{ key: 'in', title: 'Inside', render: (row) => <CellText isMuted>{row.in}</CellText> },
						]} />
				</Box>
			) : null}
			{check.lostList.length ? (
				<Box sx={{ mt: 2 }}>
					<Typography variant="subtitle2" sx={{ mb: 0.5 }}>{result.source.kind === 'written' ? 'Words written that do not stand on the page' : 'Words a message shows that were not written'}</Typography>
					<DataTable tableId="tab-utils-extract-lost" rowList={check.lostList.map((one, index) => ({ ...one, key: index }))} rowKey={(row) => String(row.key)}
						columnList={[
							{ key: 'message', title: 'Message', isNum: true, isTight: true, render: (row) => row.message },
							{ key: 'word', title: 'Word', render: (row) => <CellText>{row.word}</CellText> },
							{ key: 'near', title: 'Around it', render: (row) => <CellText isMuted>{row.near}</CellText> },
						]} />
				</Box>
			) : null}
			<Box sx={{ mt: 2 }}>
				<Typography variant="subtitle2" sx={{ mb: 0.5 }}>{plural(result.previewList.length, 'message')}</Typography>
				<DataTable tableId="tab-utils-extract-message" rowList={result.previewList} rowKey={(row) => String(row.message)} onRowClick={(row) => { if (row.line) store.pageLineGo(row.line); }}
					columnList={[
						{ key: 'message', title: 'No.', isNum: true, width: 52, render: (row) => row.message },
						{ key: 'role', title: 'Who', width: 104, render: (row) => row.role },
						{ key: 'begins', title: 'Begins', widthMin: 200, render: (row) => <CellText>{row.begins}</CellText> },
						{ key: 'size', title: 'Characters', isNum: true, width: 112, render: (row) => row.charCount.toLocaleString('en-US') },
						{ key: 'line', title: 'Line', isNum: true, width: 72, render: (row) => row.line || '' },
					]} />
			</Box>
			<ChatFile store={store} chat={result.chat} more={{ url: capture.url, zoneMin: capture.zoneMin, title: result.chat.title || capture.title }} />
		</Section>
	);
});

// a chat as the file it would be, in the form chosen: read, copied, downloaded
export const ChatFile = observer(function ChatFile({ store, chat, more = {} }) {
	const written = store.chatWritten(chat, more);
	return (
		<Box sx={{ mt: 2 }}>
			<Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 0.75 }}>
				<Typography variant="subtitle2">As a file</Typography>
				<SelectField label="Form" isCompact fullWidth={false} value={store.form.form} onChange={(value) => store.formSet({ form: value })} optionList={FORM_LIST.map((one) => ({ value: one.id, label: one.label }))} sx={{ width: 300, flex: 'none' }} />
				<Tooltip describeChild title="What the file holds beside the messages, how who speaks is called, how lines are kept"><Button size="small" startIcon={<Settings2 size={14} />} onClick={() => store.dialogOpen({ kind: DIALOG_FORM })}>Options…</Button></Tooltip>
				<Button size="small" startIcon={<Copy size={14} />} onClick={() => void store.chatCopy(chat, more)}>Copy</Button>
				<Button size="small" startIcon={<Download size={14} />} onClick={() => store.chatDownload(chat, more)}>Download {written.name.length > 44 ? `….${written.extension}` : written.name}</Button>
			</Box>
			<pre className="tab-utils-extract-source" aria-label="The file as it would be written">{written.text}</pre>
		</Box>
	);
});

// the icons of the ways a page is shown (PageModeSwitch draws icon as a component, sized by sx)
const viewIconOf = (Icon) => function ViewIcon() { return <Icon size={15} aria-hidden="true" />; };
const PAGE_VIEW_MODE_LIST = [
	{ value: PAGE_VIEW_PAGE, label: 'Page', icon: viewIconOf(AppWindow), tip: 'The page as it was seen' },
	{ value: PAGE_VIEW_ELEMENT, label: 'Elements', icon: viewIconOf(ListTree), tip: 'Its elements and words, a line each: what a recipe reads' },
	{ value: PAGE_VIEW_SHAPE, label: 'Shape', icon: viewIconOf(TableOfContents), tip: 'Only the elements that carry a mark, with how many words each holds' },
];
const PAGE_VIEW_SAYS = {
	[PAGE_VIEW_PAGE]: 'The page as it was seen. Nothing of it runs, and its links lead nowhere from here.',
	[PAGE_VIEW_ELEMENT]: 'What a recipe reads: an element or a piece of text a line, without styles, scripts and the inside of pictures. A recipe names elements by what stands in these lines.',
	[PAGE_VIEW_SHAPE]: 'The elements that carry a mark, each with its line and how many characters of words it holds: where to begin with a page of an unknown kind.',
};

// the page of a capture: as it was seen, its elements line by line, its shape
const PagePart = observer(function PagePart({ store }) {
	const { page, pageLook, pageView } = store;
	const partRef = useRef(null);
	const frameRef = useRef(null);
	const jumpNonce = pageLook.jump?.nonce ?? 0;
	// a line gone to from a table above: the part comes into sight with it
	useEffect(() => {
		if (jumpNonce) partRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
	}, [jumpNonce]);
	if (page.status === 'loading') return <Section title="The page">{wait('Reading the page…')}</Section>;
	if (page.status === 'error') return <Section title="The page"><Alert severity="warning">The page was not read: {page.message}</Alert></Section>;
	if (page.status !== 'ready') return null;
	const { info } = page;
	return (
		<Box ref={partRef} sx={{ scrollMarginTop: 96 }}>
			<Section title="The page" titleAction={<PageModeSwitch value={pageView} onChange={store.pageViewSet} label="How the page is shown" modeList={PAGE_VIEW_MODE_LIST} />}
				lead={`${PAGE_VIEW_SAYS[pageView]} ${pageView === PAGE_VIEW_PAGE ? '' : `${info.lineCount.toLocaleString('en-US')} lines, ${info.textCharCount.toLocaleString('en-US')} characters of words.`}`}
				action={pageView === PAGE_VIEW_PAGE ? (
					<Button size="small" startIcon={<Maximize2 size={14} />} onClick={() => void frameRef.current?.requestFullscreen?.()}>Full screen</Button>
				) : pageView === PAGE_VIEW_ELEMENT ? (
					<SearchField fullWidth={false} value={pageLook.query} onChange={store.pageSearch} placeholder="Find words or a mark" label="Find words or a mark (data-…, a class) in the page" sx={{ width: 280 }} />
				) : null}>
				{pageView === PAGE_VIEW_PAGE ? (
					<Box ref={frameRef} className="tab-utils-extract-frame">
						{/* sandbox: nothing of the page runs, whatever it holds, and it has no way to this one */}
						<iframe title="The page as it was seen" sandbox="" src={store.pageFrameUrl} />
					</Box>
				) : pageView === PAGE_VIEW_ELEMENT ? (
					<>
						{pageLook.hitList ? (
							<Box sx={{ mb: 1.5 }}>
								<Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>{pageLook.total ? `${plural(pageLook.total, 'line')} hold it${pageLook.total > pageLook.hitList.length ? ` (the first ${pageLook.hitList.length} shown)` : ''}; a click goes there` : 'No line holds it'}</Typography>
								{pageLook.hitList.length ? (
									<Box sx={{ maxHeight: 220, overflow: 'auto', overscrollBehavior: 'contain' }}>
										<DataTable tableId="tab-utils-extract-hit" rowList={pageLook.hitList} rowKey={(row) => String(row.line)} onRowClick={(row) => store.pageLineGo(row.line)}
											columnList={[
												{ key: 'line', title: 'Line', isNum: true, isTight: true, render: (row) => row.line },
												{ key: 'kind', title: 'In', isTight: true, render: (row) => (row.kind === 'text' ? 'words' : 'an element') },
												{ key: 'near', title: 'Around it', render: (row) => <CellText>{row.near}</CellText> },
											]} />
									</Box>
								) : null}
							</Box>
						) : null}
						<Box className="tab-utils-extract-code">
							<CodeEditor value={pageLook.text} lang="text" isReadOnly label="The elements of the page, a line each" selection={pageLook.jump ? { ...pageLook.jump, isFocus: false, isTop: true } : undefined} />
						</Box>
					</>
				) : (
					<pre className="tab-utils-extract-source" aria-label="The shape of the page: the elements that carry a mark">{pageLook.outline}</pre>
				)}
			</Section>
		</Box>
	);
});

export const CapturePlace = observer(function CapturePlace({ store }) {
	const capture = store.captureShown;
	// the page of the capture is read when the place opens: a run waits for it
	const { page } = store;
	const [isAll, isAllSet] = useState(false);
	const [runningId, runningIdSet] = useState('');
	if (!capture) return <Empty>This page is no longer kept. <Link component="button" type="button" onClick={() => store.placeGo(PLACE_CAPTURES)}>Back to Single HTML</Link></Empty>;
	const targetList = store.targetListOfCapture(capture);
	const fitList = store.recipeListOfCapture(capture);
	const recipeList = isAll ? [...fitList, ...store.recipeList.filter((one) => !fitList.includes(one))] : fitList;
	const run = async (recipe) => {
		runningIdSet(recipe.recipeId);
		const answer = await store.recipeRunOn(recipe.recipeId, capture.captureId);
		runningIdSet('');
		if (answer.code !== 0) store.noticeSet(answer.message, true);
	};
	const hostPattern = (() => { try { return `${new URL(capture.url).origin}/*`; } catch { return ''; } })();
	// a recipe that came with the workbench for pages like this one, not in the cloud yet
	const starter = targetList.length ? null : starterOfUrl(capture.url);
	return (
		<>
			<PlaceHead icon={PLACE_ICON[PLACE_CAPTURE]} title={capture.title || '(no title)'}
				sub={<>{capture.url}<br />Extracted {timeText(capture.timeCaptureMs, capture.zoneMin)} · {sizeText(capture.sizeByte)}{capture.note ? ` · ${capture.note}` : ''}</>}
				action={(
					<>
						<ActionButton variant="outlined" icon={<Copy size={14} />} disabled={page.status !== 'ready'} disabledWhy={page.status === 'error' ? 'The page was not read.' : 'The page is still being read.'} onClick={() => void store.captureHtmlCopy(capture.captureId)}>Copy the HTML</ActionButton>
						<ActionButton variant="outlined" icon={<Download size={14} />} disabled={page.status !== 'ready'} disabledWhy={page.status === 'error' ? 'The page was not read.' : 'The page is still being read.'} onClick={() => void store.captureHtmlDownload(capture.captureId)}>Download the HTML</ActionButton>
						<RemoveButton store={store} kind={THING_CAPTURE} id={capture.captureId} />
						<MenuButton itemList={captureMenuOf(store, capture).filter((one) => one.id === 'says')} />
					</>
				)} />
			<Section title="Recipes"
				titleAction={targetList.length ? <Typography variant="body2" color="text.secondary">of {targetList.map((one) => one.name).join(', ')}</Typography> : null}
				lead={targetList.length ? 'The recipes of the extract task this page is of, the proven ones first. A run shows what a recipe finds here; it changes nothing.' : 'No extract task names the address of this page yet, so no recipe is offered for it.'}
				action={(
					<>
						<RemovePickedButton store={store} kind={THING_RECIPE} tableId="tab-utils-extract-capture-recipe" rowList={recipeList} />
						{fitList.length > 1 ? (
							<Tooltip describeChild title="Each recipe of its extract task is run in turn, the proven ones first, until one passes its check">
								<span><Button size="small" startIcon={store.autoRunCaptureId === capture.captureId ? <CircularProgress size={12} /> : <ListChecks size={14} />} disabled={Boolean(runningId) || Boolean(store.autoRunCaptureId) || page.status !== 'ready'} onClick={() => void store.recipeRunAuto(capture.captureId)}>Run until one passes</Button></span>
							</Tooltip>
						) : null}
						{store.recipeList.length > fitList.length ? <Button size="small" onClick={() => isAllSet(!isAll)} aria-pressed={isAll}>{isAll ? 'Only the recipes of its extract task' : 'Recipes of every extract task'}</Button> : null}
						{store.isEditing && starter ? (
							<Tooltip describeChild title={`${starter.recipe.description} It is added to your cloud as an extract task with a draft recipe, and run on this page.`}>
								<span><ActionButton variant="contained" icon={<Plus size={14} />} disabledWhy={store.writeWhy} disabled={Boolean(store.busy)} onClick={() => void store.starterAdd(starter.id)}>Add the starter recipe for {starter.target.name}</ActionButton></span>
							</Tooltip>
						) : null}
						{store.isEditing && !targetList.length ? <ActionButton variant="outlined" icon={<Plus size={14} />} disabledWhy={store.writeWhy} disabled={Boolean(store.busy)} onClick={() => store.dialogOpen({ kind: DIALOG_TARGET, target: null, pattern: hostPattern, key: 'new' })}>New extract task for this address…</ActionButton> : null}
						{store.isEditing && targetList.length ? <ActionButton variant="outlined" icon={<Plus size={14} />} disabledWhy={store.writeWhy} disabled={Boolean(store.busy)} onClick={() => store.dialogOpen({ kind: DIALOG_RECIPE_NEW, targetId: targetList[0].targetId, pageUrl: capture.url, key: 'new' })}>New recipe…</ActionButton> : null}
					</>
				)}>
				{recipeList.length ? (
					<ThingTable store={store} kind={THING_RECIPE} tableId="tab-utils-extract-capture-recipe" rowList={recipeList} actionWidth={176}
						slotOf={(row) => [
							{ key: 'run', width: 72, node: (
								<Tooltip describeChild title={page.status === 'ready' ? 'Run it on this page: what it finds is shown below' : 'The page is still being read'}>
									<span><Button size="small" variant="outlined" startIcon={runningId === row.recipeId ? <CircularProgress size={12} /> : <Play size={13} />} disabled={Boolean(runningId) || Boolean(store.autoRunCaptureId) || page.status !== 'ready'} onClick={() => void run(row)}>Run</Button></span>
								</Tooltip>
							) },
							{ key: 'open', node: <Tooltip title="Open the recipe"><IconButton size="small" aria-label="Open the recipe" onClick={() => store.placeGo(PLACE_RECIPE, row.recipeId)}><ArrowRight size={15} /></IconButton></Tooltip> },
						]}
						chosenKey={store.result?.captureId === capture.captureId && store.result.source.recipeId ? store.result.source.recipeId : undefined}
						columnList={[
							{ key: 'name', title: 'Recipe', render: (row) => <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}><CellText>{row.name}</CellText><StateChip state={row.state} /></Box> },
							{ key: 'target', title: 'Extract task', isNoWrap: true, render: (row) => store.targetGet(row.targetId)?.name ?? '' },
							{ key: 'version', title: 'Version', isNum: true, isTight: true, render: (row) => row.version },
							{ key: 'run', title: 'Its last run here', render: (row) => {
								const last = runOfCapture(row, capture.captureId);
								if (!last) return <Typography component="span" variant="inherit" color="text.disabled">not run here yet</Typography>;
								return <CellText title={last.text}>{last.isPassed ? 'Passed' : 'Not passed'}{last.version !== row.version ? ` (version ${last.version})` : ''} · {runLine(last)}</CellText>;
							} },
						]} />
				) : <Empty>{targetList.length
					? 'Its extract task holds no recipe yet. Make one, or ask the assistant to write one for this page.'
					: starter
						? `A starter recipe for ${starter.target.name} came with the workbench${store.isEditing ? ': add it above, and it is run on this page.' : ': turn Edit on to add it.'}`
						: 'Make an extract task for pages like this one, then a recipe under it; or ask the assistant to do both for this page.'}</Empty>}
			</Section>
			<ResultPart store={store} capture={capture} />
			<PagePart store={store} />
			{store.extractListOfCapture(capture.captureId).length ? (
				<Section title="Results of this page" action={<RemovePickedButton store={store} kind={THING_EXTRACT} tableId="tab-utils-extract-of-capture" rowList={store.extractListOfCapture(capture.captureId)} />}>
					<ExtractTable store={store} rowList={store.extractListOfCapture(capture.captureId)} tableId="tab-utils-extract-of-capture" isCaptureShown={false} />
				</Section>
			) : null}
		</>
	);
});

// ------------------------------------------------------------------------ targets

const targetMenuOf = (store, target) => [
	{ id: 'open', label: 'Open', Icon: MENU_ICON.open, act: () => store.placeGo(PLACE_TARGET, target.targetId) },
	...(store.isEditing ? [
		{ id: 'edit', label: 'Edit…', Icon: MENU_ICON.edit, act: () => store.dialogOpen({ kind: DIALOG_TARGET, target, key: target.targetId }) },
		{ id: 'recipe', label: 'New recipe…', Icon: MENU_ICON.add, act: () => store.dialogOpen({ kind: DIALOG_RECIPE_NEW, targetId: target.targetId, key: 'new' }) },
	] : []),
];

export const TargetsPlace = observer(function TargetsPlace({ store }) {
	return (
		<>
			<PlaceHead icon={PLACE_ICON[PLACE_TARGETS]} title="Extract tasks" sub={plural(store.targetList.length, 'extract task')}
				action={(
					<>
						<RemovePickedButton store={store} kind={THING_TARGET} tableId="tab-utils-extract-target" rowList={store.targetList} />
						{(store.isEditing ? starterListMissing(store.targetList) : []).map((one) => (
							<Tooltip key={one.id} describeChild title={`${one.recipe.description} It is added to your cloud as an extract task with a draft recipe.`}>
								<span><ActionButton variant="outlined" icon={<Plus size={14} />} disabled={Boolean(store.busy)} disabledWhy={store.writeWhy} onClick={() => void store.starterAdd(one.id)}>Add the starter for {one.target.name}</ActionButton></span>
							</Tooltip>
						))}
						{store.isEditing ? <ActionButton variant="outlined" icon={<Plus size={14} />} disabled={Boolean(store.busy)} disabledWhy={store.writeWhy} onClick={() => store.dialogOpen({ kind: DIALOG_TARGET, target: null, key: 'new' })}>New extract task…</ActionButton> : null}
					</>
				)} />
			<PlaceLead>An extract task is a kind of page: the chats of one site. A recipe is always under an extract task; a page is offered the recipes of the extract task its address is of.</PlaceLead>
			{store.targetList.length ? (
				<ThingTable store={store} kind={THING_TARGET} tableId="tab-utils-extract-target" rowList={store.targetList} slotOf={(row) => [{ key: 'menu', node: <MenuButton itemList={targetMenuOf(store, row)} /> }]} onRowClick={(row) => store.placeGo(PLACE_TARGET, row.targetId)}
					columnList={[
						{ key: 'name', title: 'Extract task', render: (row) => <Box sx={{ minWidth: 0 }}><CellText>{row.name}</CellText><CellText isMuted>{row.description}</CellText></Box> },
						{ key: 'pattern', title: 'Addresses of its pages', render: (row) => <CellText isMuted>{(row.urlPatternList ?? []).join(', ')}</CellText> },
						{ key: 'recipe', title: 'Recipes', isNoWrap: true, render: (row) => `${row.recipeCount} (${row.recipeProvenCount} proven)` },
					]} />
			) : <Empty>No extract task yet. {store.isEditing ? 'Make one for a kind of page you extract (the chats of a site).' : 'Turn Edit on to make one.'}</Empty>}
		</>
	);
});

// what is done with a recipe, but removing it
const recipeMenuOf = (store, recipe) => (store.isEditing ? [
	{ id: 'says', label: 'Name and description…', Icon: MENU_ICON.edit, act: () => store.dialogOpen({ kind: DIALOG_RECIPE_SAYS, recipe, key: recipe.recipeId }) },
	{ id: 'copy', label: 'Copy as a new recipe…', Icon: MENU_ICON.copy, act: () => store.dialogOpen({ kind: DIALOG_RECIPE_NEW, targetId: recipe.targetId, fromRecipeId: recipe.recipeId, name: `${recipe.name} (copy)`, key: `copy:${recipe.recipeId}` }) },
] : []);

const TABLE_RECIPE = 'tab-utils-extract-recipe';

const RecipeTable = observer(function RecipeTable({ store, rowList }) {
	return (
		<ThingTable store={store} kind={THING_RECIPE} tableId={TABLE_RECIPE} rowList={rowList}
			slotOf={(row) => [{ key: 'menu', node: <MenuButton itemList={[
				{ id: 'open', label: 'Open', Icon: MENU_ICON.open, act: () => store.placeGo(PLACE_RECIPE, row.recipeId) },
				{ id: 'run', label: 'Run on a page…', Icon: MENU_ICON.run, act: () => store.dialogOpen({ kind: DIALOG_RECIPE_RUN, recipeId: row.recipeId, key: row.recipeId }) },
				...(store.isEditing ? [{ kind: 'divider' }, ...recipeMenuOf(store, row)] : []),
			]} /> }]}
			onRowClick={(row) => store.placeGo(PLACE_RECIPE, row.recipeId)}
			columnList={[
				{ key: 'name', title: 'Recipe', render: (row) => <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}><CellText>{row.name}</CellText><StateChip state={row.state} /></Box> },
				{ key: 'version', title: 'Version', isNum: true, isTight: true, render: (row) => row.version },
				{ key: 'by', title: 'Written by', isNoWrap: true, render: (row) => (row.by === 'assistant' ? `an assistant${row.model ? ` (${row.model})` : ''}` : 'a person') },
				{ key: 'time', title: 'Made', isNoWrap: true, widthSample: '2026-12-28 18:08 +0530', render: (row) => <span className="tab-utils-extract-num">{timeText(row.timeCreateMs, row.zoneMin)}</span> },
				{ key: 'run', title: 'Its last run', render: (row) => {
					const last = row.runList?.[row.runList.length - 1];
					return last ? <CellText title={last.text}>{last.isPassed ? 'Passed' : 'Not passed'} on “{last.captureTitle || 'a page'}”</CellText> : <Typography component="span" variant="inherit" color="text.disabled">never run</Typography>;
				} },
			]} />
	);
});

export const TargetPlace = observer(function TargetPlace({ store }) {
	const target = store.targetShown;
	if (!target) return <Empty>This extract task is no longer kept. <Link component="button" type="button" onClick={() => store.placeGo(PLACE_TARGETS)}>Back to Extract tasks</Link></Empty>;
	const recipeList = store.recipeListOfTarget(target.targetId);
	const captureList = store.captureList.filter((capture) => store.targetListOfCapture(capture).includes(target));
	const resultIdSet = new Set(store.thingHeldBy(THING_TARGET, [target.targetId]).extractIdList);
	const resultList = store.extractList.filter((one) => resultIdSet.has(one.extractId));
	return (
		<>
			<PlaceHead icon={PLACE_ICON[PLACE_TARGET]} title={target.name} sub={target.description || 'A kind of page'}
				action={(
					<>
						{store.isEditing ? <ActionButton variant="outlined" icon={<Plus size={14} />} disabled={Boolean(store.busy)} disabledWhy={store.writeWhy} onClick={() => store.dialogOpen({ kind: DIALOG_RECIPE_NEW, targetId: target.targetId, key: 'new' })}>New recipe…</ActionButton> : null}
						<RemoveButton store={store} kind={THING_TARGET} id={target.targetId} />
						<MenuButton itemList={targetMenuOf(store, target).filter((one) => one.id === 'edit')} />
					</>
				)} />
			<Box sx={{ mt: 1.5 }}>
				<KeyValue item={[
					['Addresses of its pages', (target.urlPatternList ?? []).length ? target.urlPatternList.join('\n') : 'none said: no page is offered its recipes by its address'],
					['Single HTML of it', captureList.length ? `${plural(captureList.length, 'file')} kept` : 'none kept'],
					['Results of it', resultList.length ? `${resultList.length} kept` : 'none kept'],
					['Made', timeText(target.timeCreateMs, target.zoneMin)],
				]} />
			</Box>
			<Section title="Recipes" action={<RemovePickedButton store={store} kind={THING_RECIPE} tableId={TABLE_RECIPE} rowList={recipeList} />} lead="Each says how the content of a page of this extract task is found. Pages change: a recipe proven for the pages of one time stays beside the one written for the pages of another.">
				{recipeList.length ? <RecipeTable store={store} rowList={recipeList} /> : <Empty>No recipe yet. {store.isEditing ? 'Make one, or open a page of this extract task and ask the assistant to write one.' : 'Turn Edit on to make one.'}</Empty>}
			</Section>
			{captureList.length ? (
				<Section title="Pages of this extract task" action={<RemovePickedButton store={store} kind={THING_CAPTURE} tableId="tab-utils-extract-target-capture" rowList={captureList} />}>
					<ThingTable store={store} kind={THING_CAPTURE} tableId="tab-utils-extract-target-capture" rowList={captureList} slotOf={(row) => [{ key: 'menu', node: <MenuButton itemList={captureMenuOf(store, row)} /> }]} onRowClick={(row) => store.placeGo(PLACE_CAPTURE, row.captureId)}
						columnList={[
							{ key: 'title', title: 'Page', render: (row) => <CellText>{row.title || row.url}</CellText> },
							{ key: 'time', title: 'Extracted', isNoWrap: true, widthSample: '2026-12-28 18:08 +0530', render: (row) => <span className="tab-utils-extract-num">{timeText(row.timeCaptureMs, row.zoneMin)}</span> },
						]} />
				</Section>
			) : null}
			{resultList.length ? (
				<Section title="Results of this extract task" lead="What its recipes found, and what was found on its pages." action={<RemovePickedButton store={store} kind={THING_EXTRACT} tableId="tab-utils-extract-of-target" rowList={resultList} />}>
					<ExtractTable store={store} rowList={resultList} tableId="tab-utils-extract-of-target" />
				</Section>
			) : null}
		</>
	);
});

// ------------------------------------------------------------------------- recipe

const STATE_WORD = { draft: 'Draft', proven: 'Proven' };

export const RecipePlace = observer(function RecipePlace({ store }) {
	const listed = store.recipeShown;
	const open = store.recipeOpen;
	if (!listed) return <Empty>This recipe is no longer kept. <Link component="button" type="button" onClick={() => store.placeGo(PLACE_TARGETS)}>Back to Extract tasks</Link></Empty>;
	const recipe = open.recipeId === listed.recipeId && open.recipe ? open.recipe : null;
	const target = store.targetGet(listed.targetId);
	const isProven = listed.state === STATE_PROVEN;
	const draft = store.recipeDraft?.recipeId === listed.recipeId ? store.recipeDraft : null;
	const problemList = draft ? recipeCheck(draft.content) : [];
	const isDraftChanged = draft && recipe ? JSON.stringify(draft.content) !== JSON.stringify(recipe.content) : false;
	const lastRun = listed.runList?.[listed.runList.length - 1];
	const proveWhy = store.writeWhy || (!lastRun ? 'A recipe is proven by a run: run it on a page first.' : lastRun.version !== listed.version ? 'It changed since its last run: run it again first.' : !lastRun.isPassed ? 'Its last run did not pass its check.' : '');
	return (
		<>
			<PlaceHead icon={PLACE_ICON[PLACE_RECIPE]} title={listed.name} badge={<><StateChip state={listed.state} /><Typography variant="body2" color="text.secondary" component="span">version {listed.version}</Typography></>}
				sub={<>A recipe of the extract task <Link component="button" type="button" underline="hover" sx={{ verticalAlign: 'baseline', font: 'inherit' }} onClick={() => store.placeGo(PLACE_TARGET, listed.targetId)}>{target?.name ?? 'no longer kept'}</Link></>}
				action={(
					<>
						<ActionButton variant="outlined" icon={<Play size={14} />} disabled={Boolean(draft)} disabledWhy={draft ? 'Save or cancel the change first.' : ''} onClick={() => store.dialogOpen({ kind: DIALOG_RECIPE_RUN, recipeId: listed.recipeId, key: listed.recipeId })}>Run on a page…</ActionButton>
						{store.isEditing && !isProven ? <ActionButton variant="outlined" icon={<BadgeCheck size={14} />} disabled={Boolean(proveWhy)} disabledWhy={proveWhy} onClick={() => store.dialogOpen({ kind: DIALOG_RECIPE_STATE, recipe: listed, state: STATE_PROVEN, key: listed.recipeId })}>Mark proven…</ActionButton> : null}
						{store.isEditing && isProven ? <ActionButton variant="outlined" icon={<Undo2 size={14} />} disabled={Boolean(store.busy)} disabledWhy={store.writeWhy} onClick={() => store.dialogOpen({ kind: DIALOG_RECIPE_STATE, recipe: listed, state: 'draft', key: listed.recipeId })}>Set back to draft…</ActionButton> : null}
						<RemoveButton store={store} kind={THING_RECIPE} id={listed.recipeId} />
						<MenuButton itemList={recipeMenuOf(store, listed)} />
					</>
				)} />
			<Box sx={{ mt: 1.5 }}>
				<KeyValue item={[
					['What pages it is for', listed.description],
					['The page it was written for', listed.pageUrl],
					['Written by', listed.by === 'assistant' ? `an assistant${listed.model ? ` (${listed.model})` : ''}` : 'a person'],
					['Made', timeText(listed.timeCreateMs, listed.zoneMin)],
				]} />
			</Box>
			<Section title="What it says" lead="The recipe itself, as rows: where a message stands (message), what is no content (drop), what the page draws its own way (block: code, formulas), what a page must hold for the recipe to fit it (fit), the part of the page the chat stands in (area)."
				action={store.isEditing && recipe && !draft ? (
					<ActionButton variant="outlined" icon={<PencilLine size={14} />} disabled={isProven || Boolean(store.busy)} disabledWhy={isProven ? 'A proven recipe is not changed: set it back to draft first, or copy it as a new recipe.' : store.writeWhy} onClick={store.recipeDraftBegin}>Change…</ActionButton>
				) : draft ? (
					<>
						<Button size="small" onClick={store.recipeDraftEnd}>Cancel</Button>
						<ActionButton variant="contained" disabled={!isDraftChanged || problemList.length > 0 || Boolean(store.busy)} disabledWhy={problemList.length ? 'It does not read yet: see under the rows.' : !isDraftChanged ? 'Nothing was changed.' : store.writeWhy}
							onClick={() => void store.recipeSave({ recipeId: listed.recipeId, content: draft.content })}>Save as version {listed.version + 1}</ActionButton>
					</>
				) : null}>
				{open.status === 'error' ? <Alert severity="warning">The recipe was not read: {open.message}</Alert> : null}
				{!recipe && open.status !== 'error' ? wait('Reading the recipe…') : null}
				{recipe && !draft ? <ObjectView value={recipe.content} emptyText="It says nothing yet." /> : null}
				{draft ? (
					<>
						<ObjectEditor value={draft.content} onChange={store.recipeDraftSet} addLabel="Add a part" label="What the recipe says" />
						{problemList.length ? (
							<Box className="tab-utils-extract-check" sx={{ mt: 1 }}>
								{problemList.map((problem) => <Box key={problem} className="tab-utils-extract-check-line" data-passed="false"><TriangleAlert size={15} aria-label="not ok" /><span>{problem}</span></Box>)}
							</Box>
						) : null}
					</>
				) : null}
			</Section>
			<Section title="State" lead="A recipe is a draft while it is tuned, and proven once its latest run passed its check on a page. Every change is kept.">
				<DataTable tableId="tab-utils-extract-state" rowList={[...(listed.stateList ?? [])].reverse().map((one, index) => ({ ...one, key: index }))} rowKey={(row) => String(row.key)}
					columnList={[
						{ key: 'state', title: 'State', isNoWrap: true, render: (row) => STATE_WORD[row.state] ?? row.state },
						{ key: 'time', title: 'Since', isNoWrap: true, widthSample: '2026-12-28 18:08 +0530', render: (row) => <span className="tab-utils-extract-num">{timeText(row.timeMs, row.zoneMin)}</span> },
						{ key: 'by', title: 'Set by', isNoWrap: true, render: (row) => (row.by === 'assistant' ? 'an assistant' : 'a person') },
						{ key: 'version', title: 'Version', isNum: true, isTight: true, render: (row) => row.version },
						{ key: 'capture', title: 'On the page', render: (row) => (row.captureId ? <CellText>{store.captureGet(row.captureId)?.title ?? 'a page no longer kept'}</CellText> : '') },
						{ key: 'note', title: 'Note', render: (row) => <CellText isMuted>{row.note}</CellText> },
					]} />
			</Section>
			<Section title="Runs" lead="The latest runs of the recipe on pages: what a recipe is proven by.">
				{listed.runList?.length ? (
					<DataTable tableId="tab-utils-extract-run" rowList={[...listed.runList].reverse().map((one, index) => ({ ...one, key: index }))} rowKey={(row) => String(row.key)}
						onRowClick={(row) => { if (store.captureGet(row.captureId)) store.placeGo(PLACE_CAPTURE, row.captureId); }}
						columnList={[
							{ key: 'time', title: 'Run', isNoWrap: true, widthSample: '2026-12-28 18:08 +0530', render: (row) => <span className="tab-utils-extract-num">{timeText(row.timeMs, row.zoneMin)}</span> },
							{ key: 'capture', title: 'On the page', render: (row) => <CellText>{row.captureTitle || row.captureUrl}</CellText> },
							{ key: 'version', title: 'Version', isNum: true, isTight: true, render: (row) => row.version },
							{ key: 'check', title: 'Check', isNoWrap: true, render: (row) => <CheckChip isPassed={row.isPassed} title={row.text} /> },
							{ key: 'found', title: 'Found', render: (row) => <CellText isMuted>{runLine(row)}</CellText> },
						]} />
				) : <Empty>Never run yet. Run it on a page to see what it finds.</Empty>}
			</Section>
		</>
	);
});

// ----------------------------------------------------------------------- extracts

const byText = (row) => (row.by === 'recipe' ? (row.recipe ? `the recipe “${row.recipe.name}”` : 'a recipe no longer kept') : row.by === 'assistant' ? `an assistant${row.model ? ` (${row.model})` : ''}` : 'a person');

const ExtractTable = observer(function ExtractTable({ store, rowList, tableId, isCaptureShown = true }) {
	return (
		<ThingTable store={store} kind={THING_EXTRACT} tableId={tableId} rowList={rowList} onRowClick={(row) => store.placeGo(PLACE_EXTRACT, row.extractId)}
			columnList={[
				{ key: 'title', title: 'Result', render: (row) => <Box sx={{ minWidth: 0 }}><CellText>{row.title || '(no title)'}</CellText>{isCaptureShown ? <CellText isMuted>{row.url}</CellText> : null}</Box> },
				{ key: 'message', title: 'Messages', isNum: true, isTight: true, render: (row) => row.messageCount },
				{ key: 'by', title: 'Found by', render: (row) => <CellText>{byText(row)}</CellText> },
				{ key: 'check', title: 'Check', isNoWrap: true, render: (row) => <CheckChip isPassed={row.isCheckPassed} title={row.checkText} /> },
				{ key: 'time', title: 'Kept', isNoWrap: true, widthSample: '2026-12-28 18:08 +0530', render: (row) => <span className="tab-utils-extract-num">{timeText(row.timeCreateMs, row.zoneMin)}</span> },
			]} />
	);
});

export const ExtractsPlace = observer(function ExtractsPlace({ store }) {
	return (
		<>
			<PlaceHead icon={PLACE_ICON[PLACE_EXTRACTS]} title="Results" sub={`${plural(store.extractList.length, 'result')}${store.extractHead.byteTotal ? `, ${sizeText(store.extractHead.byteTotal)} kept` : ''}`}
				action={<RemovePickedButton store={store} kind={THING_EXTRACT} tableId="tab-utils-extract-extract" rowList={store.extractList} />} />
			<PlaceLead>A result is what was found on a page: a chat as its messages. It is kept as it was found, and written as Markdown or MDX in the form you choose when you open it.</PlaceLead>
			{store.extractList.length ? <ExtractTable store={store} rowList={store.extractList} tableId="tab-utils-extract-extract" /> : <Empty>Nothing was kept yet. Open a page in Single HTML, run a recipe on it, and keep what it found.</Empty>}
		</>
	);
});

export const ExtractPlace = observer(function ExtractPlace({ store }) {
	const open = store.extractOpen;
	const listed = store.extractList.find((one) => one.extractId === store.place.id) ?? null;
	if (!listed && open.status !== 'loading') return <Empty>This result is no longer kept. <Link component="button" type="button" onClick={() => store.placeGo(PLACE_EXTRACTS)}>Back to Results</Link></Empty>;
	const extract = open.extractId === store.place.id && open.extract ? open.extract : listed;
	if (!extract) return wait('Reading the result…');
	const content = open.extractId === store.place.id ? open.content : null;
	const more = { url: extract.url, title: extract.title, zoneMin: extract.capture?.zoneMin ?? extract.zoneMin, timeMs: content?.timeMs || extract.timeCaptureMs };
	return (
		<>
			<PlaceHead icon={PLACE_ICON[PLACE_EXTRACT]} title={extract.title || '(no title)'} badge={<CheckChip isPassed={extract.isCheckPassed} title={extract.checkText} />} sub={extract.url}
				action={<RemoveButton store={store} kind={THING_EXTRACT} id={extract.extractId} />} />
			<Box sx={{ mt: 1.5 }}>
				<KeyValue item={[
					['Messages', String(extract.messageCount)],
					['Found by', byText(extract) + (extract.recipeVersion ? `, version ${extract.recipeVersion}` : '')],
					['On the page', extract.capture ? <Link component="button" type="button" underline="hover" sx={{ font: 'inherit', textAlign: 'left' }} onClick={() => store.placeGo(PLACE_CAPTURE, extract.capture.captureId)}>{extract.capture.title || extract.capture.url}</Link> : 'a page no longer kept'],
					['Kept', `${timeText(extract.timeCreateMs, extract.zoneMin)} · ${sizeText(extract.sizeByte)}`],
					extract.note ? ['Note', extract.note] : null,
				]} />
			</Box>
			{open.status === 'error' ? <Alert severity="warning" sx={{ mt: 2 }}>What the result holds was not read: {open.message}</Alert> : null}
			{content ? <ChatFile store={store} chat={content} more={more} /> : open.status === 'error' ? null : wait('Reading what it holds…')}
		</>
	);
});
