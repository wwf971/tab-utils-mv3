// Where the session of the tab cloud is kept in extension storage (storage.local), said once: the
// popup (RemoteStore.ts) and a context without a page (CloudSession.ts, in a background bundle)
// read and write the same two keys, so both are one sign-in.

// the address of the backend service subsystem the reader set; absent: the one of the build
export const STORAGE_ENDPOINT = 'remote_cloud_endpoint_url'
export const STORAGE_SESSION = 'remote_cloud_session'

export interface CloudSessionData {
  userName: string
  accessToken: string
  refreshToken: string
  expireAtMs: number
  clientId: string
  region: string
}

export const SESSION_NONE: CloudSessionData = { userName: '', accessToken: '', refreshToken: '', expireAtMs: 0, clientId: '', region: '' }
