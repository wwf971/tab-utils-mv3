// Makes the doc page the PRODUCT Page Extract is made of (product_make.py of the deployment service,
// @aws_oa/_doc_page_deploy/product_make.py, runs this as ../backend_aws/product.yaml says, pushes the page
// to a vault as a version, and makes a template and a product of it). What the page is: extract-page.mjs.
// It is made where it is pushed from, then removed: a folder OUTSIDE any git work tree, named by --out.
//
//   cd {react-doc}/main/frontend
//   node --import tsx --import ./src/lib/node-test-register.js {this folder}/product-page.mjs --out DIR --package-dir DIR --aws-oa DIR [--react-doc DIR]
//
//   --out DIR           the folder of the page: empty or not there yet
//   --package-dir DIR   a folder where the packages tab-utils-extract and remote-service are found by their
//                       names (links to them), as the builder finds them
//   --aws-oa DIR        the repository of the backends whose addresses the page names
import path from 'node:path';
import { awsOaDirGet } from '../../package/script-page/page-script-util.mjs';
import { PORTAL_NAME, argMapRead, reactDocDirGet, reactDocLoad } from './extract-script-util.mjs';
import { backendOfDeploymentRead, extractPageCreate } from './extract-page.mjs';

// the ids of the objects of the page, in ../backend_aws/page-id.yaml
const PAGE_ID_KEY = 'productPage';

async function main() {
	const argMap = argMapRead(process.argv.slice(2));
	if (typeof argMap.out !== 'string' || typeof argMap['package-dir'] !== 'string') throw new Error('give --out DIR (the folder of the page) and --package-dir DIR (where the packages are found by their names)');
	const dirReactDoc = reactDocDirGet(argMap);
	const reactDoc = await reactDocLoad(dirReactDoc);
	const made = await extractPageCreate({
		reactDoc, dirReactDoc, dirOut: path.resolve(argMap.out), dirPackageSearch: path.resolve(argMap['package-dir']),
		backend: backendOfDeploymentRead(reactDoc.yaml, awsOaDirGet(argMap)),
		pageIdKey: PAGE_ID_KEY,
	});
	process.stdout.write(`made ${argMap.out}: the account frontend:${made.idAccount}, the workbench frontend:${made.idWorkbench} (portal frontend:${made.idWorkbench}/${PORTAL_NAME})\n`);
}

main().catch((error) => {
	process.stderr.write(`${error.message}\n`);
	process.exitCode = 1;
});
