// Makes the doc page of Page Extract: the portal Page Extract for whoever signs in with the user pool
// of a deployment. The page the PRODUCT is made of (product-page.mjs) and the page served while it runs
// against the deployed backend (page-create.mjs, site-dev.mjs) are this one page.
//
//   entry                 the packages tab-utils-extract and remote-service (by their names), aws-utils and
//                         ai-utils; the portal Page Extract opens the page (PortalDefault)
//   .doc-page/service.yaml   ONE address of a backend: the backend service subsystem of the deployment
//                         (@aws_oa/_doc_page_service), asked as the person signed in, and that the page
//                         relies on the service template "tab-utils" (the tab cloud: captures, targets,
//                         recipes, extracts) and, not required, on "conversation" (what the assistant asks
//                         a model through, its conversations kept there). where they run is nowhere in the page
//   object Account        the auth provider of the deployment (the user pool)
//   object Workbench      of the type tab-utils-extract.workbench: it keeps nothing, every account that
//                         opens the page works on its own cloud at the service
//   documents             README.md (what this is, what each place shows), account.md
//
// The values come from the config_gen.yaml the ensure scripts of the backends wrote, in the repository
// of the backends a script is given (--aws-oa), read as the page of the console reads them
// (../../package/script-page/tab-utils-page.mjs: backendOfDeploymentRead). The page is the same every
// time: its two objects are made with the ids the first run recorded in ../backend_aws/page-id.yaml, so
// the address of the portal (…?portal=frontend:{workbenchId}/extract) and what a deployment shows stay.
import fs from 'node:fs';
import path from 'node:path';
import { DIR_PACKAGE, PACKAGE_NAME, PORTAL_NAME, TYPE_WORKBENCH, pageApiOpen } from './extract-script-util.mjs';

export { backendOfDeploymentRead } from '../../package/script-page/tab-utils-page.mjs';

export const FILE_PAGE_ID = path.resolve(DIR_PACKAGE, 'backend_aws', 'page-id.yaml');

const TYPE_ACCOUNT = 'aws-utils.auth-cognito';
const TEMPLATE_NAME = 'tab-utils';
const TEMPLATE_CONVERSATION = 'conversation';
const BACKEND_ID = 'cloud';
const BACKEND_TYPE = 'remote-service.subsystem';
// the packages the page needs that react-doc's package/ folder does not hold, by the name of their
// folder among the packages given (package-link.mjs, or the links of the product)
const PACKAGE_BY_FOLDER = { [PACKAGE_NAME]: PACKAGE_NAME, 'remote-service': 'remote-service' };

const block = (object, mode) => ['<!--renderComp=ObjectFrontend-->', '```yaml', `object: frontend:${object}`, `mode: ${mode}`, '```'].join('\n');

// the ids of the objects of a page, kept in ../backend_aws/page-id.yaml under a key of that page
export function pageIdRead(yaml, key) {
	const held = fs.existsSync(FILE_PAGE_ID) ? yaml.parse(fs.readFileSync(FILE_PAGE_ID, 'utf-8')) ?? {} : {};
	return { accountObjectId: String(held[key]?.accountObjectId ?? ''), workbenchObjectId: String(held[key]?.workbenchObjectId ?? '') };
}

function pageIdWrite(yaml, key, value) {
	const held = fs.existsSync(FILE_PAGE_ID) ? yaml.parse(fs.readFileSync(FILE_PAGE_ID, 'utf-8')) ?? {} : {};
	const text = [
		'# The ids of the objects of the doc pages of Page Extract (script-page/extract-page.mjs), written by the',
		'# first page made and used by every page made after: the address of the portal',
		'# (…?portal=frontend:{workbenchObjectId}/extract), and what a deployment of the product shows, name the',
		'# workbench by its id. No data is filed under them (every account works on its own cloud at the',
		'# service, under its own user id). Kept in git: an id is no secret.',
		yaml.stringify({ ...held, [key]: value }).trimEnd(),
		'',
	].join('\n');
	fs.mkdirSync(path.dirname(FILE_PAGE_ID), { recursive: true });
	fs.writeFileSync(FILE_PAGE_ID, text);
}

