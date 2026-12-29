// What the plugin is before the reader changes anything, and how what was stored is read back:
// a stored config of an earlier version is filled with what it lacks, and the built-in
// destinations are always there.

import {
  DESTINATION_ID_DOWNLOAD,
  DESTINATION_ID_TAB_CLOUD,
  KIND_DOWNLOAD,
  KIND_HTTP,
  KIND_TAB_CLOUD,
  type CaptureCloudTab,
  type CaptureConfig,
  type Destination,
  type DestinationDownloadConfig,
  type DestinationHttpConfig,
  type EngineOption,
  type NameValue
} from './CaptureType'
import { FILE_NAME_TEMPLATE_DEFAULT } from './captureText'

export const ENGINE_ID_BUNDLED = 'single-file-core'
export const ENGINE_ID_EXTENSION = 'single-file-extension'

export const CLOUD_TAB_NONE: CaptureCloudTab = Object.freeze({ mode: 'none', tabId: '', windowId: null, tagIdList: [] }) as CaptureCloudTab

export function engineOptionDefault(): EngineOption {
  return { isWholeRead: true, isLazyLoaded: true, isHiddenRemoved: true, isFrameKept: true, isPageHooked: false, extra: {} }
}

export function downloadConfigDefault(): DestinationDownloadConfig {
  return { fileNameTemplate: FILE_NAME_TEMPLATE_DEFAULT, folder: '', isSaveAsShown: false }
}

export function httpConfigDefault(): DestinationHttpConfig {
  return {
    url: '',
    method: 'POST',
    bodyKind: 'multipart',
    fileField: 'file',
    fieldList: [
      { name: 'url', value: '{url}' },
      { name: 'title', value: '{title}' },
      { name: 'time', value: '{time}' }
    ],
    headerList: [],
    isGzip: false,
    successPath: '',
    resultUrl: '',
    timeoutSec: 120
  }
}

function destinationListDefault(): Destination[] {
  return [
    { id: DESTINATION_ID_DOWNLOAD, kind: KIND_DOWNLOAD, name: 'Download', config: { ...downloadConfigDefault() } },
    { id: DESTINATION_ID_TAB_CLOUD, kind: KIND_TAB_CLOUD, name: 'Tab cloud', config: {} }
  ]
}

