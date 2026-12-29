import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const browserName = process.argv[2]
if (!['chrome', 'firefox'].includes(browserName)) {
  throw new Error('Browser name must be chrome or firefox')
}

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const projectDir = path.resolve(scriptDir, '..')
// BUILD_VARIANT=name: a package beside the usual one (.extension-build/{browser}-{name}), with no
// archive written: a package made for a test never replaces the one that is installed
const buildVariant = (process.env.BUILD_VARIANT ?? '').trim()
const buildDir = path.join(projectDir, '.extension-build', buildVariant ? `${browserName}-${buildVariant}` : browserName)
const archivePath = path.join(
  projectDir,
  browserName === 'chrome' ? 'tab-utils-chrome.zip' : 'tab-utils.xpi'
)
const isStorageUnlimited = process.env.BUILD_IS_SNAPSHOT_STORAGE_UNLIMITED !== 'false'
// Plugins (refer to /doc/plugin.md): each built plugin of plugin/ goes into the package with what
// its build wrote (plugin/{id}/build/).
//   BUILD_PLUGIN_EXCLUDE=page-capture          a package without the plugins named (comma separated)
//   BUILD_CAPTURE_ENGINE_BUNDLED=false         the Page Capture plugin without its bundled engine
//                                              (single-file-core, AGPL): captures are then asked of
//                                              the installed SingleFile extension alone
//   BUILD_PLUGIN_PERMISSION_REQUIRED=true      what the plugins need is granted with the extension
//                                              (no question when one is turned on): for a browser
//                                              driven by a test, which cannot answer the question
const pluginIdExcludeList = (process.env.BUILD_PLUGIN_EXCLUDE ?? '').split(',').map((one) => one.trim()).filter(Boolean)
const isCaptureEngineBundled = process.env.BUILD_CAPTURE_ENGINE_BUNDLED !== 'false'
const isPluginPermissionRequired = process.env.BUILD_PLUGIN_PERMISSION_REQUIRED === 'true'

await rm(buildDir, { recursive: true, force: true })
await mkdir(buildDir, { recursive: true })

const manifest = JSON.parse(await readFile(path.join(projectDir, 'manifest.json'), 'utf8'))
if (browserName === 'firefox') {
  delete manifest.background.service_worker
} else {
  delete manifest.background.scripts
  delete manifest.browser_specific_settings
}
if (isStorageUnlimited && !manifest.permissions.includes('unlimitedStorage')) {
  manifest.permissions.push('unlimitedStorage')
}
if (!isStorageUnlimited) {
  manifest.permissions = manifest.permissions.filter(
    (permission) => permission !== 'unlimitedStorage'
  )
}

// the plugins of the package: those built, but the ones left out
const pluginDir = path.join(projectDir, 'plugin')
const pluginIdList = []
for (const pluginId of await readdir(pluginDir).catch(() => [])) {
  const isBuilt = await stat(path.join(pluginDir, pluginId, 'build')).then((found) => found.isDirectory(), () => false)
  if (isBuilt && !pluginIdExcludeList.includes(pluginId)) pluginIdList.push(pluginId)
}
// a background script of a plugin that is not in the package is not named by its manifest
if (manifest.background.scripts) {
  manifest.background.scripts = manifest.background.scripts.filter((scriptPath) => {
    const match = scriptPath.match(/^plugin\/([^/]+)\//)
    return !match || pluginIdList.includes(match[1])
  })
}
if (pluginIdList.length === 0) {
  delete manifest.optional_permissions
  delete manifest.optional_host_permissions
}
if (isPluginPermissionRequired) {
  manifest.permissions.push(...(manifest.optional_permissions ?? []))
  manifest.host_permissions = [...(manifest.host_permissions ?? []), ...(manifest.optional_host_permissions ?? [])]
  delete manifest.optional_permissions
  delete manifest.optional_host_permissions
}
await writeFile(
  path.join(buildDir, 'manifest.json'),
  `${JSON.stringify(manifest, null, 2)}\n`
)

for (const itemName of ['background.js', 'background', 'icon']) {
  await cp(
    path.join(projectDir, itemName),
    path.join(buildDir, itemName),
    { recursive: true }
  )
}
for (const pluginId of pluginIdList) {
  await cp(
    path.join(pluginDir, pluginId, 'build'),
    path.join(buildDir, 'plugin', pluginId, 'build'),
    { recursive: true }
  )
}
if (pluginIdList.includes('page-capture') && !isCaptureEngineBundled) {
  await rm(path.join(buildDir, 'plugin', 'page-capture', 'build', 'engine-single-file-core'), { recursive: true, force: true })
}
await mkdir(path.join(buildDir, 'popup'), { recursive: true })
await cp(
  path.join(projectDir, 'popup', 'build'),
  path.join(buildDir, 'popup', 'build'),
  { recursive: true }
)

if (buildVariant) {
  console.log(`packaged without an archive: ${buildDir}`)
  process.exit(0)
}

await rm(archivePath, { force: true })
const zipResult = spawnSync('zip', ['-r', archivePath, '.'], {
  cwd: buildDir,
  stdio: 'inherit'
})
if (zipResult.status !== 0) {
  throw new Error(`Archive creation failed with code ${zipResult.status}`)
}
