// The words a capture is told with: a time with its zone, a size, the name of its file, and the
// templates a destination is configured with. Plain functions, used by every part of the plugin.
//
// A template is a text holding words in braces: "{title} ({date} {clock} {zone}).html". A word
// that is not known stays as it is written, so a brace that means nothing else is harmless.
//
//   {url}        the address of the page             {host}      its host
//   {title}      its title                           {fileName}  the name of its file
//   {time}       2026-12-24T23:30:05+09:00           {timeMs}    1798122605000
//   {date}       2026-12-24                          {clock}     23.30.05
//   {zone}       +09 (+05:30)                        {zoneMin}   540      {zoneHour}  9 (5.5)
//   {sizeByte}   the size of the page                {sha256}    its sha-256, hex
//   {engine}     what captured it                    {tabId}     the tab of the cloud it is of
//   {response.a.b}   (resultUrl of an endpoint) a value of the json the endpoint answered

import type { CaptureInfo } from './CaptureType'

export const FILE_NAME_TEMPLATE_DEFAULT = '{title} ({date} {clock} {zone}).html'
const FILE_NAME_BYTE_MAX = 180
const FILE_NAME_EMPTY = 'page'

function pad(value: number) {
  return String(value).padStart(2, '0')
}

// the zone of this machine now, in minutes (+09:00 = 540)
export function zoneMinNow(date = new Date()) {
  return -date.getTimezoneOffset()
}

// "+09", "-05", "+05:30"
export function zoneText(zoneMin: number) {
  const sign = zoneMin >= 0 ? '+' : '-'
  const minuteAbs = Math.abs(zoneMin)
  const minute = minuteAbs % 60
  return `${sign}${pad(Math.floor(minuteAbs / 60))}${minute ? `:${pad(minute)}` : ''}`
}

// the parts of a time as the clock of its zone shows them
function timePartsOf(timeMs: number, zoneMin: number) {
  const shifted = new Date(timeMs + zoneMin * 60000)
  return {
    date: `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`,
    hour: pad(shifted.getUTCHours()),
    minute: pad(shifted.getUTCMinutes()),
    second: pad(shifted.getUTCSeconds())
  }
}

// a time as a reader sees it, always with its zone: "2026-12-24 23:30 +09"
export function timeText(timeMs: number, zoneMin: number) {
  if (!timeMs) return ''
  const parts = timePartsOf(timeMs, zoneMin)
  return `${parts.date} ${parts.hour}:${parts.minute} ${zoneText(zoneMin)}`
}

// a time as a program reads it: "2026-12-24T23:30:05+09:00"
export function timeIso(timeMs: number, zoneMin: number) {
  const parts = timePartsOf(timeMs, zoneMin)
  const sign = zoneMin >= 0 ? '+' : '-'
  const minuteAbs = Math.abs(zoneMin)
  return `${parts.date}T${parts.hour}:${parts.minute}:${parts.second}${sign}${pad(Math.floor(minuteAbs / 60))}:${pad(minuteAbs % 60)}`
}

// What the code calls a capture is, for the reader, a single HTML file: a page as it was, all of it
// in one file. "1 single HTML file", "3 single HTML files"
export function fileCountText(count: number) {
  return `${count} single HTML file${count === 1 ? '' : 's'}`
}

export function sizeText(byteCount: number) {
  if (byteCount < 1024) return `${byteCount} B`
  if (byteCount < 1024 * 1024) return `${(byteCount / 1024).toFixed(1)} KiB`
  return `${(byteCount / 1024 / 1024).toFixed(1)} MiB`
}

function hostOf(url: string) {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

// the words of one capture
export function templateVarsOf(capture: CaptureInfo, more: Record<string, string> = {}): Record<string, string> {
  const parts = timePartsOf(capture.timeCaptureMs, capture.zoneMin)
  return {
    url: capture.url,
    host: hostOf(capture.url),
    title: capture.title,
    time: timeIso(capture.timeCaptureMs, capture.zoneMin),
    timeMs: String(capture.timeCaptureMs),
    date: parts.date,
    clock: `${parts.hour}.${parts.minute}.${parts.second}`,
    zone: zoneText(capture.zoneMin),
    zoneMin: String(capture.zoneMin),
    zoneHour: String(capture.zoneMin / 60),
    sizeByte: String(capture.sizeByte),
    sha256: capture.sha256,
    engine: capture.engine,
    tabId: '',
    fileName: '',
    ...more
  }
}

// a value by a path of names ("data.file_id") in what a json answer holds; undefined when it is not there
export function pathGet(value: unknown, path: string): unknown {
  let found = value
  for (const name of path.split('.').filter(Boolean)) {
    if (found === null || typeof found !== 'object') return undefined
    found = (found as Record<string, unknown>)[name]
  }
  return found
}

// a template with its words filled. encode: how a value is written where the template is an
// address (encodeURIComponent). response: what {response.path} reads.
export function templateFill(
  template: string,
  vars: Record<string, string>,
  options: { encode?: (value: string) => string, response?: unknown } = {}
) {
  const encode = options.encode ?? ((value: string) => value)
  return template.replace(/\{([A-Za-z0-9_.]+)\}/g, (whole, name: string) => {
    if (name.startsWith('response.')) {
      const found = pathGet(options.response, name.slice('response.'.length))
      return found === undefined || found === null ? '' : encode(String(found))
    }
    return Object.prototype.hasOwnProperty.call(vars, name) ? encode(vars[name]) : whole
  })
}

// a text cut to so many bytes of utf-8, never inside a character
function cutToByte(text: string, byteMax: number) {
  const encoder = new TextEncoder()
  if (encoder.encode(text).byteLength <= byteMax) return text
  let out = ''
  let byteCount = 0
  for (const char of text) {
    byteCount += encoder.encode(char).byteLength
    if (byteCount > byteMax) break
    out += char
  }
  return out
}

// one part of a path as every file system takes it: none of \ / : * ? " < > |, no control
// character, no dot or space at its ends
export function fileNamePartClean(text: string) {
  return text
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^[ .]+|[ .]+$/g, '')
}

// the name of the file of a capture, from a template: clean, of a length a file system takes, and
// ending as a page does
export function fileNameOf(template: string, vars: Record<string, string>, extension = '.html') {
  const filled = templateFill(template || FILE_NAME_TEMPLATE_DEFAULT, vars)
  const hasExtension = filled.toLowerCase().endsWith(extension)
  const stem = fileNamePartClean(hasExtension ? filled.slice(0, -extension.length) : filled)
  return `${cutToByte(stem, FILE_NAME_BYTE_MAX - extension.length).replace(/[ .]+$/g, '') || FILE_NAME_EMPTY}${extension}`
}

// a folder inside the download folder: its parts clean, none climbing out
export function folderClean(folder: string) {
  return folder
    .split(/[\\/]+/)
    .map((part) => fileNamePartClean(part))
    .filter((part) => part && part !== '..' && part !== '.')
    .join('/')
}
