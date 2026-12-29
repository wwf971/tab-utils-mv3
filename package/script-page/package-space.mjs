// Makes the object the package's own doc page shows its portal of (launch-dev tab-utils): one Cloud of
// the type tab-utils.cloud in .doc-page/object-frontend/, made by the asset api of react-doc as the page
// would make it. Run once; a page that has one already is left as it is.
//
//   cd {react-doc}/main/frontend
//   node --import tsx --import ./src/lib/node-test-register.js {this folder}/package-space.mjs [--react-doc DIR]
import fs from 'node:fs';
import path from 'node:path';
import { DIR_PACKAGE, argMapRead, pageApiOpen, reactDocDirGet, reactDocLoad } from './page-script-util.mjs';
import { packageLinkEnsure } from './package-link.mjs';

const TYPE_CLOUD = 'tab-utils.cloud';

async function main() {
	const dirReactDoc = reactDocDirGet(argMapRead(process.argv.slice(2)));
	const reactDoc = await reactDocLoad(dirReactDoc);
	const dirObject = path.join(DIR_PACKAGE, '.doc-page', 'object-frontend');
	const held = fs.existsSync(dirObject) ? fs.readdirSync(dirObject).find((name) => {
		const dirItem = path.join(dirObject, name, 'item');
		// the type is written in the version of the object's entry item
		return fs.existsSync(dirItem) && fs.readdirSync(dirItem, { recursive: true }).some((file) => String(file).endsWith('.yaml') && fs.readFileSync(path.join(dirItem, String(file)), 'utf-8').includes(`type: ${TYPE_CLOUD}`));
	}) : undefined;
	if (held) {
		process.stdout.write(`the page has its cloud already: ${held}\n`);
		return;
	}
	const api = pageApiOpen(reactDoc, DIR_PACKAGE, dirReactDoc, { packageSearchDirList: [packageLinkEnsure(dirReactDoc)] });
	try {
		const created = await api.request('object-frontend/create', {
			docPageAlias: api.docPageAlias, typeId: TYPE_CLOUD, name: 'Cloud of this machine',
			description: 'the windows, tabs, tags, bookmark trees and snapshots of the backend service subsystem of this machine (launch-dev tab-utils-local)',
		});
		process.stdout.write(`made the cloud frontend:${created.id} (its portal frontend:${created.id}/console)\n`);
	} finally {
		api.close();
	}
}

main().catch((error) => {
	process.stderr.write(`${error.message}\n`);
	process.exitCode = 1;
});
