// The Page Capture plugin, background part: START READING HERE. It registers the plugin at the
// plugin host (/background/plugin-host.js, /doc/plugin.md) and answers the calls of the popup part.
//
//   a capture   = a page as it was at one time, as one file (shared/CaptureType.ts: CaptureInfo)
//   an engine   = what turns the page of a tab into that file         (engine/CaptureEngine.ts)
//   a destination = where a capture is sent                           (destination/Destination.ts)
//   a job       = one tab captured and sent, in the background        (CaptureJobRunner.ts)
//
// The three know nothing of each other: a job hands the tab to the engine the config names, and the
// capture to each destination asked. The design: /doc/page_capture.md.

import {
  CHANGE,
  KIND_HTTP,
  METHOD,
  PLUGIN_ID,
  type CaptureConfig,
  type CaptureInfo,
  type CapturePluginState,
  type CaptureStartParams,
  type Destination,
  type PluginAnswer
} from '../shared/CaptureType'
import {
  CLOUD_TAB_NONE,
  captureConfigNormalize,
  destinationNormalize,
  httpConfigNormalize,
  isDestinationBuiltIn
} from '../shared/CaptureDefault'
import { zoneMinNow } from '../shared/captureText'
import { CaptureJobRunner } from './CaptureJobRunner'
import { engineGet, engineList } from './engine/CaptureEngine'
import { kindGet, kindStateList } from './destination/Destination'
import { httpSend } from './destination/DestinationHttp'
import { errorText, sha256Hex } from './pageBytes'
import type { PluginHost } from './PluginHost'

const menuIdCapture = 'capture'
const commandCapture = 'page_capture'

let host: PluginHost | null = null
let runner: CaptureJobRunner | null = null
let configCached: CaptureConfig | null = null

function answer<T>(code: number, message = '', data?: T): PluginAnswer<T> {
  return data === undefined ? { code, message } : { code, message, data }
}

async function configGet(): Promise<CaptureConfig> {
  if (!configCached) configCached = captureConfigNormalize(await host?.dataGet())
  return configCached
}

async function configSave(config: CaptureConfig) {
  configCached = captureConfigNormalize(config)
  await host?.dataSet(configCached)
  await enginesApply(true)
  host?.notify(CHANGE.config)
  return configCached
}

// what an engine keeps in the browser (scripts given to every page as it loads) follows the config
async function enginesApply(isPluginOn: boolean) {
  const config = await configGet()
  for (const engine of engineList) {
    await engine.configApply?.(config, isPluginOn).catch((error) => console.warn(`Page Capture: engine ${engine.id}`, error))
  }
}

async function stateGet(): Promise<CapturePluginState> {
  const config = await configGet()
  const engineStateList = []
  for (const engine of engineList) engineStateList.push(await engine.stateGet(config))
  return { config, engineList: engineStateList, kindList: kindStateList(), jobList: runner?.jobList ?? [] }
}

