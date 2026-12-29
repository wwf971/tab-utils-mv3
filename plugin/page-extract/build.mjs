// The build of the Page Extract plugin, written to build/ (git-ignored), where the manifest and
// background.js name it. The popup part is built with the popup (popup/vite.config.ts).
//
//   node build.mjs           (pnpm build:plugin at the project root)
//
//   build/background.js      the background part
//   build/page/              the page of the plugin: the workbench of /extract as a doc page of
//                            react-doc (page/), built into static files and opened as a page of
//                            the extension (build/page/index.html?portal=extract)
//   build/build-info.json    what was built
//
// THE PAGE IS BUILT WITH react-doc, which this repository does not hold: it is found by
// REACT_DOC_DIR, else by tab_utils.react_doc_dir of backend_aws/config.0.yaml (where this desk says
// it lies). Without it the background part alone is built, and the plugin says its page is missing.
//
//   BUILD_EXTRACT_PAGE=false   the page is not built again: the one of the build before is kept
//                              (a build of the page takes a minute or two)

import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { cp, mkdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { tabCloudDefaultsLoad } from '../../scripts/tab-cloud-defaults.mjs'

const pluginDir = path.dirname(fileURLToPath(import.meta.url))
const projectDir = path.resolve(pluginDir, '../..')
const buildDir = path.join(pluginDir, 'build')
const pageDir = path.join(pluginDir, 'page')
const pageBuildDir = path.join(buildDir, 'page')
const isPageBuilt = process.env.BUILD_EXTRACT_PAGE !== 'false'

// where react-doc lies on this desk: the environment, then the pointer the backend's scripts use
function reactDocDirFind() {
  const candidateList = [process.env.REACT_DOC_DIR]
  const configPath = path.join(projectDir, 'backend_aws', 'config.0.yaml')
  if (existsSync(configPath)) {
    const found = readFileSync(configPath, 'utf8').match(/^\s*react_doc_dir:\s*["']?([^"'\s#]+)/m)
    if (found) candidateList.push(path.resolve(projectDir, 'backend_aws', found[1]))
  }
  return candidateList.filter(Boolean).map((one) => path.resolve(one)).find((one) => existsSync(path.join(one, 'main/frontend/cli/doc-cli.js'))) ?? ''
}

// the page kept from the build before, while the rest is built again
const pageKeptDir = !isPageBuilt && existsSync(path.join(pageBuildDir, 'index.html')) ? path.join(os.tmpdir(), `page-extract-page-${process.pid}`) : ''
if (pageKeptDir) await cp(pageBuildDir, pageKeptDir, { recursive: true })
await rm(buildDir, { recursive: true, force: true })
await mkdir(buildDir, { recursive: true })

await build({
  bundle: true,
  format: 'iife',
  target: ['chrome110', 'firefox128'],
  legalComments: 'none',
  logLevel: 'warning',
  minify: process.env.BUILD_PLUGIN_MINIFY !== 'false',
  entryPoints: [path.join(pluginDir, 'background/index.ts')],
  outfile: path.join(buildDir, 'background.js'),
  // the address of the cloud the build was made for, as the popup has it (RemoteBuildConfig.ts)
  define: { __TAB_CLOUD_DEFAULTS__: JSON.stringify(tabCloudDefaultsLoad()) }
})

let pageSays = ''
if (pageKeptDir) {
  await cp(pageKeptDir, pageBuildDir, { recursive: true })
  await rm(pageKeptDir, { recursive: true, force: true })
  pageSays = 'kept from the build before'
} else if (!isPageBuilt) {
  pageSays = 'not built (BUILD_EXTRACT_PAGE=false, and no page of a build before)'
} else {
  const reactDocDir = reactDocDirFind()
  if (!reactDocDir) {
    pageSays = 'NOT BUILT: react-doc was not found (set REACT_DOC_DIR, or tab_utils.react_doc_dir of backend_aws/config.0.yaml)'
  } else {
    // the packages the page names, found by their names: links in a folder of the package of /extract
    const { packageLinkEnsure } = await import('../../extract/script-page/package-link.mjs')
    const linkDir = packageLinkEnsure(reactDocDir)
    const frontendDir = path.join(reactDocDir, 'main/frontend')
    const built = spawnSync(process.execPath, [path.join(frontendDir, 'cli/doc-cli.js'), 'build', pageDir, '--out', pageBuildDir, '--package-dir', linkDir], {
      cwd: frontendDir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024
    })
    if (built.status !== 0 || !existsSync(path.join(pageBuildDir, 'index.html'))) {
      console.error((built.stdout ?? '').split('\n').slice(-30).join('\n'))
      console.error((built.stderr ?? '').split('\n').slice(-30).join('\n'))
      throw new Error(`the page of Page Extract was not built (react-doc build ended with ${built.status})`)
    }
    pageSays = `built with react-doc of ${reactDocDir}`
  }
}

await writeFile(path.join(buildDir, 'build-info.json'), `${JSON.stringify({
  plugin: 'page-extract',
  isPageThere: existsSync(path.join(pageBuildDir, 'index.html')),
  page: pageSays
}, null, 2)}\n`)

console.log(`page-extract built: background.js; its page ${pageSays}`)
