import { observer } from 'mobx-react-lite';
import { Search } from 'lucide-react';
import { Alert, Box, CircularProgress, FormControlLabel, LinearProgress, Switch, Typography } from '@wwf971/react-comp-misc/mui/material.js';
import { ActionButton, DataTable, Empty, FilterChipSet, Section } from '@wwf971/react-comp-misc/mui';
import { MarkedText } from '@wwf971/react-comp-misc/mui/MarkedText.jsx';
import { PagerBar } from '@wwf971/react-comp-misc/mui/PagerBar.jsx';
import { SEARCH_KIND_LIST, hitGroupListOf, hitPlaceOf, markListOf, plural } from './console-format.js';
import { PLACE_ICON, PlaceHead, TagBadge, urlOpen } from './console-parts.jsx';
import { KIND_NODE, KIND_TAB, KIND_TAG, KIND_TREE, KIND_WINDOW, NODE_BOOKMARK, NODE_FOLDER } from './tab-utils-api.js';

// Search (../../doc/README.md#search): what holds the words typed in the bar, anywhere in its title or
// its address, char by char ("hon do" finds "Python documentation"), grouped by kind, what matched
// marked. A click goes to the thing; a tab or a bookmark opens by its address too. Without an index
// space of the account, search is off: the place says so and offers to turn it on.

// the icon of a hit
const ICON_OF_HIT = { [KIND_WINDOW]: PLACE_ICON.window, [KIND_TAB]: PLACE_ICON.tab, [KIND_TAG]: PLACE_ICON.tag, [KIND_TREE]: PLACE_ICON.tree };

// its title, as the cloud keeps it (a tag and a tree: their name)
const titleOfHit = (hit) => (hit.kind === KIND_TAG || hit.kind === KIND_TREE ? hit.item?.name : hit.item?.title) ?? '';

// where a hit lies: its window, its tree and folder
function whereOfHit(hit) {
	if (hit.kind === KIND_TAB) return `${hit.window?.title || 'a window'}${hit.isTrashed ? ' (in the trash)' : ''}`;
	if (hit.kind === KIND_NODE) return hit.parent?.isRoot || !hit.parent?.title ? hit.tree?.name ?? '' : `${hit.tree?.name ?? ''} › ${hit.parent.title}`;
	if (hit.kind === KIND_WINDOW) return hit.item?.timeTrashMs ? 'in the trash' : plural(hit.item?.tabCount ?? 0, 'tab');
	return '';
}

// whether search may be turned on here, and how far it is: a line said, a button, its progress
export const SearchState = observer(function SearchState({ store, refusal }) {
	const { searchOn } = store;
	if (searchOn.status === 'running') {
		return (
			<Alert severity="info" icon={<CircularProgress size={16} />}>
				<Typography variant="body2" sx={{ mb: 0.75 }}>{searchOn.step}{searchOn.message ? `: ${searchOn.message}` : '…'}</Typography>
				<LinearProgress variant="determinate" value={Math.round(searchOn.fraction * 100)} sx={{ height: 4, borderRadius: 2, maxWidth: 420 }} />
			</Alert>
		);
	}
	if (refusal?.state === 'off') {
		return (
			<Alert severity="info" action={<ActionButton variant="contained" size="small" icon={<Search size={14} />} onClick={() => void store.searchTurnOn()}>Turn on search</ActionButton>}>
				{refusal.text}
				{searchOn.status === 'error' ? <Typography variant="body2" color="error" sx={{ mt: 0.5 }}>It was not turned on: {searchOn.message}</Typography> : null}
			</Alert>
		);
	}
	if (refusal) return <Alert severity="warning">{refusal.text}</Alert>;
	return null;
});

