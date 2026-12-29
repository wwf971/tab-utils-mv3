import { createElement, Fragment } from 'react';
import { compDefine, compIconDefine } from '@wwf971/react-doc';
import { ExtractPortal } from './ExtractPortal.jsx';

// The portal Page Extract (../../type.yaml: portalList of tab-utils-extract.workbench;
// @react-doc/main/doc_page_impl_portal.md). It draws the standard switcher in its own bar.

// a page with the part of it that is taken marked
const ExtractPortalIcon = compIconDefine(createElement(Fragment, null,
	createElement('path', { d: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z' }),
	createElement('path', { d: 'M14 3v5h5' }),
	createElement('path', { d: 'M9 13h6M9 17h4' }),
));

export const TabUtilsExtractPortalDefine = compDefine(ExtractPortal, {
	placementList: ['portal'],
	expose: {
		meta: {
			label: 'Tab Utils: the portal Page Extract',
			description: 'The content of the pages an account extracted, found by recipes, in the whole window: recipes of an extract task run on a page, what each found and missed, recipes tuned and proven, results kept and written as Markdown or MDX, with an assistant that reads a page in parts and writes recipes.',
			isNotInDoc: true,
		},
		icon: ExtractPortalIcon,
		portal: { deviceList: ['browser', 'desktop'], switcherPlace: 'own' },
	},
});
