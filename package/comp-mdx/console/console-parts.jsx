import { createElement, useLayoutEffect, useState } from 'react';
import { observer } from 'mobx-react-lite';
import {
	AppWindow, ArrowRight, Bookmark, Camera, Copy, Download, ExternalLink, Eye, Folder, Globe, FolderPlus, FolderTree, LayoutDashboard, Minus, MoveRight, Pencil, Pin, PinOff, RotateCcw, Tag, Tags, Trash2, X,
} from 'lucide-react';
import { Box, Typography } from '@wwf971/react-comp-misc/mui/material.js';
import { HeadLine, StickyHead, TitleLine } from '@wwf971/react-comp-misc/mui';
import { colorCssOf, urlIsOpenable } from './console-format.js';

// What the places of the console draw alike (../../doc/README.md#the-console): the head of a place, the
// icons of the menus, a color mark, the tags of a tab, an address that opens where it is clicked.

// the icons of the entries of a menu (PointMenu draws Icon as a component): one each, made once
const menuIconOf = (Icon) => function MenuIcon() {
	return createElement(Icon, { size: 14, 'aria-hidden': true });
};
export const MENU_ICON = Object.freeze({
	open: menuIconOf(ArrowRight), openTab: menuIconOf(ExternalLink), copy: menuIconOf(Copy), rename: menuIconOf(Pencil), trash: menuIconOf(Trash2),
	restore: menuIconOf(RotateCcw), remove: menuIconOf(X), tags: menuIconOf(Tags), move: menuIconOf(MoveRight), folder: menuIconOf(FolderPlus),
	bookmark: menuIconOf(Bookmark), view: menuIconOf(Eye), download: menuIconOf(Download), pin: menuIconOf(Pin), unpin: menuIconOf(PinOff), tag: menuIconOf(Tag),
});

// the icon of each place, at the left and over the place
export const PLACE_ICON = Object.freeze({
	overview: LayoutDashboard, tab: Globe, windows: AppWindow, window: AppWindow, trash: Trash2, tags: Tags, tag: Tag, bookmarks: FolderTree, tree: FolderTree,
	snapshots: Camera, folder: Folder, bookmark: Bookmark, separator: Minus,
});

// The head of a place: its icon and title (a badge after it), a line under it, its actions at the right.
// It stays in sight while the place scrolls (StickyHead); what is said of the place under it scrolls.
//   path: the way down to the place over its title (DeskPath), in sight with it
//   gutter: the room at the sides of the place shown (.desk-kit-main pads 24px). The place pads its top
//   (16px) too, which a sticky box keeps clear of: the head stands up in that room (mt), sticks that much
//   higher (top), and fills it with its own ground (pt), so nothing shows over it while the place scrolls
export function PlaceHead({ icon: Icon, title, badge, sub, action, path = null, onTitleContextMenu }) {
	return (
		<StickyHead gutter={3} top={-16} sx={{ mt: -2, pt: 2, pb: 1.25, '& .desk-kit-path': { mb: 0.75 } }}>
			{path}
			<HeadLine action={action} titleRoom={300}>
				<TitleLine icon={Icon ? <Icon size={20} aria-hidden="true" /> : null} variant="h5">
					<Typography variant="h5" component="h1" onContextMenu={onTitleContextMenu} sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>{title}</Typography>
					{badge}
				</TitleLine>
				{sub ? <Typography variant="body2" color="text.secondary" component="div" sx={{ mt: 0.25 }}>{sub}</Typography> : null}
			</HeadLine>
		</StickyHead>
	);
}

// what is said of a place under its head: what it is, in a sentence or two
export function PlaceLead({ children }) {
	return <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 760, mt: 0.5, mb: 2 }}>{children}</Typography>;
}

// a small round mark of a color (a tag, a group of tabs)
export function ColorDot({ color, size = 9 }) {
	return <Box component="span" aria-hidden="true" sx={{ display: 'inline-block', flex: 'none', width: size, height: size, borderRadius: '50%', bgcolor: colorCssOf(color) }} />;
}

// the name of a tag with its color, as a small badge
export function TagBadge({ tag }) {
	return (
		<Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, px: 0.75, border: 1, borderColor: 'divider', borderRadius: 1, fontSize: 11.5, lineHeight: '17px', whiteSpace: 'nowrap', color: 'text.secondary' }}>
			<ColorDot color={tag?.color} size={7} />
			{tag?.name ?? 'a tag no longer here'}
		</Box>
	);
}

// the tags of a tab, by their ids, as the store knows them
export const TagBadgeList = observer(function TagBadgeList({ store, tagIdList }) {
	if (!tagIdList?.length) return null;
	return (
		<Box component="span" sx={{ display: 'inline-flex', flexWrap: 'wrap', gap: 0.5 }}>
			{tagIdList.map((tagId) => <TagBadge key={tagId} tag={store.tagGet(tagId)} />)}
		</Box>
	);
});

// an address opened in a new tab of the browser. One a page cannot open (chrome://, about:, file:) is
// copied instead, and said so
export function urlOpen(store, url) {
	if (urlIsOpenable(url)) {
		window.open(String(url).trim(), '_blank', 'noopener,noreferrer');
		return;
	}
	void globalThis.navigator?.clipboard?.writeText?.(String(url ?? ''));
	store.noticeSet('A page cannot open that address itself: it was copied, paste it into the address bar.');
}

export function textCopy(store, text, what = 'The address') {
	void globalThis.navigator?.clipboard?.writeText?.(String(text ?? ''));
	store.noticeSet(`${what} was copied`);
}

// an address in a row: its words, a click on them opens it (the row's own click does too)
export function UrlText({ store, url }) {
	return (
		<Box component="a" href={urlIsOpenable(url) ? url : undefined} target="_blank" rel="noopener noreferrer"
			onClick={(event) => { event.preventDefault(); event.stopPropagation(); urlOpen(store, url); }}
			title={url} sx={{ color: 'text.secondary', textDecoration: 'none', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0, '&:hover': { color: 'primary.main', textDecoration: 'underline' } }}>
			{url}
		</Box>
	);
}

// where a menu opens under a button: { x, y } of its lower left corner
export function pointUnder(event) {
	const rect = event.currentTarget.getBoundingClientRect();
	return { x: rect.left, y: rect.bottom + 4 };
}

// the width a box is given by the layout, followed while the window changes: [width, ref of the box]
// (0 until it is drawn)
export function useBoxWidth() {
	const [box, boxSet] = useState(null);
	const [width, widthSet] = useState(0);
	useLayoutEffect(() => {
		if (!box) return undefined;
		const measure = () => widthSet(Math.floor(box.getBoundingClientRect().width));
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(box);
		return () => observer.disconnect();
	}, [box]);
	return [width, boxSet];
}