const HitTitle = observer(function HitTitle({ hit }) {
	const title = titleOfHit(hit);
	const Icon = hit.kind === KIND_NODE ? (hit.item?.kind === NODE_FOLDER ? PLACE_ICON.folder : PLACE_ICON.bookmark) : ICON_OF_HIT[hit.kind] ?? PLACE_ICON.bookmark;
	return (
		<span className="desk-kit-cell-name">
			<Icon size={14} aria-hidden="true" style={{ flex: 'none' }} />
			{title ? <MarkedText text={title} markList={markListOf(hit.matchList, 'title', title.length)} className="tab-utils-cell-text" /> : <span className="desk-kit-name-default">no title</span>}
		</span>
	);
});

const HitUrl = observer(function HitUrl({ hit }) {
	const url = hit.item?.url ?? '';
	if (!url) return null;
	return <MarkedText text={url} markList={markListOf(hit.matchList, 'url', url.length)} className="tab-utils-cell-text tab-utils-cell-url" />;
});

// a click on a hit: a tab or a bookmark opens by its address; the rest is gone to
function hitOpen(store, hit) {
	if (hit.kind === KIND_TAB || (hit.kind === KIND_NODE && hit.item?.kind === NODE_BOOKMARK)) {
		urlOpen(store, hit.item?.url);
		return;
	}
	const place = hitPlaceOf(hit);
	store.placeGo(place.kind, place.id);
}

export const SearchPlace = observer(function SearchPlace({ store }) {
	const { search } = store;
	const groupList = hitGroupListOf(search.hitList);
	const isOn = !search.refusal;
	return (
		<>
			<PlaceHead icon={Search} title="Search"
				sub={search.status === 'ready' ? (search.total ? `${plural(search.total, 'thing')} holding “${search.query}”` : `Nothing holds “${search.query}”`)
					: search.status === 'loading' ? `Looking for “${search.query}”…` : search.refusal?.state === 'off' ? 'Search is off for your cloud' : search.refusal ? `“${search.query}” was not searched` : ''}
				action={search.status === 'loading' ? <CircularProgress size={16} /> : null} />
			<Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2, mt: 0.5, mb: 2 }}>
				<FilterChipSet label="Look among" itemList={SEARCH_KIND_LIST.map((kind) => ({ id: kind.id, label: kind.label }))} chosenList={search.kindList} onChange={store.searchKindListSet} allLabel="Everything" />
				<FormControlLabel control={<Switch size="small" checked={search.isTrashIncluded} onChange={(event) => store.searchTrashSet(event.target.checked)} />} label={<Typography variant="body2">Also what is in the trash</Typography>} />
			</Box>
			<SearchState store={store} refusal={search.refusal} />
			{isOn && search.status === 'ready' && search.total === 0 ? <Empty>Nothing holds “{search.query}” in its title or address. A part of a word is enough: “hub” finds GitHub.</Empty> : null}
			{groupList.map((group) => (
				<Section key={group.kind} title={`${group.label} (${group.hitList.length})`}>
					<DataTable tableId={`tab-utils-search-${group.kind}`} rowList={group.hitList} rowKey={(hit) => `${hit.kind}:${hit.id}`} onRowClick={(hit) => hitOpen(store, hit)}
						columnList={[
							{ key: 'title', title: group.kind === KIND_TAG || group.kind === KIND_TREE ? 'Name' : 'Title', render: (hit) => (hit.kind === KIND_TAG ? <TagBadge tag={hit.item} /> : <HitTitle hit={hit} />) },
							...(group.kind === KIND_TAB || group.kind === KIND_NODE ? [{ key: 'url', title: 'Address', render: (hit) => <HitUrl hit={hit} /> }] : []),
							...(group.kind === KIND_TAB || group.kind === KIND_NODE || group.kind === KIND_WINDOW ? [{ key: 'where', title: group.kind === KIND_WINDOW ? 'Holds' : 'Where', isNoWrap: true, render: (hit) => whereOfHit(hit) }] : []),
						]} />
				</Section>
			))}
			{search.total > store.searchLimit ? (
				<PagerBar offset={search.offset} limit={store.searchLimit} total={search.total} limitList={[]} isBusy={search.status === 'loading'} label="Pages of what was found"
					onChange={({ offset }) => void store.searchRun({ offset })} sx={{ mt: 2 }} />
			) : null}
		</>
	);
});
