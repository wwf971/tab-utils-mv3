import { useState } from 'react';
import { observer } from 'mobx-react-lite';
import { Download, Ellipsis, Pin } from 'lucide-react';
import { Alert, Box, Chip, CircularProgress, IconButton, Tooltip, Typography } from '@wwf971/react-comp-misc/mui/material.js';
import { DataTable, Empty, RowActions } from '@wwf971/react-comp-misc/mui';
import { PointMenu } from '@wwf971/react-comp-misc/mui/MenuBar.jsx';
import { countTextOf, plural, sizeTextOf, timeTextOf } from './console-format.js';
import { snapshotMenuOf } from './console-menu.js';
import { PLACE_ICON, PlaceHead, PlaceLead, pointUnder } from './console-parts.jsx';

// The snapshots of the browser kept at the cloud (../../doc/README.md#snapshots): backups of every window
// and tab, taken by the extension. A click on one shows what it holds; it is downloaded as the file the
// extension sent (the gzip of its json). With Edit on: relabeled, pinned (never removed to make room
// for newer ones), removed.

export const SnapshotsPlace = observer(function SnapshotsPlace({ store }) {
	const [menu, menuSet] = useState(null);
	const { snapshot } = store;
	return (
		<>
			<PlaceHead icon={PLACE_ICON.snapshots} title="Snapshots"
				sub={snapshot.status === 'ready' ? `${plural(snapshot.total, 'snapshot')} kept, ${sizeTextOf(snapshot.byteTotal)} in all${snapshot.keepCountMax ? ` · the newest ${countTextOf(snapshot.keepCountMax)} are kept, and every pinned one` : ''}` : ''} />
			<PlaceLead>A snapshot is a backup of every window and tab of a browser, taken by the extension and sent here. Each time is said in the zone it was taken in. A click on one shows what it holds.</PlaceLead>
			{snapshot.status === 'error' ? <Alert severity="warning" sx={{ mb: 1.5 }}>The snapshots were not read: {snapshot.message}</Alert> : null}
			{snapshot.status === 'loading' && !snapshot.list.length ? <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', py: 2 }}><CircularProgress size={16} /><Typography variant="body2" color="text.secondary">Reading…</Typography></Box> : null}
			{snapshot.status === 'ready' && !snapshot.list.length ? <Empty>No snapshot is kept yet. The extension sends one from its page Snapshots.</Empty> : null}
			{snapshot.list.length ? (
				<DataTable tableId="tab-utils-snapshot" rowList={snapshot.list} rowKey={(row) => row.snapshotId} onRowClick={(row) => void store.snapshotView(row)}
					columnList={[
						{ key: 'taken', title: 'Taken', isNoWrap: true, widthSample: '2026-12-16 09:00 +0530', render: (row) => <span className="tab-utils-num">{timeTextOf(row.timeTakeMs, { zoneMin: row.zoneMin })}</span> },
						{ key: 'label', title: 'Label', render: (row) => (
							<Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
								{row.isPinned ? <Tooltip title="Pinned: never removed to make room"><Chip size="small" variant="outlined" icon={<Pin size={11} />} label="Pinned" sx={{ height: 20 }} /></Tooltip> : null}
								<span>{row.label || ''}</span>
							</Box>
						) },
						{ key: 'from', title: 'Taken on', render: (row) => [row.deviceName, row.browser].filter(Boolean).join(' · ') || '–' },
						{ key: 'holds', title: 'Holds', isNoWrap: true, render: (row) => `${plural(row.windowCount, 'window')}, ${plural(row.tabCount, 'tab')}` },
						{ key: 'size', title: 'Size', isNum: true, widthSample: '000.0 KB', render: (row) => <Tooltip title={`${sizeTextOf(row.sizeByte)} read, ${sizeTextOf(row.sizeStoredByte)} kept (gzip)`}><span>{sizeTextOf(row.sizeStoredByte)}</span></Tooltip> },
						{
							key: 'action', title: '', widthMin: 70, render: (row) => (
								<RowActions slotList={[
									{ key: 'download', node: <Tooltip title="Download the file kept (gzip of its json)"><IconButton size="small" aria-label="Download" onClick={(event) => { event.stopPropagation(); void store.snapshotDownload(row); }}><Download size={14} /></IconButton></Tooltip> },
									{ key: 'menu', node: <IconButton size="small" aria-label="What can be done with it" onClick={(event) => { event.stopPropagation(); menuSet({ itemList: snapshotMenuOf(store, row), point: pointUnder(event) }); }}><Ellipsis size={14} /></IconButton> },
								]} />
							),
						},
					]} />
			) : null}
			<PointMenu at={menu?.point ?? null} itemList={menu?.itemList ?? []} onClose={() => menuSet(null)} />
		</>
	);
});
