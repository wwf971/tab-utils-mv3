// The destination kind "http": one request to an endpoint of the reader's own, carrying the page.
// What is sent is configuration (DestinationHttpConfig), nothing of it is code:
//
//   url, method          the address may hold words of the capture ({title}, {time}, ...), written
//                        as an address takes them
//   bodyKind multipart   a form: the fields (name, value of words), then the page as a file under
//                        fileField, named as a download would be
//            raw         the page is the body
//            json        a json mapping of the fields, the page as a text under fileField
//   headerList           e.g. Authorization
//   isGzip               the page sent as its gzip (json: as base64 of it)
//   successPath          a path into the json answered that must hold a true value; empty: any
//                        2xx answer
//   resultUrl            where the page is afterwards, of the words and of {response.path}
//
// The words: captureText.ts. requestBuild() makes the request without sending it, so what an
// endpoint will be sent is checked without one.

import { KIND_HTTP, type CaptureInfo, type Destination, type DestinationHttpConfig } from '../../shared/CaptureType'
import { httpConfigNormalize } from '../../shared/CaptureDefault'
import { FILE_NAME_TEMPLATE_DEFAULT, fileNameOf, pathGet, templateFill, templateVarsOf } from '../../shared/captureText'
import { base64Of, errorText, gzipOf } from '../pageBytes'
import type { DestinationKind, SendContext, SendResult } from './Destination'

const answerTextMax = 300

export interface HttpRequest {
  url: string
  method: string
  headers: Record<string, string>
  body: BodyInit
}

// a header takes the characters of ASCII alone: any other value is written percent-encoded
function headerValueOf(value: string) {
  // eslint-disable-next-line no-control-regex
  return /[^\u0020-\u007e]/.test(value) ? encodeURIComponent(value) : value
}

export async function requestBuild(config: DestinationHttpConfig, capture: CaptureInfo, page: Blob, cloudTabId = ''): Promise<HttpRequest> {
  const fileNamePlain = fileNameOf(FILE_NAME_TEMPLATE_DEFAULT, templateVarsOf(capture))
  const fileName = config.isGzip ? `${fileNamePlain}.gz` : fileNamePlain
  const vars = templateVarsOf(capture, { tabId: cloudTabId, fileName })
  const headers: Record<string, string> = {}
  for (const header of config.headerList) headers[header.name] = headerValueOf(templateFill(header.value, vars))
  const hasHeader = (name: string) => Object.keys(headers).some((one) => one.toLowerCase() === name.toLowerCase())
  const sent = config.isGzip ? new Blob([await gzipOf(page)], { type: 'application/gzip' }) : page
  const url = templateFill(config.url, vars, { encode: encodeURIComponent })

  if (config.bodyKind === 'raw') {
    if (!hasHeader('Content-Type')) headers['Content-Type'] = config.isGzip ? 'application/gzip' : 'text/html; charset=utf-8'
    return { url, method: config.method, headers, body: sent }
  }
  if (config.bodyKind === 'json') {
    const mapping: Record<string, string> = {}
    for (const field of config.fieldList) mapping[field.name] = templateFill(field.value, vars)
    mapping[config.fileField] = config.isGzip ? base64Of(new Uint8Array(await sent.arrayBuffer())) : await page.text()
    if (!hasHeader('Content-Type')) headers['Content-Type'] = 'application/json'
    return { url, method: config.method, headers, body: JSON.stringify(mapping) }
  }
  // the fields first: a server that reads a form as it arrives knows them before the file
  const form = new FormData()
  for (const field of config.fieldList) form.append(field.name, templateFill(field.value, vars))
  form.append(config.fileField, sent, fileName)
  // no Content-Type of ours: the browser writes the one that names the boundary of the form
  for (const name of Object.keys(headers)) {
    if (name.toLowerCase() === 'content-type') delete headers[name]
  }
  return { url, method: config.method, headers, body: form }
}

export interface HttpOutcome {
  code: number
  message: string
  linkUrl: string
  status: number
  answerText: string
}

// the request sent, and what the endpoint answered read as the config says
export async function httpSend(configInput: unknown, capture: CaptureInfo, page: Blob, cloudTabId = ''): Promise<HttpOutcome> {
  const config = httpConfigNormalize(configInput)
  const fail = (message: string, status = 0, answerText = ''): HttpOutcome => ({ code: -1, message, linkUrl: '', status, answerText })
  if (!config.url) return fail('The endpoint has no address')
  let request: HttpRequest
  try {
    request = await requestBuild(config, capture, page, cloudTabId)
    // an address that does not read as one is said here, not as a network failure
    void new URL(request.url)
  } catch (error) {
    return fail(`The request was not made: ${errorText(error)}`)
  }
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), config.timeoutSec * 1000)
  try {
    const response = await fetch(request.url, { method: request.method, headers: request.headers, body: request.body, signal: controller.signal })
    const text = await response.text().catch(() => '')
    const answerText = text.slice(0, answerTextMax)
    let json: unknown
    try {
      json = JSON.parse(text)
    } catch {
      json = undefined
    }
    if (!response.ok) return fail(`The endpoint answered http ${response.status}`, response.status, answerText)
    if (config.successPath && !pathGet(json, config.successPath)) {
      return fail(`The endpoint answered http ${response.status}, but "${config.successPath}" of its answer is not true`, response.status, answerText)
    }
    const vars = templateVarsOf(capture, { tabId: cloudTabId })
    const linkUrl = config.resultUrl ? templateFill(config.resultUrl, vars, { encode: encodeURIComponent, response: json }) : ''
    return { code: 0, message: `Sent (http ${response.status})`, linkUrl, status: response.status, answerText }
  } catch (error) {
    return fail(error instanceof Error && error.name === 'AbortError'
      ? `The endpoint did not answer within ${config.timeoutSec} s`
      : `The endpoint was not reached: ${errorText(error)}`)
  } finally {
    clearTimeout(timeoutId)
  }
}

async function send(destination: Destination, context: SendContext): Promise<SendResult> {
  context.onProgress(`Sending the page to ${destination.name}`)
  const outcome = await httpSend(destination.config, context.capture, context.page, context.cloudTabId)
  return { code: outcome.code, message: outcome.message, linkUrl: outcome.linkUrl }
}

export const kindHttp: DestinationKind = {
  kind: KIND_HTTP,
  label: 'Endpoint',
  says: 'One http request to an address of your own, carrying the page: its form, its fields and its headers are yours to say.',
  isAddable: true,
  send
}
