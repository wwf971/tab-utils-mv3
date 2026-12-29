// Makes the doc page the plugin shows as its page (page/): its entry, and the one object of the type
// tab-utils-extract.workbench whose portal is the workbench, made by the asset api of react-doc as a
// page would make it. Run once; a page that has its object already is left as it is. What it writes is
// kept in git: build.mjs builds the page from it.
//
//   cd {react-doc}/main/frontend
//   node --import tsx --import ./src/lib/node-test-register.js {this folder}/page-space.mjs [--react-doc DIR]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PACKAGE_NAME, PORTAL_NAME, TYPE_WORKBENCH, argMapRead, pageApiOpen, reactDocDirGet, reactDocLoad } from '../../extract/script-page/extract-script-util.mjs';
import { packageLinkEnsure } from '../../extract/script-page/package-link.mjs';

const DIR_PAGE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'page');
const DIR_META = path.join(DIR_PAGE, '.doc-page');
const ALIAS = 'page-extract';

const entryWrite = (objectId) => fs.writeFileSync(path.join(DIR_META, 'entry.yaml'), [
	'# The doc page the plugin Page Extract of Tab Utils shows as its page (../../build.mjs builds it into the',
	'# extension): the workbench of the package tab-utils-extract, and nothing else. It names no service',
	'# backend: in the extension the portal asks the tab cloud through the plugin, with the sign-in of the',
	'# popup, and its assistant asks a model from the page with a key of the person\'s own',
	'# (/extract/comp-mdx/host/extension-host.js). Written by ../../page-space.mjs.',
	'docEntry:',
	'  title: Page Extract',
	`  homeDoc: ~${ALIAS}/README.md`,
	'# tab-utils-extract: the workbench and its portal; ai-utils: its assistant',
	'packageList:',
	`  - name: ${PACKAGE_NAME}`,
	'  - name: ai-utils',
	'source:',
	'  - action: addFolder',
	`    alias: ${ALIAS}`,
	'    path: ..',
	'    collect: recursive',
	'sidePanelById:',
	'  main:',
	'    tree:',
	`      - doc: ~${ALIAS}/README.md`,
	'        text: Page Extract',
	...(objectId ? [
		'# the page is the workbench: its address opens the portal, the documents are not listed, and no',
		'# switcher is drawn (there is one portal)',
		'config:',
		`  PortalDefault: frontend:${objectId}/${PORTAL_NAME}`,
		`  PortalHiddenList: ["docPage:${ALIAS}/doc"]`,
	] : []),
	'',
].join('\n'));

async function main() {
	const dirReactDoc = reactDocDirGet(argMapRead(process.argv.slice(2)));
	const reactDoc = await reactDocLoad(dirReactDoc);
	const dirObject = path.join(DIR_META, 'object-frontend');
	const held = fs.existsSync(dirObject) ? fs.readdirSync(dirObject).find((name) => {
		const dirItem = path.join(dirObject, name, 'item');
		return fs.existsSync(dirItem) && fs.readdirSync(dirItem, { recursive: true }).some((file) => String(file).endsWith('.yaml') && fs.readFileSync(path.join(dirItem, String(file)), 'utf-8').includes(`type: ${TYPE_WORKBENCH}`));
	}) : undefined;
	if (held) {
		process.stdout.write(`the page has its workbench already: ${held}\n`);
		return;
	}
	fs.mkdirSync(DIR_META, { recursive: true });
	entryWrite('');
	const api = pageApiOpen(reactDoc, DIR_PAGE, dirReactDoc, { packageSearchDirList: [packageLinkEnsure(dirReactDoc)] });
	try {
		const created = await api.request('object-frontend/create', {
			docPageAlias: api.docPageAlias, typeId: TYPE_WORKBENCH, name: 'Workbench',
			description: 'the workbench of page extraction, as the extension Tab Utils shows it: the captures, targets, recipes and extracts of the tab cloud the extension is signed in to',
		});
		entryWrite(created.id);
		process.stdout.write(`made the workbench frontend:${created.id} (its portal frontend:${created.id}/${PORTAL_NAME})\n`);
	} finally {
		api.close();
	}
}

main().catch((error) => {
	process.stderr.write(`${error.message}\n`);
	process.exitCode = 1;
});
