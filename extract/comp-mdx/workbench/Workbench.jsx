import { useState } from 'react';
import { observer } from 'mobx-react-lite';
import { RefreshCw, ScanSearch } from 'lucide-react';
import { Alert, Box, CircularProgress, IconButton, Snackbar, Tooltip, Typography } from '@wwf971/react-comp-misc/mui/material.js';
import { DeskBar, DeskBarDivider, DeskBarSpace, DeskBarTitle, DeskShell, DeskSide } from '@wwf971/react-comp-misc/mui/desk';
import { PointMenu } from '@wwf971/react-comp-misc/mui/MenuBar.jsx';
import { PageModeSwitch, editModeListOf } from '@wwf971/react-comp-misc/mui/PageModeSwitch.jsx';
import { TreeView } from '@wwf971/react-comp-misc/mui/TreeView.jsx';
import {
	PLACE_CAPTURE, PLACE_CAPTURES, PLACE_EXTRACT, PLACE_EXTRACTS, PLACE_RECIPE, PLACE_TAB, PLACE_TARGET, PLACE_TARGETS, placeRead, placeSideKeyOf, plural, THING_RECIPE, THING_TARGET,
} from './extract-format.js';
import { MENU_ICON, PLACE_ICON } from './workbench-parts.jsx';
import { removeOpen } from './workbench-remove.jsx';
import { WorkbenchDialog } from './WorkbenchDialog.jsx';
import { CapturePlace, CapturesPlace, ExtractPlace, ExtractsPlace, OverviewPlace, RecipePlace, TabPlace, TargetPlace, TargetsPlace } from './WorkbenchPlaces.jsx';
import { DIALOG_RECIPE_NEW, DIALOG_RECIPE_RUN, DIALOG_TARGET } from './WorkbenchStore.js';
import './Workbench.css';

// The workbench drawn (../../doc/README.md#the-workbench): a desk of the kit in the whole window.
//
//   ┌ [switcher] │ Page Extract 3 captures · 1 target · 2 recipes   [View|Edit]            [↻] [Assistant] [account] ┐
//   ├ places ─────────┬ the place shown ───────────────────────────────────────────┬ the assistant (when shown) ┤
//   │ Overview        │ its head (stays while it scrolls): its title, its state,   │ a conversation with a model │
//   │ Captures      3 │ what is done with it                                       │ that reads the page open in │
//   │ ▾ Targets     1 │ what it holds: tables, the rows of a recipe, the lines of  │ parts and writes recipes    │
//   │   ▾ ChatGPT   2 │ a page, a chat as the file it would be                     │                             │
//   │       Turns … │                                                            │                             │
//   │ Extracts      4 │                                                            │                             │
//   └─────────────────┴────────────────────────────────────────────────────────────┴─────────────────────────────┘
//
// The left lists the same things the places list, each once: an extract task holds its recipes. Every form is
// a dialog (WorkbenchDialog). With Edit off nothing that changes is shown; a recipe is still run, since
// a run changes nothing a person wrote.

const EDIT_MODE_LIST = editModeListOf('Read and run: nothing is changed', 'Change things: add a page, make and change extract tasks and recipes, keep and remove');

const WorkbenchBar = observer(function WorkbenchBar({ store, barLeading, barTrailing, barAction, isServed }) {
	const isReady = store.status === 'ready';
	return (
		<DeskBar label="Page Extract">
			{barLeading}
			{barLeading ? <DeskBarDivider /> : null}
			<DeskBarTitle title="Page Extract" count={isReady ? `${plural(store.captureList.length, 'single HTML file')} · ${plural(store.targetList.length, 'extract task')} · ${plural(store.recipeList.length, 'recipe')}` : ''} />
			{isServed ? <PageModeSwitch value={store.isEditing ? 'edit' : 'view'} onChange={(mode) => store.editSwitch(mode === 'edit')} label="Read or change" modeList={EDIT_MODE_LIST} /> : null}
			{store.busy ? (
				<Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
					<CircularProgress size={14} />
					<Typography variant="caption" color="text.secondary" noWrap>{store.busy}…</Typography>
				</Box>
			) : null}
			<DeskBarSpace />
			{isServed ? (
				<Tooltip title="Read your cloud again (what the extension sent meanwhile)">
					<IconButton size="small" aria-label="Read your cloud again" onClick={() => void store.load({ isQuiet: true })}>
						{store.status === 'loading' ? <CircularProgress size={14} /> : <RefreshCw size={15} />}
					</IconButton>
				</Tooltip>
			) : null}
			{isServed ? barAction : null}
			{barTrailing}
		</DeskBar>
	);
});

const SIDE_ICON_OF = (item) => {
	const Icon = PLACE_ICON[item.kind] ?? PLACE_ICON.overview;
	return <Icon size={14} aria-hidden="true" />;
};

