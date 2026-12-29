import { createElement, Fragment } from 'react';
import { compDefine, compIconDefine } from '@wwf971/react-doc';
import { ConsolePortal } from './ConsolePortal.jsx';

// The portal of a cloud of Tab Utils (../../type.yaml: portalList of tab-utils.cloud;
// @react-doc/main/doc_page_impl_portal.md). It draws the standard switcher in its own bar.

// a window holding tabs
const ConsolePortalIcon = compIconDefine(createElement(Fragment, null,
	createElement('rect', { x: 3, y: 4, width: 18, height: 16, rx: 2 }),
	createElement('path', { d: 'M3 9h18M8 4v5M13 4v5' }),
));

export const TabUtilsConsolePortalDefine = compDefine(ConsolePortal, {
	placementList: ['portal'],
	expose: {
		meta: {
			label: 'Tab Utils: the portal Console',
			description: 'What an account keeps at the tab cloud of Tab Utils, in the whole window: its windows of tabs and their trash, its tags, its bookmark trees and its snapshots of the browser, searched by any part of their words.',
			isNotInDoc: true,
		},
		icon: ConsolePortalIcon,
		portal: { deviceList: ['browser', 'desktop'], switcherPlace: 'own' },
	},
});
