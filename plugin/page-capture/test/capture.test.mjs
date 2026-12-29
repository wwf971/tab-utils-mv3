import assert from 'node:assert/strict'
import test from 'node:test'
import { gunzipSync } from 'node:zlib'
import { tsLoad } from './ts-load.mjs'

// The parts of the Page Capture plugin that need no browser: the words of a capture (its time
// with the zone, the name of its file, the templates), the config read back from storage, and the
// request an endpoint is sent (doc/page_capture.md).

const text = await tsLoad('shared/captureText.ts')
const defaults = await tsLoad('shared/CaptureDefault.ts')
const http = await tsLoad('background/destination/DestinationHttp.ts')

// 2026-12-24 14:30:05 UTC
const timeMs = Date.UTC(2026, 11, 24, 14, 30, 5)
const capture = {
  url: 'https://docs.example.com/guide?a=1&b=two words', title: 'The guide: part 1/2 "日本語"', timeCaptureMs: timeMs, zoneMin: 540,
  contentType: 'text/html', sizeByte: 1234, sha256: 'a'.repeat(64), engine: 'single-file-core 1.33.2'
}

test('a time is told with its zone', () => {
  assert.equal(text.zoneText(540), '+09')
  assert.equal(text.zoneText(-300), '-05')
  assert.equal(text.zoneText(330), '+05:30')
  assert.equal(text.zoneText(0), '+00')
  assert.equal(text.timeText(timeMs, 540), '2026-12-24 23:30 +09')
  assert.equal(text.timeText(timeMs, -300), '2026-12-24 09:30 -05')
  assert.equal(text.timeIso(timeMs, 540), '2026-12-24T23:30:05+09:00')
  assert.equal(text.timeIso(timeMs, 330), '2026-12-24T20:00:05+05:30')
  assert.equal(text.timeText(0, 540), '')
})

test('the words of a capture fill a template; a word that is not known stays', () => {
  const vars = text.templateVarsOf(capture, { tabId: 'tab1' })
  assert.equal(vars.host, 'docs.example.com')
  assert.equal(vars.zoneHour, '9')
  assert.equal(text.templateVarsOf({ ...capture, zoneMin: 330 }).zoneHour, '5.5')
  assert.equal(text.templateFill('{date} {clock} {zone} {tabId} {nothing} {', vars), '2026-12-24 23.30.05 +09 tab1 {nothing} {')
  assert.equal(text.templateFill('https://x.example/save?u={url}&z={zone}', vars, { encode: encodeURIComponent }),
    'https://x.example/save?u=https%3A%2F%2Fdocs.example.com%2Fguide%3Fa%3D1%26b%3Dtwo%20words&z=%2B09')
  assert.equal(text.templateFill('https://x.example/file/{response.data.file_id}?n={response.none}', vars, { response: { data: { file_id: 'f 1' } }, encode: encodeURIComponent }),
    'https://x.example/file/f%201?n=')
  assert.equal(text.pathGet({ a: { b: [1, 2] } }, 'a.b.1'), 2)
  assert.equal(text.pathGet({ a: 1 }, 'a.b'), undefined)
})

test('the name of a file is one every file system takes', () => {
  const vars = text.templateVarsOf(capture)
  assert.equal(text.fileNameOf(text.FILE_NAME_TEMPLATE_DEFAULT, vars), 'The guide_ part 1_2 _日本語_ (2026-12-24 23.30.05 +09).html')
  assert.equal(text.fileNameOf('{title}.HTML', vars), 'The guide_ part 1_2 _日本語_.html')
  assert.equal(text.fileNameOf('', { ...vars, title: '' }), '(2026-12-24 23.30.05 +09).html')
  assert.equal(text.fileNameOf('{title}', { ...vars, title: ' .. ' }), 'page.html')
  const long = text.fileNameOf('{title}', { ...vars, title: '長'.repeat(200) })
  assert.ok(new TextEncoder().encode(long).byteLength <= 180)
  assert.ok(long.endsWith('.html') && !long.includes('\uFFFD'))
  assert.equal(text.folderClean('../captures//2026/./a:b'), 'captures/2026/a_b')
  assert.equal(text.sizeText(1023), '1023 B')
  assert.equal(text.sizeText(1536), '1.5 KiB')
})

