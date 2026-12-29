// Makes the doc page the PRODUCT Tab Utils is made of (product_make.py of the deployment service,
// @aws_oa/_doc_page_deploy/product_make.py, runs this as ../../backend_aws/product.yaml says, pushes the page to a
// vault as a version, and makes a template and a product of it). What the page is: tab-utils-page.mjs.
// It is made where it is pushed from, then removed: a folder OUTSIDE any git work tree (react-doc remote
// push sends what git would track), named by --out.
//
//   cd {react-doc}/main/frontend
//   node --import tsx --import ./src/lib/node-test-register.js {this folder}/product-page.mjs --out DIR --package-dir DIR --aws-oa DIR [--react-doc DIR]
//
//   --out DIR           the folder of the page: empty or not there yet
//   --package-dir DIR   a folder where the packages tab-utils and remote-service are found by their names
//                       (links to them), as the builder finds them
//   --aws-oa DIR        the repository of the backends whose addresses the page names
import path from 'node:path';
import { argMapRead, awsOaDirGet, reactDocDirGet, reactDocLoad } from './page-script-util.mjs';
import { PORTAL_NAME, backendOfDeploymentRead, tabUtilsPageCreate } from './tab-utils-page.mjs';

// the ids of the objects of the page, in ../../backend_aws/page-id.yaml
const PAGE_ID_KEY = 'productPage';

async function main() {
	const argMap = argMapRead(process.argv.slice(2));
	if (typeof argMap.out !== 'string' || typeof argMap['package-dir'] !== 'string') throw new Error('give --out DIR (the folder of the page) and --package-dir DIR (where the packages are found by their names)');
	const dirReactDoc = reactDocDirGet(argMap);
	const reactDoc = await reactDocLoad(dirReactDoc);
	const made = await tabUtilsPageCreate({
		reactDoc, dirReactDoc, dirOut: path.resolve(argMap.out), dirPackageSearch: path.resolve(argMap['package-dir']),
		backend: backendOfDeploymentRead(reactDoc.yaml, awsOaDirGet(argMap)),
		pageIdKey: PAGE_ID_KEY,
	});
	process.stdout.write(`made ${argMap.out}: the account frontend:${made.idAccount}, the cloud frontend:${made.idCloud} (portal frontend:${made.idCloud}/${PORTAL_NAME})\n`);
}

main().catch((error) => {
	process.stderr.write(`${error.message}\n`);
	process.exitCode = 1;
});
