// The tab cloud as the extension asks it. The cloud is a service of the remote backend of
// react-doc: its backend service subsystem keeps the cloud of every account as the one instance of
// the template "tab-utils" (../../../backend_aws, doc/tab-cloud.md). THIS IS THE ONE PLACE the names
// of the apis of that template are written in the extension.
//
//   GET  {subsystem}/status                     who signs in there (auth: kind, region, userPoolId, clientIdList)
//   GET  {subsystem}/instance/list ?templateName      the cloud of the account, when it has one
//   POST {subsystem}/instance/create { templateName } the cloud made (the first time it is needed)
//   POST {subsystem}/api/call { target: { templateName }, api, params }   an api of the cloud
//   GET  {subsystem}/job/get ?serviceId &jobId        how an api that runs as a job ended
//
// Every answer is { code, message, data }. A request carries the session (Authorization: Bearer
// the access token) and the zone of the reader (timeZone "+09"). Nothing here throws: a backend
// that is not reached answers remoteCodeNetwork, so the popup stays usable while it is away.

export interface RemoteResult<T = Record<string, unknown>> {
  code: number
  data?: T
  message?: string
}

// the backend was not reached (said here, never by a backend)
export const remoteCodeNetwork = -9
// nobody is signed in, or the session is not accepted
export const remoteCodeAuth = -7
// not found (the cloud, a window, a tab...)
export const remoteCodeNotFound = -3
// not ready (data.reason: infraUnavailable = the account has no index space, and others)
export const remoteCodeNotReady = -4
export const remoteRequestTimeoutMs = 20000

export const TEMPLATE_NAME = 'tab-utils'
// the infra service the cloud finds things with: an index space of the account
export const INFRA_INDEX = 'text-index'
export const REASON_INFRA_UNAVAILABLE = 'infraUnavailable'

export const API = Object.freeze({
  cloudGet: 'cloudGet',
  windowList: 'windowList', windowCreate: 'windowCreate', windowSet: 'windowSet', windowMove: 'windowMove',
  tabList: 'tabList', tabCreate: 'tabCreate', tabSet: 'tabSet', tabTag: 'tabTag', tabMove: 'tabMove',
  trash: 'trash', trashList: 'trashList', restore: 'restore', remove: 'remove',
  tagList: 'tagList', tagCreate: 'tagCreate', tagSet: 'tagSet', tagRemove: 'tagRemove',
  treeList: 'treeList', treeCreate: 'treeCreate', treeSet: 'treeSet', treeMove: 'treeMove', treeRemove: 'treeRemove',
  nodeList: 'nodeList', nodeCreate: 'nodeCreate', nodeSet: 'nodeSet', nodeMove: 'nodeMove', nodeRemove: 'nodeRemove', nodeImport: 'nodeImport',
  snapshotList: 'snapshotList', snapshotUploadStart: 'snapshotUploadStart', snapshotUploadEnd: 'snapshotUploadEnd',
  snapshotGet: 'snapshotGet', snapshotContentGet: 'snapshotContentGet', snapshotSet: 'snapshotSet', snapshotRemove: 'snapshotRemove',
  captureList: 'captureList', captureUploadStart: 'captureUploadStart', captureUploadEnd: 'captureUploadEnd',
  captureGet: 'captureGet', captureSet: 'captureSet', captureAttach: 'captureAttach', captureRemove: 'captureRemove',
  search: 'search', indexSync: 'indexSync'
})

// what one call puts or moves at most (the cloud refuses more): a caller sends in parts of it
export const BATCH_COUNT_MAX = 500

export interface CloudAuthInfo {
  // cognito: an account signs in at the user pool; none: a backend of this machine, nobody signs in
  kind: 'cognito' | 'none' | string
  region: string
  userPoolId: string
  clientIdList: string[]
}

// the zone of this machine as the contract writes it: "+09", "-05", "+05:30"
export function timeZoneText(date = new Date()) {
  const offsetMin = -date.getTimezoneOffset()
  const sign = offsetMin >= 0 ? '+' : '-'
  const hour = String(Math.floor(Math.abs(offsetMin) / 60)).padStart(2, '0')
  const minute = Math.abs(offsetMin) % 60
  return minute ? `${sign}${hour}:${String(minute).padStart(2, '0')}` : `${sign}${hour}`
}

// one request to the subsystem. GET takes a query, POST a json mapping.
export async function subsystemRequest<T = Record<string, unknown>>(
  endpointUrl: string,
  token: string,
  method: 'GET' | 'POST',
  path: string,
  args: Record<string, unknown> = {},
  timeoutMs = remoteRequestTimeoutMs
): Promise<RemoteResult<T>> {
  const urlBase = endpointUrl.replace(/\/+$/, '')
  if (!urlBase) return { code: remoteCodeNetwork, message: 'The address of the cloud is not set (Common tab, Tab Cloud, Settings)' }
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const headers: Record<string, string> = {}
    if (token) headers.Authorization = `Bearer ${token}`
    let url = `${urlBase}${path}`
    let body: string | undefined
    if (method === 'GET') {
      const query = new URLSearchParams()
      for (const [key, value] of Object.entries({ ...args, timeZone: timeZoneText() })) {
        if (value !== undefined && value !== null) query.set(key, String(value))
      }
      url += `?${query.toString()}`
    } else {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify({ ...args, timeZone: timeZoneText() })
    }
    const response = await fetch(url, { method, headers, body, signal: controller.signal })
    let result: RemoteResult<T> | null = null
    try {
      result = await response.json() as RemoteResult<T>
    } catch {
      result = null
    }
    if (typeof result?.code !== 'number') {
      // the jwt authorizer of the api refuses a token it does not accept with a bare 401
      if (response.status === 401 || response.status === 403) {
        return { code: remoteCodeAuth, message: 'The cloud did not accept the session: sign in again' }
      }
      return { code: remoteCodeNetwork, message: `The cloud answered nothing that reads (http ${response.status})` }
    }
    return result
  } catch (error) {
    const messageText = error instanceof Error && error.name === 'AbortError'
      ? 'The cloud did not answer in time'
      : `The cloud was not reached: ${error instanceof Error ? error.message : String(error)}`
    return { code: remoteCodeNetwork, message: messageText }
  } finally {
    clearTimeout(timeoutId)
  }
}

// who signs in at a subsystem, from its status (asked by anybody)
export async function cloudAuthInfoGet(endpointUrl: string): Promise<RemoteResult<CloudAuthInfo>> {
  const result = await subsystemRequest<{ auth?: Partial<CloudAuthInfo> }>(endpointUrl, '', 'GET', '/status')
  if (result.code !== 0 || !result.data) return { code: result.code, message: result.message }
  const auth = result.data.auth ?? {}
  return {
    code: 0,
    data: {
      kind: String(auth.kind ?? 'none'),
      region: String(auth.region ?? ''),
      userPoolId: String(auth.userPoolId ?? ''),
      clientIdList: Array.isArray(auth.clientIdList) ? auth.clientIdList.map(String) : []
    }
  }
}

export function reasonOf(result: RemoteResult<unknown>) {
  const data = result.data as { reason?: unknown } | undefined
  return typeof data?.reason === 'string' ? data.reason : ''
}