test('a stored config is read back whole: what it lacks is the default, the built-in destinations are there', () => {
  const base = defaults.captureConfigDefault()
  assert.deepEqual(base.destinationList.map((one) => one.id), ['download', 'tab-cloud'])
  assert.deepEqual(defaults.captureConfigNormalize(undefined), base)
  const read = defaults.captureConfigNormalize({
    engineId: 'single-file-extension',
    engineOption: { isFrameKept: false, extra: { removeAlternativeFonts: false } },
    destinationList: [
      { id: 'http-1', kind: 'http', name: 'Mine', config: { url: ' https://mine.example/up ', method: 'PUT', bodyKind: 'raw', fieldList: [{ name: ' a ', value: '1' }, { name: '', value: 'x' }] } },
      { id: 'download', kind: 'download', name: 'renamed', config: { folder: 'captures' } },
      { id: 'odd', kind: 'unknown' },
      'not a destination'
    ],
    destinationIdListDefault: ['http-1', 'gone', 'http-1']
  })
  assert.equal(read.engineId, 'single-file-extension')
  assert.equal(read.engineOption.isFrameKept, false)
  assert.equal(read.engineOption.isLazyLoaded, true)
  assert.deepEqual(read.destinationList.map((one) => one.id), ['download', 'tab-cloud', 'http-1'])
  assert.equal(read.destinationList[0].config.folder, 'captures')
  assert.equal(read.destinationList[0].config.fileNameTemplate, text.FILE_NAME_TEMPLATE_DEFAULT)
  assert.deepEqual(read.destinationList[2].config, {
    url: 'https://mine.example/up', method: 'PUT', bodyKind: 'raw', fileField: 'file', fieldList: [{ name: 'a', value: '1' }], headerList: [],
    isGzip: false, successPath: '', resultUrl: '', timeoutSec: 120
  })
  assert.deepEqual(read.destinationIdListDefault, ['http-1'])
  const option = defaults.singleFileOptionOf(read.engineOption)
  assert.equal(option.removeFrames, true)
  assert.equal(option.loadDeferredContent, true)
  assert.equal(option.removeAlternativeFonts, false)
  assert.equal(option.blockScripts, true)
})

test('an endpoint is sent what its config says: a form', async () => {
  const page = new Blob(['<html>the page</html>'], { type: 'text/html;charset=utf-8' })
  const config = defaults.httpConfigNormalize({
    url: 'https://files.example.com/upload_file?from={host}', bodyKind: 'multipart', fileField: 'file_bytes',
    fieldList: [{ name: 'file_name', value: '{fileName}' }, { name: 'time_zone', value: '{zoneHour}' }, { name: 'url', value: '{url}' }, { name: 'tab', value: '{tabId}' }],
    headerList: [{ name: 'Authorization', value: 'Bearer abc' }, { name: 'X-Title', value: '{title}' }, { name: 'Content-Type', value: 'text/plain' }]
  })
  const request = await http.requestBuild(config, capture, page, 'tab9')
  assert.equal(request.url, 'https://files.example.com/upload_file?from=docs.example.com')
  assert.equal(request.method, 'POST')
  // a header takes ASCII alone; the form writes its own Content-Type
  assert.deepEqual(request.headers, { Authorization: 'Bearer abc', 'X-Title': encodeURIComponent(capture.title) })
  const form = request.body
  assert.equal(form.get('file_name'), 'The guide_ part 1_2 _日本語_ (2026-12-24 23.30.05 +09).html')
  assert.equal(form.get('time_zone'), '9')
  assert.equal(form.get('url'), capture.url)
  assert.equal(form.get('tab'), 'tab9')
  assert.deepEqual([...form.keys()], ['file_name', 'time_zone', 'url', 'tab', 'file_bytes'])
  assert.equal(form.get('file_bytes').name, form.get('file_name'))
  assert.equal(await form.get('file_bytes').text(), '<html>the page</html>')
})

test('an endpoint is sent what its config says: the page as the body, as json, as gzip', async () => {
  const page = new Blob(['<html>the page</html>'], { type: 'text/html;charset=utf-8' })
  const raw = await http.requestBuild(defaults.httpConfigNormalize({ url: 'https://x.example/{sha256}', method: 'PUT', bodyKind: 'raw', isGzip: true }), capture, page)
  assert.equal(raw.url, `https://x.example/${'a'.repeat(64)}`)
  assert.equal(raw.method, 'PUT')
  assert.equal(raw.headers['Content-Type'], 'application/gzip')
  assert.equal(gunzipSync(Buffer.from(await raw.body.arrayBuffer())).toString('utf8'), '<html>the page</html>')

  const plain = await http.requestBuild(defaults.httpConfigNormalize({ url: 'https://x.example/', bodyKind: 'raw' }), capture, page)
  assert.equal(plain.headers['Content-Type'], 'text/html; charset=utf-8')
  assert.equal(await plain.body.text(), '<html>the page</html>')

  const json = await http.requestBuild(defaults.httpConfigNormalize({
    url: 'https://x.example/', bodyKind: 'json', fileField: 'html', fieldList: [{ name: 'title', value: '{title}' }, { name: 'time', value: '{time}' }]
  }), capture, page)
  assert.equal(json.headers['Content-Type'], 'application/json')
  assert.deepEqual(JSON.parse(json.body), { title: capture.title, time: '2026-12-24T23:30:05+09:00', html: '<html>the page</html>' })

  const jsonGzip = await http.requestBuild(defaults.httpConfigNormalize({ url: 'https://x.example/', bodyKind: 'json', fileField: 'html', isGzip: true }), capture, page)
  assert.equal(gunzipSync(Buffer.from(JSON.parse(jsonGzip.body).html, 'base64')).toString('utf8'), '<html>the page</html>')
})

test('an endpoint without an address, or with one that reads as none, is said before anything is sent', async () => {
  const page = new Blob(['x'])
  assert.equal((await http.httpSend({ url: '' }, capture, page)).message, 'The endpoint has no address')
  const bad = await http.httpSend({ url: 'not an address' }, capture, page)
  assert.equal(bad.code, -1)
  assert.match(bad.message, /^The request was not made/)
})
