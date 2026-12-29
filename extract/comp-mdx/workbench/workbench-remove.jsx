import { observer } from 'mobx-react-lite';
import { Trash2 } from 'lucide-react';
import { Box, Checkbox, IconButton, Tooltip } from '@wwf971/react-comp-misc/mui/material.js';
import { ActionButton, DataTable, RowActions, WhyDisabled } from '@wwf971/react-comp-misc/mui';
import { THING_BY_KIND, plural, thingNameOf } from './extract-format.js';
import { DIALOG_REMOVE } from './WorkbenchStore.js';

// How things are removed, the same for every kind of thing and in every place that lists them
// (../../doc/README.md#removing-things):
//
//   ThingTable            a table of things of one kind: a tick at the left of each row, a bin at its right
//   RemovePickedButton    beside the title of the table: the ticked ones removed together
//   RemoveButton          in the head of the page of one thing
//
// Each opens one dialog (RemoveDialog), which says what goes with the thing. With Edit off the buttons
// stay where they are, greyed, and say why.

export const removeOpen = (store, kind, idList) => store.dialogOpen({ kind: DIALOG_REMOVE, thingKind: kind, idList, key: `${kind}:${idList.join(',')}` });

// the bin at the end of a row
const RowBin = observer(function RowBin({ store, kind, row }) {
	const why = store.writeWhy;
	const name = `Remove “${thingNameOf(kind, row).slice(0, 60)}”…`;
	const button = <IconButton size="small" aria-label={name} disabled={Boolean(why)} onClick={() => removeOpen(store, kind, [row[THING_BY_KIND[kind].idKey]])}><Trash2 size={14} aria-hidden="true" /></IconButton>;
	return why ? <WhyDisabled why={why}>{button}</WhyDisabled> : <Tooltip title="Remove…">{button}</Tooltip>;
});

// a tick that is no press on the row it stands in
function Tick({ label, ...rest }) {
	return (
		<Box component="span" onClick={(event) => event.stopPropagation()} sx={{ display: 'inline-flex', my: -0.5 }}>
			<Checkbox size="small" disableRipple sx={{ p: 0.5 }} slotProps={{ input: { 'aria-label': label } }} {...rest} />
		</Box>
	);
}

// slotOf(row): what stands at the end of a row before its bin, as slots of RowActions
export const ThingTable = observer(function ThingTable({ store, kind, tableId, rowList, columnList, slotOf, actionWidth = 0, ...rest }) {
	const { idKey, word, wordMany } = THING_BY_KIND[kind];
	const pickedList = store.pickOf(tableId, rowList, idKey);
	const pickedSet = new Set(pickedList);
	const isAll = rowList.length > 0 && pickedList.length === rowList.length;
	const slotCount = slotOf ? slotOf(rowList[0] ?? {}).length : 0;
	return (
		<DataTable tableId={tableId} rowList={rowList} rowKey={(row) => row[idKey]} {...rest}
			columnList={[
				{
					key: 'pick', title: '', isTight: true,
					titleNode: <Tick label={isAll ? 'Tick none' : `Tick every ${wordMany}`} checked={isAll} indeterminate={!isAll && pickedList.length > 0} onChange={() => store.pickSet(tableId, isAll ? [] : rowList.map((row) => row[idKey]))} />,
					render: (row) => <Tick label={`Tick the ${word} “${thingNameOf(kind, row).slice(0, 60)}”`} checked={pickedSet.has(row[idKey])} onChange={() => store.pickToggle(tableId, row[idKey])} />,
				},
				...columnList,
				{
					key: 'action', title: '', isStuck: true, widthMin: Math.max(actionWidth, 40 + (slotCount + 1) * 30),
					render: (row) => <RowActions slotList={[...(slotOf ? slotOf(row) : []), { key: 'remove', node: <RowBin store={store} kind={kind} row={row} /> }]} />,
				},
			]} />
	);
});

export const RemovePickedButton = observer(function RemovePickedButton({ store, kind, tableId, rowList }) {
	const { idKey, wordMany } = THING_BY_KIND[kind];
	const pickedList = store.pickOf(tableId, rowList, idKey);
	if (!rowList.length) return null;
	const why = store.writeWhy || (pickedList.length ? '' : `Tick the ${wordMany} to remove first (the box at the left of each row).`);
	return (
		<ActionButton variant="outlined" icon={<Trash2 size={14} />} disabled={Boolean(why)} disabledWhy={why} onClick={() => removeOpen(store, kind, pickedList)}
			sx={{ minWidth: 138, fontVariantNumeric: 'tabular-nums' }}>{pickedList.length ? `Remove ${pickedList.length}…` : 'Remove ticked…'}</ActionButton>
	);
});

export const RemoveButton = observer(function RemoveButton({ store, kind, id }) {
	return <ActionButton variant="outlined" icon={<Trash2 size={14} />} disabled={Boolean(store.writeWhy)} disabledWhy={store.writeWhy} onClick={() => removeOpen(store, kind, [id])}>Remove…</ActionButton>;
});

// what is kept, a line a kind, each looked at or removed whole (the Overview)
export const KeptTable = observer(function KeptTable({ store }) {
	const rowList = store.keptList;
	return (
		<DataTable tableId="tab-utils-extract-kept" rowList={rowList} rowKey={(row) => row.kind} onRowClick={(row) => store.placeGo(THING_BY_KIND[row.kind].place)}
			columnList={[
				{ key: 'name', title: 'Kind', render: (row) => THING_BY_KIND[row.kind].title },
				{ key: 'count', title: 'Kept', isNum: true, widthSample: '00,000 single HTML files', render: (row) => plural(row.count, THING_BY_KIND[row.kind].word, THING_BY_KIND[row.kind].wordMany) },
				{ key: 'size', title: 'Size', isNum: true, widthSample: '000.0 MB', render: (row) => row.sizeText },
				{ key: 'action', title: '', isStuck: true, widthMin: 160, render: (row) => {
					const why = store.writeWhy || (row.count ? '' : 'None is kept.');
					return (
						<Box onClick={(event) => event.stopPropagation()} sx={{ display: 'flex', justifyContent: 'flex-end', my: -0.5 }}>
							<ActionButton size="small" icon={<Trash2 size={13} />} disabled={Boolean(why)} disabledWhy={why} onClick={() => removeOpen(store, row.kind, store.thingIdListAll(row.kind))}>Remove all…</ActionButton>
						</Box>
					);
				} },
			]} />
	);
});