export function captureConfigDefault(): CaptureConfig {
  return {
    engineId: ENGINE_ID_BUNDLED,
    engineOption: engineOptionDefault(),
    destinationList: destinationListDefault(),
    destinationIdListDefault: [DESTINATION_ID_DOWNLOAD],
    singleFileExtensionId: ''
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function nameValueListOf(value: unknown): NameValue[] {
  if (!Array.isArray(value)) return []
  return value
    .filter(isRecord)
    .map((one) => ({ name: String(one.name ?? '').trim(), value: String(one.value ?? '') }))
    .filter((one) => one.name !== '')
}

export function httpConfigNormalize(value: unknown): DestinationHttpConfig {
  const base = httpConfigDefault()
  if (!isRecord(value)) return base
  const timeoutSec = Number(value.timeoutSec)
  return {
    url: String(value.url ?? '').trim(),
    method: value.method === 'PUT' ? 'PUT' : 'POST',
    bodyKind: value.bodyKind === 'raw' || value.bodyKind === 'json' ? value.bodyKind : 'multipart',
    fileField: String(value.fileField ?? base.fileField).trim() || base.fileField,
    fieldList: nameValueListOf(value.fieldList),
    headerList: nameValueListOf(value.headerList),
    isGzip: value.isGzip === true,
    successPath: String(value.successPath ?? '').trim(),
    resultUrl: String(value.resultUrl ?? '').trim(),
    timeoutSec: Number.isFinite(timeoutSec) && timeoutSec >= 5 ? Math.min(Math.round(timeoutSec), 600) : base.timeoutSec
  }
}

export function downloadConfigNormalize(value: unknown): DestinationDownloadConfig {
  const base = downloadConfigDefault()
  if (!isRecord(value)) return base
  return {
    fileNameTemplate: String(value.fileNameTemplate ?? '').trim() || base.fileNameTemplate,
    folder: String(value.folder ?? '').trim(),
    isSaveAsShown: value.isSaveAsShown === true
  }
}

export function engineOptionNormalize(value: unknown): EngineOption {
  const base = engineOptionDefault()
  if (!isRecord(value)) return base
  return {
    isWholeRead: typeof value.isWholeRead === 'boolean' ? value.isWholeRead : base.isWholeRead,
    isLazyLoaded: typeof value.isLazyLoaded === 'boolean' ? value.isLazyLoaded : base.isLazyLoaded,
    isHiddenRemoved: typeof value.isHiddenRemoved === 'boolean' ? value.isHiddenRemoved : base.isHiddenRemoved,
    isFrameKept: typeof value.isFrameKept === 'boolean' ? value.isFrameKept : base.isFrameKept,
    isPageHooked: typeof value.isPageHooked === 'boolean' ? value.isPageHooked : base.isPageHooked,
    extra: isRecord(value.extra) ? value.extra : {}
  }
}

// one destination as it is stored -> as it is used; null for one that reads as nothing
export function destinationNormalize(value: unknown): Destination | null {
  if (!isRecord(value)) return null
  const id = String(value.id ?? '').trim()
  const kind = String(value.kind ?? '').trim()
  if (!id || !kind) return null
  const name = String(value.name ?? '').trim()
  if (kind === KIND_DOWNLOAD) return { id, kind, name: name || 'Download', config: { ...downloadConfigNormalize(value.config) } }
  if (kind === KIND_HTTP) return { id, kind, name: name || 'Endpoint', config: { ...httpConfigNormalize(value.config) } }
  return { id, kind, name: name || (kind === KIND_TAB_CLOUD ? 'Tab cloud' : kind), config: isRecord(value.config) ? value.config : {} }
}

// what was stored -> a whole config: what it lacks is the default, the built-in destinations are
// there (first, in their order), a default destination that is no more is left out
export function captureConfigNormalize(stored: unknown): CaptureConfig {
  const base = captureConfigDefault()
  if (!isRecord(stored)) return base
  const storedList = (Array.isArray(stored.destinationList) ? stored.destinationList : [])
    .map(destinationNormalize)
    .filter((one): one is Destination => one !== null)
  const storedById = new Map(storedList.map((one) => [one.id, one]))
  const builtInList = base.destinationList.map((one) => {
    const found = storedById.get(one.id)
    return found && found.kind === one.kind ? found : one
  })
  const builtInIdSet = new Set(builtInList.map((one) => one.id))
  const destinationList = [...builtInList, ...storedList.filter((one) => !builtInIdSet.has(one.id) && one.kind === KIND_HTTP)]
  const idSet = new Set(destinationList.map((one) => one.id))
  const idListDefault = (Array.isArray(stored.destinationIdListDefault) ? stored.destinationIdListDefault.map(String) : base.destinationIdListDefault)
    .filter((id) => idSet.has(id))
  return {
    engineId: String(stored.engineId ?? '') || base.engineId,
    engineOption: engineOptionNormalize(stored.engineOption),
    destinationList,
    destinationIdListDefault: [...new Set(idListDefault)],
    singleFileExtensionId: String(stored.singleFileExtensionId ?? '').trim()
  }
}

export function isDestinationBuiltIn(destinationId: string) {
  return destinationId === DESTINATION_ID_DOWNLOAD || destinationId === DESTINATION_ID_TAB_CLOUD
}

// what an engine of the SingleFile family is told (its own option names), from the plugin's
// switches. The values not named here are the engine's defaults, the same the SingleFile extension
// starts with; `extra` stands last, so the reader's own option wins.
export function singleFileOptionOf(option: EngineOption): Record<string, unknown> {
  return {
    removeHiddenElements: option.isHiddenRemoved,
    removeUnusedStyles: true,
    removeUnusedFonts: true,
    removeFrames: !option.isFrameKept,
    compressHTML: true,
    loadDeferredContent: option.isLazyLoaded,
    loadDeferredContentMaxIdleTime: 1500,
    loadDeferredContentDispatchScrollEvent: true,
    removeAlternativeFonts: true,
    removeAlternativeMedias: true,
    removeAlternativeImages: true,
    groupDuplicateImages: true,
    maxSizeDuplicateImages: 512 * 1024,
    saveFavicon: true,
    insertMetaCSP: true,
    insertCanonicalLink: true,
    insertSingleFileComment: true,
    blockScripts: true,
    blockVideos: true,
    blockAudios: true,
    resolveLinks: true,
    removeNoScriptTags: true,
    ...option.extra
  }
}
