// What the scripts of script-page/ share: the routes of the asset api of react-doc's development
// server, run in node over the files of one doc page, so the objects and items a script makes are
// made by the code the page uses (the Frontend objects tab, a mode's assetCreate), never by hand.
//
// The scripts that make objects run from react-doc's main/frontend, where tsx (which reads the
// plugin's TypeScript) is installed; the second --import is the loader the plugin's own tests use:
//
//   cd {react-doc}/main/frontend
//   node --import tsx --import ./src/lib/node-test-register.js {this folder}/<script>.mjs …

import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const DIR_SCRIPT = path.dirname(fileURLToPath(import.meta.url));
// the folder of the package
export const DIR_PACKAGE = path.resolve(DIR_SCRIPT, '..');

// react-doc: --react-doc DIR, else REACT_DOC_DIR (launch-dev and product_make.py hand it; nothing here
// knows where a checkout of it lies)
export function reactDocDirGet(argMap) {
	const given = argMap['react-doc'] ?? process.env.REACT_DOC_DIR;
	if (!given) throw new Error('give --react-doc DIR (or REACT_DOC_DIR): the checkout of react-doc the page is made with');
	const dir = path.resolve(given);
	if (!fs.existsSync(path.join(dir, 'main/frontend/plugin/doc-asset-server.ts'))) throw new Error(`${dir} is no checkout of react-doc (give --react-doc DIR)`);
	return dir;
}

// the repository of the backends whose addresses a page names: --aws-oa DIR (product_make.py of its
// deployment service hands it; launch-dev too), never guessed from where this folder lies
export function awsOaDirGet(argMap) {
	if (typeof argMap['aws-oa'] !== 'string') throw new Error('give --aws-oa DIR: the repository of the backends whose addresses the page names');
	const dir = path.resolve(argMap['aws-oa']);
	if (!fs.existsSync(path.join(dir, '_doc_page_service'))) throw new Error(`${dir} is no repository of the backends (it has no _doc_page_service)`);
	return dir;
}

export function argMapRead(argList) {
	const argMap = {};
	for (let index = 0; index < argList.length; index++) {
		const key = argList[index];
		if (!key.startsWith('--')) throw new Error(`an option starts with "--": ${key}`);
		const value = argList[index + 1];
		if (value === undefined || value.startsWith('--')) argMap[key.slice(2)] = true;
		else {
			argMap[key.slice(2)] = value;
			index += 1;
		}
	}
	return argMap;
}

export async function reactDocLoad(dirReactDoc) {
	const dirFrontend = path.join(dirReactDoc, 'main/frontend');
	const importOf = (relPath) => import(pathToFileURL(path.join(dirFrontend, relPath)).href);
	const [{ assetStoreCreate }, { docAssetMiddlewareCreate }, { docAssetConfigLoad, loadConfigDoc }, { objectFrontendConfigOfDocPageListGet }] = await Promise.all([
		importOf('plugin/doc-asset-store.ts'), importOf('plugin/doc-asset-server.ts'), importOf('plugin/doc-source.ts'), importOf('plugin/doc-object-frontend.ts'),
	]);
	const yaml = createRequire(path.join(dirFrontend, 'package.json'))('yaml');
	return { assetStoreCreate, docAssetMiddlewareCreate, docAssetConfigLoad, loadConfigDoc, objectFrontendConfigOfDocPageListGet, yaml, dirFrontend };
}

// one request of the asset api of the development server, answered { code, message, data }
function requestRun(middleware, route, body) {
	return new Promise((resolve) => {
		const req = new EventEmitter();
		req.method = 'POST';
		req.url = `/__doc-asset/${route}`;
		const res = { statusCode: 200, setHeader: () => {}, end: (text) => resolve(JSON.parse(String(text))) };
		middleware(req, res, () => resolve({ code: -1, message: `no route ${route}`, data: null }));
		process.nextTick(() => {
			req.emit('data', Buffer.from(JSON.stringify(body ?? {})));
			req.emit('end');
		});
	});
}

// the asset api over the doc page of dirPage, as `react-doc dev dirPage` would serve it alone, with
// the packages found in react-doc's package/ (aws-utils, cloud-dev-vis, …) and in the folders of
// packageSearchDirList (a page naming a package by its name finds it there).
// answers { request(route, body), docPageAlias, close() }
export function pageApiOpen(reactDoc, dirPage, dirReactDoc, { packageSearchDirList = [] } = {}) {
	const configFile = path.join(dirPage, 'config.page-script.yaml');
	const searchList = [...packageSearchDirList, path.join(dirReactDoc, 'package')];
	fs.writeFileSync(configFile, `docEntry:\n  dir: .\npackageSearchDirList:\n${searchList.map((one) => `  - ${JSON.stringify(one)}\n`).join('')}`);
	const { assetStoreCreate, docAssetMiddlewareCreate, docAssetConfigLoad, loadConfigDoc, objectFrontendConfigOfDocPageListGet } = reactDoc;
	const middleware = docAssetMiddlewareCreate({
		endpoint: '/__doc-asset',
		storeGet: () => assetStoreCreate(docAssetConfigLoad(configFile)),
		rootAbsPathByPathGet: () => new Map(),
		usageScan: () => [],
		objectFrontendConfigGet: () => {
			const configDoc = loadConfigDoc(configFile);
			const assetConfig = docAssetConfigLoad(configFile);
			const assetFolderByAlias = new Map(assetConfig.docPageList.map((docPage) => [docPage.alias, docPage.folderDefault]));
			return objectFrontendConfigOfDocPageListGet(configDoc.docEntry.docPageList, dirPage, assetFolderByAlias, configDoc.typeDeclared.typeList, assetConfig.storage);
		},
	});
	const docPageAlias = loadConfigDoc(configFile).docEntry.docPageList[0].alias;
	return {
		docPageAlias,
		request: async (route, body) => {
			const result = await requestRun(middleware, route, body);
			if (result.code !== 0) throw new Error(`${route}: ${result.message}`);
			return result.data;
		},
		close: () => fs.rmSync(configFile, { force: true }),
	};
}
