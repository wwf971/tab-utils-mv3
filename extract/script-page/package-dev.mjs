// Serves the package alone, as a doc page (launch-dev tab-utils-extract): its documents, and its portal
// Page Extract working the backend service subsystem of THIS machine (launch-dev tab-utils-extract-local:
// local_serve.py --seed --assistant of ../../backend_aws, which the page names in .doc-page/service.yaml).
// The packages it names by their names are given as a folder of links (package-link.mjs).
//
//   node script-page/package-dev.mjs [--port N] [--host] [--react-doc DIR]
import { spawn } from 'node:child_process';
import path from 'node:path';
import { DIR_PACKAGE, argMapRead, reactDocDirGet } from './extract-script-util.mjs';
import { packageLinkEnsure } from './package-link.mjs';

const PORT_DEFAULT = 45267;

const argMap = argMapRead(process.argv.slice(2));
const dirReactDoc = reactDocDirGet(argMap);
const dirLink = packageLinkEnsure(dirReactDoc);
const server = spawn(process.execPath, [
	path.join(dirReactDoc, 'main/frontend/cli/doc-cli.js'), 'dev', DIR_PACKAGE, '--port', String(argMap.port ?? PORT_DEFAULT),
	'--package-dir', dirLink, ...(argMap.host ? ['--host'] : []),
], { stdio: 'inherit' });
// Ctrl+C reaches the server too (one process group): this one waits for it to stop
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => server.kill(signal));
server.on('exit', (code, signal) => process.exit(code ?? (signal ? 0 : 1)));
