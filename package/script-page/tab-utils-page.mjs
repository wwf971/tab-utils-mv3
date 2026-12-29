// Makes a doc page of Tab Utils: the portal Console for whoever signs in with the user pool of a
// deployment. The page the PRODUCT is made of (product-page.mjs) and the page served while it runs
// against the deployed backend (page-create.mjs, site-dev.mjs) are this one page.
//
//   entry                 the packages tab-utils and remote-service (by their names) and aws-utils; the
//                         portal Console opens the page (PortalDefault)
//   .doc-page/service.yaml   ONE address of a backend: the backend service subsystem of the deployment
//                         (@aws_oa/_doc_page_service), asked as the person signed in, and that the page
//                         relies on the service template "tab-utils". where the cloud runs is nowhere in
//                         the page
//   object Account        the auth provider of the deployment (the user pool)
//   object Cloud          of the type tab-utils.cloud: it keeps nothing, every account that opens the page
//                         has a cloud of its own at the service
//   documents             README.md (what this is, what each place shows), account.md
//
// The values come from the config_gen.yaml the ensure scripts of the backends wrote, in the repository
// of the backends a script is given (--aws-oa; _doc_page_service: where the subsystem is;
// _0_auth_cognito: the auth provider). The page is the same every time: its two objects are made with
// the ids the first run recorded in ../../backend_aws/page-id.yaml, so the address of the portal
// (…?portal=frontend:{cloudId}/console) and what a deployment shows stay.
import fs from 'node:fs';
import path from 'node:path';
import { DIR_PACKAGE, pageApiOpen } from './page-script-util.mjs';

export const FILE_PAGE_ID = path.resolve(DIR_PACKAGE, '..', 'backend_aws', 'page-id.yaml');

const TYPE_CLOUD = 'tab-utils.cloud';
const TYPE_ACCOUNT = 'aws-utils.auth-cognito';
export const PORTAL_NAME = 'console';
const TEMPLATE_NAME = 'tab-utils';
const PACKAGE_NAME = 'tab-utils';
const BACKEND_ID = 'cloud';
const BACKEND_TYPE = 'remote-service.subsystem';
// the packages the page needs that react-doc's package/ folder does not hold, by the name of their
// folder among the packages given (package-link.mjs, or the links of the product)
const PACKAGE_BY_FOLDER = { 'tab-utils': 'tab-utils', 'remote-service': 'remote-service' };

const block = (object, mode) => ['<!--renderComp=ObjectFrontend-->', '```yaml', `object: frontend:${object}`, `mode: ${mode}`, '```'].join('\n');

function genRead(yaml, dirAwsOa, subName, key) {
	const file = path.join(dirAwsOa, subName, 'config_gen.yaml');
	if (!fs.existsSync(file)) throw new Error(`${file} is not there: run the ensure scripts of ${subName} first`);
	const value = (yaml.parse(fs.readFileSync(file, 'utf-8')) ?? {})[key];
	if (!value) throw new Error(`${file} has no ${key}: run the ensure scripts of ${subName} first`);
	return value;
}

// the ids of the objects of a page, kept in ../../backend_aws/page-id.yaml under a key of that page
export function pageIdRead(yaml, key) {
	const held = fs.existsSync(FILE_PAGE_ID) ? yaml.parse(fs.readFileSync(FILE_PAGE_ID, 'utf-8')) ?? {} : {};
	return { accountObjectId: String(held[key]?.accountObjectId ?? ''), cloudObjectId: String(held[key]?.cloudObjectId ?? '') };
}

function pageIdWrite(yaml, key, value) {
	const held = fs.existsSync(FILE_PAGE_ID) ? yaml.parse(fs.readFileSync(FILE_PAGE_ID, 'utf-8')) ?? {} : {};
	const text = [
		'# The ids of the objects of the doc pages of Tab Utils (script-page/tab-utils-page.mjs), written by the',
		'# first page made and used by every page made after: the address of the portal',
		'# (…?portal=frontend:{cloudObjectId}/console), and what a deployment of the product shows, name the',
		'# cloud by its id. No data is filed under them (every account has its cloud at the service, under',
		'# its own user id). Kept in git: an id is no secret.',
		yaml.stringify({ ...held, [key]: value }).trimEnd(),
		'',
	].join('\n');
	fs.writeFileSync(FILE_PAGE_ID, text);
}

// what a page is made with: { subsystemUrl, auth } of the deployment of the backends in dirAwsOa
export function backendOfDeploymentRead(yaml, dirAwsOa) {
	const provider = genRead(yaml, dirAwsOa, '_0_auth_cognito', 'auth_provider');
	const auth = { region: provider.region, userPoolId: provider.userPoolId, clientId: provider.clientId, accountApiUrl: provider.accountApiUrl };
	const missing = Object.entries(auth).filter(([, one]) => !one).map(([key]) => `auth_provider.${key}`);
	if (provider.federated) auth.federated = provider.federated;
	const subsystemUrl = genRead(yaml, dirAwsOa, '_doc_page_service', 'doc_page_service').api_endpoint;
	if (!subsystemUrl) missing.push('doc_page_service.api_endpoint');
	if (missing.length) throw new Error(`missing in the config_gen.yaml of the backends: ${missing.join(', ')}`);
	return { subsystemUrl, auth };
}

