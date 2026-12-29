import { createElement } from 'react';
import { ArrowRight, BadgeCheck, Copy, Download, FileOutput, FileText, LayoutDashboard, PencilLine, Play, Plus, ScrollText, Target, Trash2, Undo2, Upload } from 'lucide-react';
import { Box, Chip, Tooltip, Typography } from '@wwf971/react-comp-misc/mui/material.js';
import { HeadLine, StickyHead, TitleLine } from '@wwf971/react-comp-misc/mui';
import { PLACE_CAPTURE, PLACE_CAPTURES, PLACE_EXTRACT, PLACE_EXTRACTS, PLACE_OVERVIEW, PLACE_RECIPE, PLACE_TARGET, PLACE_TARGETS, STATE_PROVEN } from './extract-format.js';

// What the places of the workbench draw alike (../../doc/README.md#the-workbench): the head of a
// place, the icons of the places and of the menus, the mark of the state of a recipe and of a check.

// the icons of the entries of a menu (PointMenu draws Icon as a component): one each, made once
const menuIconOf = (Icon) => function MenuIcon() {
	return createElement(Icon, { size: 14, 'aria-hidden': true });
};
export const MENU_ICON = Object.freeze({
	open: menuIconOf(ArrowRight), run: menuIconOf(Play), proven: menuIconOf(BadgeCheck), draft: menuIconOf(Undo2), copy: menuIconOf(Copy), edit: menuIconOf(PencilLine),
	remove: menuIconOf(Trash2), add: menuIconOf(Plus), download: menuIconOf(Download), upload: menuIconOf(Upload),
});

export const PLACE_ICON = Object.freeze({
	[PLACE_OVERVIEW]: LayoutDashboard, [PLACE_CAPTURES]: FileText, [PLACE_CAPTURE]: FileText, [PLACE_TARGETS]: Target, [PLACE_TARGET]: Target,
	[PLACE_RECIPE]: ScrollText, [PLACE_EXTRACTS]: FileOutput, [PLACE_EXTRACT]: FileOutput,
});

// The head of a place: its icon and title (marks after it), a line under it, its actions at the right.
// It stays in sight while the place scrolls; what is said of the place under it scrolls.
//   path: the way down to the place over its title, in sight with it
export function PlaceHead({ icon: Icon, title, badge, sub, action, path = null }) {
	return (
		<StickyHead gutter={3} top={-16} sx={{ mt: -2, pt: 2, pb: 1.25, '& .desk-kit-path': { mb: 0.75 } }}>
			{path}
			<HeadLine action={action} titleRoom={300}>
				<TitleLine icon={Icon ? <Icon size={20} aria-hidden="true" /> : null} variant="h5">
					<Typography variant="h5" component="h1" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>{title}</Typography>
					{badge}
				</TitleLine>
				{sub ? <Typography variant="body2" color="text.secondary" component="div" sx={{ mt: 0.25, overflowWrap: 'anywhere' }}>{sub}</Typography> : null}
			</HeadLine>
		</StickyHead>
	);
}

// what is said of a place under its head: what it is, in a sentence or two
export function PlaceLead({ children }) {
	return <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 760, mt: 0.5, mb: 2 }}>{children}</Typography>;
}

const STATE_SAYS = {
	draft: 'Draft: still being tuned. It becomes proven once a run of it on a page passed its check.',
	proven: 'Proven: its latest run passed its check on a page. What it says is not changed while it is proven.',
};

// the state of a recipe, as a small mark: plain for a draft, green for a proven one
export function StateChip({ state }) {
	const isProven = state === STATE_PROVEN;
	return (
		<Tooltip title={STATE_SAYS[isProven ? 'proven' : 'draft']}>
			<Chip size="small" label={isProven ? 'proven' : 'draft'} color={isProven ? 'success' : 'default'} variant={isProven ? 'filled' : 'outlined'} sx={{ height: 20 }} />
		</Tooltip>
	);
}

// whether a check passed, as a small mark
export function CheckChip({ isPassed, title = '' }) {
	const chip = <Chip size="small" label={isPassed ? 'check passed' : 'check not passed'} color={isPassed ? 'success' : 'warning'} variant="outlined" sx={{ height: 20 }} />;
	return title ? <Tooltip title={<span style={{ whiteSpace: 'pre-line' }}>{title}</span>}>{chip}</Tooltip> : chip;
}

// a text of a cell cut by an ellipsis where its column ends
export function CellText({ children, isMuted = false, title }) {
	return <Box component="span" className="tab-utils-extract-cell" title={title ?? (typeof children === 'string' ? children : undefined)} sx={{ color: isMuted ? 'text.secondary' : undefined }}>{children}</Box>;
}

// where a menu opens under a button: { x, y } of its lower left corner
export function pointUnder(event) {
	const rect = event.currentTarget.getBoundingClientRect();
	return { x: rect.left, y: rect.bottom + 4 };
}