const WorkbenchSide = observer(function WorkbenchSide({ store }) {
	const [menu, menuSet] = useState(null);
	const go = (item) => { const place = placeRead(item.id); store.placeGo(place.kind, place.id); };
	const menuOf = (item) => {
		const open = { id: 'open', label: 'Open', Icon: MENU_ICON.open, act: () => go(item) };
		if (item.kind === PLACE_TARGETS && store.isEditing) return [open, { kind: 'divider' }, { id: 'target', label: 'New extract task…', Icon: MENU_ICON.add, act: () => store.dialogOpen({ kind: DIALOG_TARGET, target: null, key: 'new' }) }];
		// what removes stands last, after a line
		const removeOf = (kind, id) => (store.isEditing ? [{ kind: 'divider' }, { id: 'remove', label: 'Remove…', Icon: MENU_ICON.remove, act: () => removeOpen(store, kind, [id]) }] : []);
		if (item.kind === PLACE_TARGET && store.isEditing) return [open, { kind: 'divider' }, { id: 'recipe', label: 'New recipe…', Icon: MENU_ICON.add, act: () => store.dialogOpen({ kind: DIALOG_RECIPE_NEW, targetId: item.thing.targetId, key: 'new' }) }, ...removeOf(THING_TARGET, item.thing.targetId)];
		if (item.kind === PLACE_RECIPE) return [open, { id: 'run', label: 'Run on a page…', Icon: MENU_ICON.run, act: () => store.dialogOpen({ kind: DIALOG_RECIPE_RUN, recipeId: item.thing.recipeId, key: item.thing.recipeId }) }, ...removeOf(THING_RECIPE, item.thing.recipeId)];
		return [open];
	};
	return (
		<DeskSide label="The places of the workbench">
			<TreeView label="The places of the workbench" itemList={store.sideItemList} selectedId={placeSideKeyOf(store.place)}
				onOpen={go} onFolderOpen={go}
				foldedIdList={store.sideFoldedIdList} onFoldedChange={store.sideFoldedSet}
				iconOf={SIDE_ICON_OF} textOf={(item) => item.text}
				onMenu={(item, point) => { if (item) menuSet({ itemList: menuOf(item), point }); }}
				hasMenuOf={(item) => Boolean(item)}
				sx={{ flex: '1 0 auto' }} />
			<PointMenu at={menu?.point ?? null} itemList={menu?.itemList ?? []} onClose={() => menuSet(null)} />
		</DeskSide>
	);
});

const PLACE_BY_KIND = {
	[PLACE_CAPTURES]: CapturesPlace,
	[PLACE_CAPTURE]: CapturePlace,
	[PLACE_TAB]: TabPlace,
	[PLACE_TARGETS]: TargetsPlace,
	[PLACE_TARGET]: TargetPlace,
	[PLACE_RECIPE]: RecipePlace,
	[PLACE_EXTRACTS]: ExtractsPlace,
	[PLACE_EXTRACT]: ExtractPlace,
};

const WorkbenchNotice = observer(function WorkbenchNotice({ store }) {
	const { notice } = store;
	return (
		<Snackbar key={notice.key} open={notice.isOpen && Boolean(notice.text)} autoHideDuration={notice.isError ? 9000 : 4000} onClose={(event, reason) => { if (reason !== 'clickaway') store.noticeClear(); }} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
			<Alert severity={notice.isError ? 'warning' : 'success'} variant={notice.isError ? 'filled' : 'standard'} onClose={store.noticeClear} sx={{ maxWidth: 640, boxShadow: 3 }}>{notice.text}</Alert>
		</Snackbar>
	);
});

// access: what stands in the place of the workbench while there is nothing to show (why, what to do)
// end: what stands at the right of the place shown (the assistant); barAction: its button in the bar
export const Workbench = observer(function Workbench({ store, access = null, device, barLeading = null, barTrailing = null, barAction = null, end = null }) {
	const Place = PLACE_BY_KIND[store.place.kind] ?? OverviewPlace;
	const isServed = !access;
	return (
		<DeskShell className="tab-utils-extract" device={device} lang="en"
			bar={<WorkbenchBar store={store} barLeading={barLeading} barTrailing={barTrailing} barAction={barAction} isServed={isServed} />}
			side={isServed ? <WorkbenchSide store={store} /> : null}
			sideWidth={store.sideWidth} onSideWidthChange={store.sideWidthSet}
			end={isServed ? end : null}
			after={(
				<>
					<WorkbenchDialog store={store} />
					<WorkbenchNotice store={store} />
				</>
			)}>
			{access ?? <Place store={store} />}
		</DeskShell>
	);
});

// what stands where the workbench would be: a title, what it means, what can be done
export function WorkbenchAccess({ title, says, isError = false, children }) {
	return (
		<Box sx={{ maxWidth: 560, mx: 'auto', mt: 10, textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1.5 }}>
			<ScanSearch size={28} aria-hidden="true" style={{ opacity: 0.4 }} />
			<Typography variant="h6" color={isError ? 'error' : 'text.primary'}>{title}</Typography>
			{says ? <Typography variant="body2" color="text.secondary">{says}</Typography> : null}
			{children}
		</Box>
	);
}
