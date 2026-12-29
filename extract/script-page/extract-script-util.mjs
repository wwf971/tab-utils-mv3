// What the scripts of this folder share. The routes of the asset api of react-doc's development
// server run in node, the options of a script and where react-doc lies are the console package's
// (../../package/script-page/page-script-util.mjs: the same repository); here: the folder of THIS package.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export { argMapRead, pageApiOpen, reactDocDirGet, reactDocLoad } from '../../package/script-page/page-script-util.mjs';

export const DIR_SCRIPT = path.dirname(fileURLToPath(import.meta.url));
// the folder of the package
export const DIR_PACKAGE = path.resolve(DIR_SCRIPT, '..');
export const PACKAGE_NAME = 'tab-utils-extract';
export const TYPE_WORKBENCH = 'tab-utils-extract.workbench';
export const PORTAL_NAME = 'extract';