// the page made in dirOut.
//   reactDoc, dirReactDoc   reactDocLoad() of the page scripts, and the checkout
//   dirPackageSearch        a folder where the packages are found by their names
//   backend                 { subsystemUrl, auth }
//   pageIdKey               the key of ../../backend_aws/page-id.yaml the ids of this page are kept under
export async function tabUtilsPageCreate({ reactDoc, dirReactDoc, dirOut, dirPackageSearch, backend, pageIdKey, title = 'Tab Utils' }) {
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
	const entryWrite = (cloudId) => fs.writeFileSync(path.join(dirMeta, 'entry.yaml'), [
		'# The doc page Tab Utils (@tab-utils-mv3/package/doc/README.md): what the browser extension Tab Utils',
		'# keeps for an account at its cloud. Made by script-page/tab-utils-page.mjs of the package tab-utils.',
		'docEntry:',
		`  title: ${title}`,
		`  homeDoc: ~${alias}/README.md`,
		'# tab-utils: the cloud and its portal; remote-service: the type of the service backend the page names',
		'# (service.yaml); aws-utils: the auth kind cognito, with the session of its provider',
		'packageList:',
		`  - name: ${PACKAGE_NAME}`,
		'  - name: remote-service',
		'  - name: aws-utils',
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
		...(cloudId ? [
			'# the address of the site opens the portal Console; a link to a document still opens the document',
			'config:',
			`  PortalDefault: frontend:${cloudId}/${PORTAL_NAME}`,
		] : []),
		'',
	].join('\n'));
	const serviceWrite = (providerRef) => fs.writeFileSync(path.join(dirMeta, 'service.yaml'), [
		'# The service backends of this doc page, and the service it relies on',
		'# (@react-doc/main/doc_page_impl_service_dashboard.md#service-backends-of-a-page).',
		'#',
		`# ${BACKEND_ID}: the backend service subsystem of this deployment, asked as the person signed in. it is the one`,
		'# address of a backend this page knows: the tab cloud is asked there, by the name of its template,',
		'# and the subsystem carries the call to whoever provides it.',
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
		'    note: the windows, tabs, tags, bookmark trees and snapshots of the portal Console (the one cloud of the account signed in)',
		'',
	].join('\n'));
	entryWrite('');
	const api = pageApiOpen(reactDoc, dirOut, dirReactDoc, { packageSearchDirList: [dirPackageSearch] });
	let idAccount;
	let idCloud;
	try {
		// an object with the id recorded (the same object again), or a new one
		const objectCreate = async (typeId, name, description, metadata, id) => {
			const created = await api.request('object-frontend/create', { docPageAlias: api.docPageAlias, typeId, name, description, ...(id ? { id } : {}) });
			if (metadata) await api.request('object-frontend/meta/set', { id: created.id, metadata });
			return created.id;
		};
		idAccount = await objectCreate(TYPE_ACCOUNT, 'Account', 'signs people in with the Cognito user pool of this deployment', { auth: backend.auth }, idKept.accountObjectId);
		idCloud = await objectCreate(TYPE_CLOUD, 'Cloud', 'the windows, tabs, tags, bookmark trees and snapshots of the account signed in, at the service this page relies on', null, idKept.cloudObjectId);
	} finally {
		api.close();
	}
	serviceWrite(`frontend:${idAccount}`);
	entryWrite(idCloud);
	if (idAccount !== idKept.accountObjectId || idCloud !== idKept.cloudObjectId) pageIdWrite(yaml, pageIdKey, { accountObjectId: idAccount, cloudObjectId: idCloud });

	fs.writeFileSync(path.join(dirOut, 'README.md'), [
		`# ${title}`,
		'',
		'What the browser extension **Tab Utils** keeps for your account, away from the browser: windows of tabs you sent here (and their trash), tags on tabs, bookmark trees, and snapshots of the whole browser kept as backups. The portal **Console** shows all of it (the switcher at the top left).',
		'',
		block(idAccount, 'session'),
		'',
		'## In the Console',
		'',
		'- **Windows**: each window you kept, in your order, and its tabs. A click on a tab opens it.',
		'- **Trash**: windows and tabs put there; restored, or removed for good.',
		'- **Tags**, **Bookmarks**, **Snapshots**: what each holds; a snapshot is downloaded as the file the extension sent.',
		'- **Search**, at the top: everything but snapshots, found by any part of a title or an address.',
		'',
		'Nothing changes while **View** is chosen at the top; choose **Edit** to rename, move, tag, put in the trash and remove.',
		'',
	].join('\n'));
	fs.writeFileSync(path.join(dirOut, 'account.md'), [
		'# Account',
		'',
		'Who is signed in, the password, the authenticator app. The tab cloud is kept for the account signed in, and for nobody else.',
		'',
		block(idAccount, 'session'),
		'',
	].join('\n'));
	return { idAccount, idCloud, alias };
}
