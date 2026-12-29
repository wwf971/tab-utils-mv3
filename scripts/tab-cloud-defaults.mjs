// What a build knows of the cloud it is made for: the address of the backend service subsystem the
// tab cloud is registered at, from backend_aws/config_gen.yaml (written by its ensure_architect.py;
// git-ignored). Read by every build that holds the cloud's client: the popup
// (popup/vite.config.ts) and the background part of a plugin (plugin/*/build.mjs). Not a
// credential: who signs in there is asked of the subsystem itself (GET /status), and the reader may
// set another address in the settings of the cloud (Common tab).

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function yamlSectionValueRead(yamlText, sectionName, valueName) {
  const lineList = yamlText.split(/\r?\n/)
  const sectionStart = lineList.findIndex((line) => line === `${sectionName}:`)
  if (sectionStart < 0) return ''
  for (let index = sectionStart + 1; index < lineList.length; index += 1) {
    const line = lineList[index]
    if (line && !line.startsWith(' ')) break
    const match = line.match(new RegExp(`^  ${valueName}:\\s*(.*)$`))
    if (match) return match[1].trim()
  }
  return ''
}

// -> { endpointUrl }
export function tabCloudDefaultsLoad() {
  const configGenPath = path.join(projectDir, 'backend_aws/config_gen.yaml')
  if (!existsSync(configGenPath)) return { endpointUrl: '' }
  return { endpointUrl: yamlSectionValueRead(readFileSync(configGenPath, 'utf8'), 'tab_utils', 'subsystem_api_endpoint') }
}