async function destinationSave(input: unknown): Promise<PluginAnswer<unknown>> {
  const config = await configGet()
  const given = (input ?? {}) as Partial<Destination>
  const isNew = !given.id
  const draft = destinationNormalize({ ...given, id: given.id || `http-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` })
  if (!draft) return answer(-1, 'A destination has a kind')
  const kind = kindGet(draft.kind)
  if (!kind) return answer(-1, `No destination kind is named ${draft.kind}`)
  const before = config.destinationList.find((one) => one.id === draft.id)
  if (isNew && !kind.isAddable) return answer(-8, `${kind.label} is built in: it is changed, not added`)
  if (!isNew && (!before || before.kind !== draft.kind)) return answer(-3, 'The destination is no more: read the list again')
  if (draft.kind === KIND_HTTP) {
    const http = httpConfigNormalize(draft.config)
    if (!/^https?:\/\//i.test(http.url)) return answer(-1, 'The address of an endpoint starts with http:// or https://', { field: 'url' })
    if (!draft.name.trim()) return answer(-1, 'Give the endpoint a name', { field: 'name' })
    if (config.destinationList.some((one) => one.id !== draft.id && one.name.toLocaleLowerCase() === draft.name.toLocaleLowerCase())) {
      return answer(-8, `A destination is already named ${draft.name}`, { field: 'name' })
    }
  }
  // a built-in destination keeps its name
  const saved = isDestinationBuiltIn(draft.id) && before ? { ...draft, name: before.name } : draft
  const destinationList = before
    ? config.destinationList.map((one) => (one.id === saved.id ? saved : one))
    : [...config.destinationList, saved]
  const configNew = await configSave({ ...config, destinationList })
  return answer(0, '', { destination: configNew.destinationList.find((one) => one.id === saved.id), config: configNew })
}

async function destinationRemove(destinationId: string): Promise<PluginAnswer<unknown>> {
  const config = await configGet()
  if (isDestinationBuiltIn(destinationId)) return answer(-8, 'A built-in destination stays')
  if (!config.destinationList.some((one) => one.id === destinationId)) return answer(-3, 'The destination is no more')
  const configNew = await configSave({
    ...config,
    destinationList: config.destinationList.filter((one) => one.id !== destinationId),
    destinationIdListDefault: config.destinationIdListDefault.filter((id) => id !== destinationId)
  })
  return answer(0, '', { config: configNew })
}

// an endpoint tried with a page of a few lines, without saving it: what it answers is shown
async function destinationTest(input: unknown): Promise<PluginAnswer<unknown>> {
  const draft = destinationNormalize({ ...(input ?? {}) as object, id: 'test' })
  if (!draft || draft.kind !== KIND_HTTP) return answer(-1, 'Only an endpoint is tried')
  const html = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Tab Utils endpoint test</title></head><body><p>A test page sent by Tab Utils to try this endpoint.</p></body></html>'
  const page = new Blob([html], { type: 'text/html;charset=utf-8' })
  const capture: CaptureInfo = {
    url: 'https://example.com/tab-utils-endpoint-test', title: 'Tab Utils endpoint test', timeCaptureMs: Date.now(), zoneMin: zoneMinNow(),
    contentType: 'text/html', sizeByte: page.size, sha256: await sha256Hex(page), engine: 'test'
  }
  const outcome = await httpSend(draft.config, capture, page)
  return answer(outcome.code, outcome.message, { status: outcome.status, answerText: outcome.answerText, linkUrl: outcome.linkUrl })
}

async function captureStart(params: CaptureStartParams): Promise<PluginAnswer<unknown>> {
  if (!runner) return answer(-4, 'The plugin is not started')
  const config = await configGet()
  const engine = engineGet(config.engineId)
  if (!engine) return answer(-3, `The engine ${config.engineId} is not in this build: choose another in the options`)
  const engineState = await engine.stateGet(config)
  if (!engineState.isAvailable) return answer(-4, `${engineState.label}: ${engineState.note}. Choose another engine in the options`)
  const started = runner.start(params, config)
  return answer(started.code, started.message, { jobList: started.jobList })
}

// the page of the tab captured and sent where the config says by default: the menu, the shortcut
async function captureTabDefault(tab?: chrome.tabs.Tab) {
  const tabNow = tab?.id !== undefined ? tab : (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]
  if (!tabNow || tabNow.id === undefined) return
  const config = await configGet()
  const result = await captureStart({
    tabList: [{ tabSourceId: tabNow.id, url: tabNow.url ?? '', title: tabNow.title ?? '', favIconUrl: tabNow.favIconUrl ?? '' }],
    destinationIdList: config.destinationIdListDefault,
    cloudTab: { ...CLOUD_TAB_NONE },
    isTabClosed: false
  })
  if (result.code !== 0) console.warn(`Page Capture: ${result.message}`)
}

async function onMessage(method: string, params: Record<string, unknown>): Promise<PluginAnswer<unknown>> {
  try {
    if (method === METHOD.stateGet) return answer(0, '', await stateGet())
    if (method === METHOD.configSet) {
      const config = await configGet()
      const patch = (params.patch ?? {}) as Partial<CaptureConfig>
      const configNew = await configSave({
        ...config,
        ...patch,
        engineOption: { ...config.engineOption, ...(patch.engineOption ?? {}) },
        // the destinations are changed by their own calls
        destinationList: config.destinationList
      })
      return answer(0, '', { config: configNew })
    }
    if (method === METHOD.destinationSave) return await destinationSave(params.destination)
    if (method === METHOD.destinationRemove) return await destinationRemove(String(params.destinationId ?? ''))
    if (method === METHOD.destinationTest) return await destinationTest(params.destination)
    if (method === METHOD.captureStart) return await captureStart(params as unknown as CaptureStartParams)
    if (method === METHOD.jobRetry) return runner ? runner.retry(String(params.jobId ?? '')) : answer(-4, 'The plugin is not started')
    if (method === METHOD.jobDismiss) {
      return runner ? runner.dismiss(Array.isArray(params.jobIdList) ? params.jobIdList.map(String) : null) : answer(-4, 'The plugin is not started')
    }
    if (method === METHOD.jobWait) {
      if (!runner) return answer(-4, 'The plugin is not started')
      const jobIdList = Array.isArray(params.jobIdList) ? params.jobIdList.map(String) : []
      await runner.wait(jobIdList)
      return answer(0, '', { jobList: runner.jobList.filter((job) => jobIdList.includes(job.jobId)) })
    }
    return answer(-1, `Page Capture answers no call named ${method}`)
  } catch (error) {
    return answer(-1, errorText(error))
  }
}

globalThis.TabUtilsPlugin?.register({
  id: PLUGIN_ID,
  name: 'Extract as Single HTML',
  says: 'Makes one HTML file of a whole page as it is now (the engine of SingleFile): downloaded, kept in the tab cloud, or sent to an endpoint of your own.',
  // scripting: a page is given the engine when it is captured; every site: the pages captured and
  // what they show from other sites; downloads: the file saved
  permission: { permissions: ['scripting', 'downloads'], origins: ['<all_urls>'] },
  dataCollectionList: ['websiteContent'],
  menuList: [{ id: menuIdCapture, title: 'Extract as Single HTML', contexts: ['page', 'action'] }],
  commandList: [commandCapture],
  async start(hostGiven) {
    host = hostGiven
    configCached = null
    runner = new CaptureJobRunner(hostGiven, configGet)
    await runner.load()
    await enginesApply(true)
  },
  async stop() {
    runner?.stop()
    runner = null
    await enginesApply(false)
    host = null
    configCached = null
  },
  onMessage,
  async onMenu(menuId, _info, tab) {
    if (menuId === menuIdCapture) await captureTabDefault(tab)
  },
  async onCommand(command, tab) {
    if (command === commandCapture) await captureTabDefault(tab)
  }
})
