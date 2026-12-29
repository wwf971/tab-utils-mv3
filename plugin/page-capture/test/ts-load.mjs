// A TypeScript module of the plugin loaded into a test: bundled in memory (esbuild, the plugin's own
// bundler) and imported. No file is written.
import { build } from 'esbuild'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const pluginDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export async function tsLoad(pathInPlugin) {
  const result = await build({
    entryPoints: [path.join(pluginDir, pathInPlugin)],
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    write: false,
    logLevel: 'silent',
    define: { __TAB_CLOUD_DEFAULTS__: '{"endpointUrl":""}' }
  })
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`)
}