// the page made in dirOut.
//   reactDoc, dirReactDoc   reactDocLoad() of the page scripts, and the checkout
//   dirPackageSearch        a folder where the packages are found by their names
//   backend                 { subsystemUrl, auth }
//   pageIdKey               the key of ../backend_aws/page-id.yaml the ids of this page are kept under
export async function extractPageCreate({ reactDoc, dirReactDoc, dirOut, dirPackageSearch, backend, pageIdKey, title = 'Page Extract' }) {
	const { yaml } = reactDoc;
	const dirMeta = path.join(dirOut, '.doc-page');
	if (fs.existsSync(dirMeta)) throw new Error(`${dirOut} holds a doc page already: name another folder, or remove it first`);
	for (const [folder, name] of Object.entries(PACKAGE_BY_FOLDER)) {
		const file = path.join(dirPackageSearch, folder, 'doc-package.yaml');
		if (!fs.existsSync(file) || yaml.parse(fs.readFileSync(file, 'utf-8'))?.name !== name) throw new Error(`${dirPackageSearch}: no package ${name} in it (as the folder ${folder})`);
	}
	const idKept = pageIdRead(yaml, pageIdKey);
	const alias = path.basename(dirOut).replace(/[^a-z0-9-]/gi, '-').toLowerCase();

	fs.mkdirSync(dirMeta, { recursive: true });
	const entryWrite = (workbenchId) => fs.writeFileSync(path.join(dirMeta, 'entry.yaml'), [
		'# The doc page Page Extract (@tab-utils-mv3/extract/doc/README.md): the captures the browser extension',
		'# Tab Utils keeps for an account, turned into their content. Made by script-page/extract-page.mjs of the',
		'# package tab-utils-extract.',
		'docEntry:',
		`  title: ${title}`,
		`  homeDoc: ~${alias}/README.md`,
		'# tab-utils-extract: page extraction and its portal (ai-utils: its assistant); remote-service: the type of',
		'# the service backend the page names (service.yaml); aws-utils: the auth kind cognito, with the session',
		'# of its provider',
		'packageList:',
		`  - name: ${PACKAGE_NAME}`,
		'  - name: remote-service',
		'  - name: aws-utils',
		'  - name: ai-utils',
		'source:',
		'  - action: addFolder',
		`    alias: ${alias}`,
		'    path: ..',
		'    collect: recursive',
		'sidePanelById:',
		'  main:',
		'    tree:',
		`      - doc: ~${alias}/README.md`,
		`        text: ${title}`,
		`      - doc: ~${alias}/account.md`,
		'        text: Account',
		...(workbenchId ? [
			'# the address of the site opens the portal Page Extract; a link to a document still opens the document',
			'config:',
			`  PortalDefault: frontend:${workbenchId}/${PORTAL_NAME}`,
		] : []),
		'',
	].join('\n'));
	const serviceWrite = (providerRef) => fs.writeFileSync(path.join(dirMeta, 'service.yaml'), [
		'# The service backends of this doc page, and the services it relies on',
		'# (@react-doc/main/doc_page_impl_service_dashboard.md#service-backends-of-a-page).',
		'#',
		`# ${BACKEND_ID}: the backend service subsystem of this deployment, asked as the person signed in. it is the one`,
		'# address of a backend this page knows: the tab cloud and the conversation service are asked there, each by',
		'# the name of its template, and the subsystem carries the call to whoever provides it.',
		'backendList:',
		`  - id: ${BACKEND_ID}`,
		`    type: ${BACKEND_TYPE}`,
		'    label: Cloud',
		`    config: { url: ${JSON.stringify(backend.subsystemUrl)} }`,
		`    auth: { provider: ${JSON.stringify(providerRef)} }`,
		'requireList:',
		`  - template: ${TEMPLATE_NAME}`,
		`    backend: ${BACKEND_ID}`,
		'    isRequired: true',
		'    note: the captures, targets, recipes and extracts of the portal Page Extract (the one cloud of the account signed in)',
		"  # not required: the page opens without it; the assistant then asks a model from the page, with a key of the person's own",
		`  - template: ${TEMPLATE_CONVERSATION}`,
		`    backend: ${BACKEND_ID}`,
		'    isRequired: false',
		`    note: the model the assistant of the workbench asks, and its conversations, kept for the account signed in (filed under the app ${PACKAGE_NAME})`,
		'',
	].join('\n'));
	entryWrite('');
	const api = pageApiOpen(reactDoc, dirOut, dirReactDoc, { packageSearchDirList: [dirPackageSearch] });
	let idAccount;
	let idWorkbench;
	try {
		// an object with the id recorded (the same object again), or a new one
		const objectCreate = async (typeId, name, description, metadata, id) => {
			const created = await api.request('object-frontend/create', { docPageAlias: api.docPageAlias, typeId, name, description, ...(id ? { id } : {}) });
			if (metadata) await api.request('object-frontend/meta/set', { id: created.id, metadata });
			return created.id;
		};
		idAccount = await objectCreate(TYPE_ACCOUNT, 'Account', 'signs people in with the Cognito user pool of this deployment', { auth: backend.auth }, idKept.accountObjectId);
		idWorkbench = await objectCreate(TYPE_WORKBENCH, 'Workbench', 'the captures of the account signed in turned into their content: targets, recipes and extracts, at the service this page relies on', null, idKept.workbenchObjectId);
	} finally {
		api.close();
	}
	serviceWrite(`frontend:${idAccount}`);
	entryWrite(idWorkbench);
	if (idAccount !== idKept.accountObjectId || idWorkbench !== idKept.workbenchObjectId) pageIdWrite(yaml, pageIdKey, { accountObjectId: idAccount, workbenchObjectId: idWorkbench });

	fs.writeFileSync(path.join(dirOut, 'README.md'), [
		`# ${title}`,
		'',
		'The pages the browser extension **Tab Utils** captured for your account, turned into their content: a chat page as its messages, written as Markdown or MDX. The portal **Page Extract** is where that is done.',
		'',
		block(idAccount, 'session'),
		'',
		'## In Page Extract',
		'',
		'- **Captures**: the pages kept as they were, sent by the extension (Page Capture, to the tab cloud) or added here as a file. One opened is where recipes are run on it.',
		'- **Targets**: the kinds of pages (the chats of a site), each with its **recipes**: how the content of such a page is found, as data. A recipe is a draft while it is tuned, and proven once a run of it passed its check on a capture.',
		'- **Extracts**: what was found and kept: a chat as its messages, written as a file in the form you choose.',
		'- **Assistant**, at the top right: it reads the page that is open in parts, tries recipes, and writes and tunes them. It asks a language model through the service of this site, or from this page with a key of your own; what you type and what it reads of a page go to that model.',
		'',
		'Nothing changes while **View** is chosen at the top; choose **Edit** to add a page, make and change targets and recipes, keep and remove.',
		'',
	].join('\n'));
	fs.writeFileSync(path.join(dirOut, 'account.md'), [
		'# Account',
		'',
		'Who is signed in, the password, the authenticator app. Captures, recipes and extracts are kept for the account signed in, and for nobody else.',
		'',
		block(idAccount, 'session'),
		'',
	].join('\n'));
	return { idAccount, idWorkbench, alias };
}
