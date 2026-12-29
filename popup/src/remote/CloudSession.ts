// The tab cloud as a context WITHOUT A PAGE asks it: the background part of a plugin, which goes on
// when the popup is closed. It reads the sign-in the popup made (RemoteSessionStorage.ts), renews
// the access token with it when it ran out, and asks the apis of the cloud the same way
// RemoteStore does (RemoteApi.ts: THE protocol, shared). It never signs in or out: that is the
// popup's (Common tab, Tab Cloud).
//
// No state of a page, no MobX: made for one piece of work (CloudSession.load()), so a sign-out or
// another address set in the popup meanwhile is seen by the next one.
//
// Every answer is { code, message, data }; nothing here throws when the cloud is away.

import {
  TEMPLATE_NAME,
  cloudAuthInfoGet,
  reasonOf,
  remoteCodeAuth,
  subsystemRequest,
  type CloudAuthInfo,
  type RemoteResult
} from './RemoteApi'
import { cognitoRefresh } from './CognitoAuth'
import { remoteBuildDefaults } from './RemoteBuildConfig'
import { SESSION_NONE, STORAGE_ENDPOINT, STORAGE_SESSION, type CloudSessionData } from './RemoteSessionStorage'

export class CloudSession {
  endpointUrl = ''
  authInfo: CloudAuthInfo | null = null
  session: CloudSessionData = { ...SESSION_NONE }
  cloudServiceId = ''

  // the address and the sign-in as storage holds them now
  static async load() {
    const cloud = new CloudSession()
    const stored = await chrome.storage.local.get([STORAGE_ENDPOINT, STORAGE_SESSION])
    cloud.endpointUrl = stored[STORAGE_ENDPOINT] === undefined ? remoteBuildDefaults.endpointUrl : String(stored[STORAGE_ENDPOINT])
    cloud.session = { ...SESSION_NONE, ...((stored[STORAGE_SESSION] as Partial<CloudSessionData> | undefined) ?? {}) }
    return cloud
  }

  // a backend of this machine asks nobody to sign in
  get isAuthNone() {
    return this.authInfo?.kind === 'none'
  }

  async sessionSave(session: CloudSessionData) {
    this.session = session
    await chrome.storage.local.set({ [STORAGE_SESSION]: session })
  }

  // an access token good for a minute more, renewed with the refresh token when it is not
  async tokenEnsure(): Promise<RemoteResult<unknown>> {
    if (!this.authInfo) {
      const found = await cloudAuthInfoGet(this.endpointUrl)
      if (found.code !== 0 || !found.data) return { code: found.code, message: found.message }
      this.authInfo = found.data
    }
    if (this.isAuthNone) return { code: 0 }
    if (!this.session.refreshToken) return { code: remoteCodeAuth, message: 'Not signed in to the tab cloud: sign in on the Common tab of Tab Utils' }
    if (this.session.accessToken && Date.now() < this.session.expireAtMs - 60000) return { code: 0 }
    const session = this.session
    const result = await cognitoRefresh(session.region, session.clientId, session.refreshToken, session.userName)
    const tokens = result.data?.tokens
    if (result.code !== 0 || !tokens) {
      const errorType = (result.data as unknown as { errorType?: string } | undefined)?.errorType ?? ''
      if (result.code === remoteCodeAuth || errorType === 'NotAuthorizedException') {
        // the refresh token ended (revoked, or too old): signed out, as the popup would say it
        await this.sessionSave({ ...SESSION_NONE, userName: session.userName })
        return { code: remoteCodeAuth, message: `The session of the tab cloud ended (${result.message ?? 'refused'}): sign in again on the Common tab of Tab Utils` }
      }
      return { code: result.code, message: result.message }
    }
    await this.sessionSave({ ...session, accessToken: tokens.accessToken, expireAtMs: tokens.expireAtMs, refreshToken: tokens.refreshToken || session.refreshToken })
    return { code: 0 }
  }

  async request<T = Record<string, unknown>>(method: 'GET' | 'POST', path: string, args: Record<string, unknown> = {}): Promise<RemoteResult<T>> {
    const token = await this.tokenEnsure()
    if (token.code !== 0) return token as RemoteResult<T>
    const result = await subsystemRequest<T>(this.endpointUrl, this.session.accessToken, method, path, args)
    if (result.code === remoteCodeAuth && !this.isAuthNone) {
      // a token the subsystem does not accept any more: renewed once, then asked again
      this.session = { ...this.session, accessToken: '', expireAtMs: 0 }
      const again = await this.tokenEnsure()
      if (again.code !== 0) return again as RemoteResult<T>
      return subsystemRequest<T>(this.endpointUrl, this.session.accessToken, method, path, args)
    }
    return result
  }

  // the cloud of the account: found, or made the first time it is needed (one per account)
  async cloudEnsure(): Promise<RemoteResult<unknown>> {
    if (this.cloudServiceId) return { code: 0 }
    const listed = await this.request<{ instanceList: Array<{ serviceId: string }> }>('GET', '/instance/list', { templateName: TEMPLATE_NAME })
    if (listed.code !== 0) return listed
    let serviceId = listed.data?.instanceList?.[0]?.serviceId ?? ''
    if (!serviceId) {
      const made = await this.request<{ instance: { serviceId: string } }>('POST', '/instance/create', { templateName: TEMPLATE_NAME })
      if (made.code !== 0) {
        return reasonOf(made) === 'audience'
          ? { code: made.code, message: 'This account may not keep a cloud of Tab Utils (it lacks the role product-tab-utils)' }
          : made
      }
      serviceId = made.data?.instance?.serviceId ?? ''
    }
    this.cloudServiceId = serviceId
    return { code: 0 }
  }

  // an api of the cloud
  async api<T = Record<string, unknown>>(name: string, params: Record<string, unknown> = {}): Promise<RemoteResult<T>> {
    const cloud = await this.cloudEnsure()
    if (cloud.code !== 0) return cloud as RemoteResult<T>
    return this.request<T>('POST', '/api/call', { target: { templateName: TEMPLATE_NAME }, api: name, params })
  }
}
