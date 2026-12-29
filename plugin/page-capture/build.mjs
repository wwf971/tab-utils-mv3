// The build of the Page Capture plugin: its background part and the bundles of its engine, written
// to build/ (git-ignored), where the manifest, background.js and the engine's background part
// name them. The popup part is built with the popup (popup/vite.config.ts).
//
//   node build.mjs           (pnpm build:plugin at the project root)
//
//   build/background.js                               the background part (no engine code in it)
//   build/engine-single-file-core/content-main.js     the engine, for the top frame of a page
//   build/engine-single-file-core/content-frames.js   its frame part, for every frame
//   build/engine-single-file-core/content-hooks.js    its hooks, for the page's own world
//   build/page-whole/content-whole.js                 makes a page whole before an engine reads it
//   build/build-info.json                             what was built: the engines and their versions
//
// THE ENGINE IS single-file-core, AT THE EXACT VERSION package.json SAYS (pnpm-lock.yaml holds its
// checksum). It is installed by `pnpm install --ignore-workspace` in this folder (the root script
// plugin:install), never copied into the repository. Updating it: /doc/page_capture_engine.md.

import { build } from 'esbuild'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { tabCloudDefaultsLoad } from '../../scripts/tab-cloud-defaults.mjs'

const pluginDir = path.dirname(fileURLToPath(import.meta.url))
const buildDir = path.join(pluginDir, 'build')
const engineDir = path.join(buildDir, 'engine-single-file-core')
const require = createRequire(import.meta.url)

function engineVersionRead() {
  try {
    const enginePackagePath = require.resolve('single-file-core/package.json')
    return JSON.parse(require('node:fs').readFileSync(enginePackagePath, 'utf8')).version
  } catch {
    return ''
  }
}

const packageJson = JSON.parse(await readFile(path.join(pluginDir, 'package.json'), 'utf8'))
const versionPinned = packageJson.devDependencies['single-file-core']
const versionFound = engineVersionRead()
if (!versionFound) {
  throw new Error('single-file-core is not installed: run `pnpm install --ignore-workspace` in plugin/page-capture (pnpm plugin:install at the project root)')
}
if (versionFound !== versionPinned) {
  throw new Error(`single-file-core ${versionFound} is installed, package.json pins ${versionPinned}: run pnpm plugin:install`)
}

await rm(buildDir, { recursive: true, force: true })
await mkdir(engineDir, { recursive: true })

const common = {
  bundle: true,
  format: 'iife',
  target: ['chrome110', 'firefox128'],
  legalComments: 'none',
  logLevel: 'warning',
  minify: process.env.BUILD_PLUGIN_MINIFY !== 'false'
}

// what the engine's license asks of a file that holds it: its notice, and where its source is
const engineBanner = `/*
 * This file contains single-file-core ${versionFound}, the engine of SingleFile.
 * Copyright 2010-2026 Gildas Lormeau. Licensed under the GNU Affero General Public License,
 * version 3 or (at your option) any later version: https://www.gnu.org/licenses/agpl-3.0.html
 * Source: https://github.com/gildas-lormeau/single-file-core (npm: single-file-core@${versionFound})
 */`

await build({
  ...common,
  entryPoints: [path.join(pluginDir, 'background/index.ts')],
  outfile: path.join(buildDir, 'background.js'),
  // the address of the cloud the build was made for, as the popup has it (RemoteBuildConfig.ts)
  define: { __TAB_CLOUD_DEFAULTS__: JSON.stringify(tabCloudDefaultsLoad()) }
})

// the step before an engine, for the top frame of a page: nothing of an engine is in it
await build({
  ...common,
  entryPoints: [path.join(pluginDir, 'content/page-whole/content-whole.ts')],
  outfile: path.join(buildDir, 'page-whole/content-whole.js')
})

for (const name of ['content-main', 'content-frames', 'content-hooks']) {
  await build({
    ...common,
    entryPoints: [path.join(pluginDir, `content/single-file-core/${name}.ts`)],
    outfile: path.join(engineDir, `${name}.js`),
    banner: { js: engineBanner },
    // the notices of the engine's own files stay, gathered at the end of the bundle
    legalComments: 'eof',
    // the hooks wrap functions of the page itself: they are left as the engine wrote them
    minify: name === 'content-hooks' ? false : common.minify
  })
}

await writeFile(path.join(buildDir, 'build-info.json'), `${JSON.stringify({
  plugin: 'page-capture',
  engineList: [{ id: 'single-file-core', version: versionFound, license: 'AGPL-3.0-or-later' }]
}, null, 2)}\n`)

console.log(`page-capture built: background.js, the engine single-file-core ${versionFound}`)
