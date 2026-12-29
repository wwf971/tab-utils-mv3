import { makeAutoObservable, runInAction } from 'mobx'
import {
  API,
  INFRA_INDEX,
  REASON_INFRA_UNAVAILABLE,
  TEMPLATE_NAME,
  cloudAuthInfoGet,
  reasonOf,
  remoteCodeAuth,
  remoteCodeNetwork,
  remoteCodeNotReady,
  subsystemRequest,
  type CloudAuthInfo,
  type RemoteResult
} from './RemoteApi'
import {
  CHALLENGE_MFA,
  CHALLENGE_PASSWORD_NEW,
  cognitoChallengeAnswer,
  cognitoRefresh,
  cognitoSignIn,
  cognitoSignOut,
  type CognitoChallenge,
  type CognitoSignInAnswer
} from './CognitoAuth'
import { remoteBuildDefaults } from './RemoteBuildConfig'
import {
  SESSION_NONE,
  STORAGE_ENDPOINT,
  STORAGE_SESSION,
  type CloudSessionData as CloudSession
} from './RemoteSessionStorage'
import { CLOUD_SETTINGS_PLACE, SIGN_IN_FIRST } from './signInText'
import { REMOTE_SEARCH_PAGE_SIZE } from '../params'

// MobX store of the tab cloud as the popup uses it: where the cloud is and who is signed in there,
// what the cloud holds (counted) and whether search is on, the cache of its windows, its tags, the
// search of its tabs (out of the trash, or in it), the view of the tabs around one, the upload of
// tabs of the browser, the window a restore goes into, and the state of each window selector.
//
// The cloud is the instance of the template "tab-utils" the account holds at the backend service
// subsystem (RemoteApi.ts); it is made the first time it is needed. The bookmark tab and the cloud
// part of the snapshot tab ask it through api() of this store. A context without a page (the
// background part of a plugin) asks the cloud with CloudSession.ts, on the same sign-in
// (RemoteSessionStorage.ts).
//
// Everything the remote components render lives here; components only send change attempts back.
// The store never throws when the cloud is away: every operation ends in a message line, so the
// popup stays usable.

export interface RemoteTabItem {
  id: string
  windowId: string | null
  title: string
  url: string
  tagIdList: string[]
  groupId: string | null
  createAt: number | null
  trashAt: number | null
  // the window it stands in (the trash lists tabs of several windows)
  windowTitle?: string
  matchList?: Array<{ field: string, indexStart: number, indexEnd: number }>
}

export interface RemoteWindowItem {
  id: string
  title: string
  tabCount?: number
  createAt?: number | null
  trashAt?: number | null
}

export interface RemoteTagItem {
  id: string
  name: string
  parentId: string | null
  color?: string
}

export interface RemoteContextState {
  tabCenterId: string
  items: RemoteTabItem[]
  countBefore: number
  countAfter: number
  isMoreBefore: boolean
  isMoreAfter: boolean
  selectedIds: string[]
  action: 'enter' | 'loadBefore' | 'loadAfter' | null
  scrollRequestCount: number
}

// One selector instance's ui state, keyed by a selector id. Cleared when the selector unmounts.
export interface RemoteSelectorState {
  isOpen: boolean
  searchText: string
}

export interface RemoteUploadTab {
  tabSourceId: number
  title: string
  url: string
}

// One tab row of the upload panel with its own upload progress. Tabs upload one by one; a failed
// tab does not block the remaining tabs.
export interface RemoteUploadTabState extends RemoteUploadTab {
  status: 'pending' | 'uploading' | 'success' | 'fail'
  errorText: string
}

export interface RemoteUploadPanelState {
  tabList: RemoteUploadTabState[]
  sourceText: string
  isCloseOnSuccess: boolean
  isApplying: boolean
  // set by the Stop button; the run breaks after the tab being uploaded finishes
  isStopRequested: boolean
  windowIdSelected: string | null // null = a new window of the cloud
  tagIdsSelected: string[] // tags given to every uploaded tab
}

// what the cloud holds, counted (cloudGet)
export interface RemoteCloudCount {
  window: number
  windowTrashed: number
  tab: number
  tabTrashed: number
  tag: number
  tree: number
  node: number
  snapshot: number
  snapshotByte: number
}

// whether things of the cloud are found by search: on, off (the account has no index space yet),
// away (the index is there, its engine does not answer now), unknown (not asked yet)
export type RemoteSearchState = 'unknown' | 'on' | 'off' | 'away'

interface CloudJob {
  jobId: string
  status: string
  result?: RemoteResult<unknown>
}

interface CloudTab {
  tabId: string
  windowId: string
  url: string
  title: string
  tagIdList: string[]
  groupId: string
  timeCreateMs: number
  timeTrashMs: number
  windowTitle?: string
}

interface CloudWindow {
  windowId: string
  title: string
  tabCount?: number
  timeCreateMs: number
  timeTrashMs: number
  tabList?: CloudTab[]
}

interface CloudSearchHit {
  kind: string
  id: string
  item: CloudTab
  matchList: Array<{ field: string, start: number, end: number }>
  window?: { windowId: string, title: string, isTrashed: boolean }
  isTrashed?: boolean
}

const JOB_POLL_MS = 1000
const JOB_WAIT_MS = 10 * 60 * 1000
// how many trashed things one listing of the trash shows
const TRASH_LIST_MAX = 2000

// state answered for a selector that has no stored state yet; shared and never mutated
const SELECTOR_STATE_DEFAULT: RemoteSelectorState = { isOpen: false, searchText: '' }

export function remoteTabOf(tab: CloudTab, windowTitle?: string): RemoteTabItem {
  return {
    id: tab.tabId,
    windowId: tab.windowId || null,
    title: tab.title,
    url: tab.url,
    tagIdList: tab.tagIdList ?? [],
    groupId: tab.groupId || null,
    createAt: tab.timeCreateMs || null,
    trashAt: tab.timeTrashMs || null,
    windowTitle: windowTitle ?? tab.windowTitle
  }
}

function remoteWindowOf(window: CloudWindow): RemoteWindowItem {
  return {
    id: window.windowId,
    title: window.title,
    tabCount: window.tabCount,
    createAt: window.timeCreateMs || null,
    trashAt: window.timeTrashMs || null
  }
}

export class RemoteStore {
  // where the cloud is: the backend service subsystem (persisted in storage.local)
  endpointUrl = ''
  // who signs in there, as its status says (null until asked)
  authInfo: CloudAuthInfo | null = null
  // it was asked, whatever it answered (nothing is said of signing in before)
  isAuthInfoAsked = false
  session: CloudSession = { ...SESSION_NONE }
  // dedupe concurrent refreshes and the first asking of the cloud (the popup fires parallel calls)
  refreshPromise: Promise<RemoteResult<unknown>> | null = null
  cloudPromise: Promise<RemoteResult<unknown>> | null = null
  // the cloud of the account (its service id), once found or made
  cloudServiceId = ''

  // settings popup and signing in
  isSettingsOpen = false
  isLoginOpen = false
  settingsUsername = ''
  settingsPassword = ''
  // what Cognito asked after the password: the code of the authenticator app, or a new password
  settingsChallenge: CognitoChallenge | null = null
  settingsCode = ''
  settingsPasswordNew = ''
  settingsAction: string | null = null
  settingsMessageStatus: 'idle' | 'loading' | 'success' | 'error' = 'idle'
  settingsMessageText = ''
  cloudCount: RemoteCloudCount | null = null
  searchState: RemoteSearchState = 'unknown'
  searchStateText = ''

  // the windows of the cloud, keyed by id, order kept in windowIds
  windowById = new Map<string, RemoteWindowItem>()
  windowIds: string[] = []
  isWindowsLoading = false
  windowsFetchedAt = 0
  // the cloud has no default window: an upload without one goes into a new window
  windowDefaultId: string | null = null

  // selector ui states keyed by selector id
  selectorStateById = new Map<string, RemoteSelectorState>()

  // the tags of the cloud (all of them: a cloud keeps a few hundred at most), and the tag
  // selector's search, made over them here
  tagById = new Map<string, RemoteTagItem>()
  tagIdsVisible: string[] = []
  tagSearchText = ''
  tagSearchAction: string | null = null
  tagSearchMessageText = ''
  isTagCreating = false
  isTagsMore = false
  tagsFetchedAt = 0

  // the search of the tabs of the cloud. without text: the tabs (of the picked tags) out of the
  // trash, or what the trash holds; with text: the tabs whose title or address holds it, char by char
  textInput = ''
  textCommitted = ''
  // tag filter: results carry ALL these tags. with no picked tag the search launches by itself
  // (typing is debounced); with at least one it is launched by the Search button
  searchTagIdsSelected: string[] = []
  searchTagIdsCommitted: string[] = []
  isTrashScope = false
  isSearchTitle = true
  isSearchUrl = true
  isSearchMore = false
  searchOffsetNext = 0
  items: RemoteTabItem[] = []
  selectedIds: string[] = []
  contentOffsetLeftById = new Map<string, number>()
  searchAction: string | null = null
  messageStatus: 'idle' | 'loading' | 'success' | 'error' = 'idle'
  messageText = ''
  // one context view at a time
  context: RemoteContextState | null = null

  // restore picker (trash scope): the window a restore goes into
  restorePick: { isOpen: boolean, windowIdSelected: string | null } = { isOpen: false, windowIdSelected: null }

  // upload panel, opened from the Search tab
  uploadPanel: RemoteUploadPanelState | null = null
  uploadPanelOpenCount = 0

  getContextCountSide: () => number
  searchToken = 0
  commitTimeoutId: ReturnType<typeof setTimeout> | null = null

  constructor(options: { getContextCountSide: () => number }) {
    this.getContextCountSide = options.getContextCountSide
    makeAutoObservable(this, {
      getContextCountSide: false,
      searchToken: false,
      commitTimeoutId: false,
      refreshPromise: false,
      cloudPromise: false
    }, { autoBind: true })
  }

  // a backend of this machine asks nobody to sign in
  get isAuthNone() {
    return this.authInfo?.kind === 'none'
  }

  get isLoggedIn() {
    return this.isAuthNone || this.session.refreshToken !== ''
  }

  // what the popup says of the account: asking (not known yet), ready, signedOut, down (the cloud
  // does not say who signs in: it was not reached)
  get signInState(): 'asking' | 'ready' | 'signedOut' | 'down' {
    if (this.isLoggedIn) return 'ready'
    if (this.authInfo) return 'signedOut'
    return this.isAuthInfoAsked ? 'down' : 'asking'
  }

  get loginDisplayName() {
    return this.isAuthNone ? 'this machine (nobody signs in)' : this.session.userName
  }

  get isBusy() {
    return this.searchAction !== null || this.context?.action != null
  }

  get isContextMode() {
    return this.context !== null
  }

  get visibleItems() {
    return this.context ? this.context.items : this.items
  }

  get visibleSelectedIds() {
    return this.context ? this.context.selectedIds : this.selectedIds
  }

  get visibleSelectedItems() {
    const idSet = new Set(this.visibleSelectedIds)
    return this.visibleItems.filter((item) => idSet.has(item.id))
  }

  get isEndpointDefault() {
    return this.endpointUrl === remoteBuildDefaults.endpointUrl
  }

  async init() {
    const stored = await chrome.storage.local.get([STORAGE_ENDPOINT, STORAGE_SESSION])
    runInAction(() => {
      this.endpointUrl = stored[STORAGE_ENDPOINT] === undefined ? remoteBuildDefaults.endpointUrl : String(stored[STORAGE_ENDPOINT])
      const session = stored[STORAGE_SESSION] as Partial<CloudSession> | undefined
      this.session = { ...SESSION_NONE, ...(session ?? {}) }
      this.settingsUsername = this.session.userName
    })
    await this.authInfoFetch()
  }

  dispose() {
    if (this.commitTimeoutId !== null) {
      clearTimeout(this.commitTimeoutId)
      this.commitTimeoutId = null
    }
    this.searchToken += 1
  }

  setMessage(status: 'idle' | 'loading' | 'success' | 'error', text: string) {
    this.messageStatus = status
    this.messageText = text
  }

  // -------------------------------------------------------------------------
  // the cloud: who signs in, the session, the instance, a call
  // -------------------------------------------------------------------------

  async authInfoFetch() {
    const result = await cloudAuthInfoGet(this.endpointUrl)
    runInAction(() => {
      this.authInfo = result.code === 0 && result.data ? result.data : null
      this.isAuthInfoAsked = true
    })
    return result
  }

  // asked again by the reader: "asking" is said meanwhile
  async authInfoAsk() {
    this.isAuthInfoAsked = false
    return this.authInfoFetch()
  }

  sessionSave(session: CloudSession) {
    this.session = session
    void chrome.storage.local.set({ [STORAGE_SESSION]: session })
  }

  // an access token that is good for a minute more, renewed with the refresh token when it is not
  async tokenEnsure(): Promise<RemoteResult<unknown>> {
    if (!this.authInfo) {
      const found = await this.authInfoFetch()
      if (found.code !== 0) return found
    }
    if (this.isAuthNone) return { code: 0 }
    if (!this.session.refreshToken) return { code: remoteCodeAuth, message: SIGN_IN_FIRST }
    if (this.session.accessToken && Date.now() < this.session.expireAtMs - 60000) return { code: 0 }
    if (!this.refreshPromise) {
      this.refreshPromise = this.tokenRefresh().finally(() => {
        this.refreshPromise = null
      })
    }
    return this.refreshPromise
  }

  async tokenRefresh(): Promise<RemoteResult<unknown>> {
    const session = this.session
    const result = await cognitoRefresh(session.region, session.clientId, session.refreshToken, session.userName)
    return runInAction(() => {
      const tokens = result.data?.tokens
      if (result.code !== 0 || !tokens) {
        const errorType = (result.data as unknown as { errorType?: string } | undefined)?.errorType ?? ''
        if (result.code === remoteCodeAuth || errorType === 'NotAuthorizedException') {
          // the refresh token ended (revoked, or too old): signed out
          this.sessionSave({ ...SESSION_NONE, userName: session.userName })
          return { code: remoteCodeAuth, message: `The session ended (${result.message ?? 'refused'}): sign in again` }
        }
        return { code: result.code, message: result.message }
      }
      this.sessionSave({ ...session, accessToken: tokens.accessToken, expireAtMs: tokens.expireAtMs, refreshToken: tokens.refreshToken || session.refreshToken })
      return { code: 0 }
    })
  }

  async request<T = Record<string, unknown>>(method: 'GET' | 'POST', path: string, args: Record<string, unknown> = {}): Promise<RemoteResult<T>> {
    const token = await this.tokenEnsure()
    if (token.code !== 0) return token as RemoteResult<T>
    const result = await subsystemRequest<T>(this.endpointUrl, this.session.accessToken, method, path, args)
    if (result.code === remoteCodeAuth && !this.isAuthNone) {
      // a token the subsystem does not accept any more: renewed once, then asked again
      runInAction(() => { this.session = { ...this.session, accessToken: '', expireAtMs: 0 } })
      const again = await this.tokenEnsure()
      if (again.code !== 0) return again as RemoteResult<T>
      return subsystemRequest<T>(this.endpointUrl, this.session.accessToken, method, path, args)
    }
    return result
  }

  // the cloud of the account: found, or made the first time it is needed (one per account)
  async cloudEnsure(): Promise<RemoteResult<unknown>> {
    if (this.cloudServiceId) return { code: 0 }
    if (!this.cloudPromise) {
      this.cloudPromise = (async () => {
        const listed = await this.request<{ instanceList: Array<{ serviceId: string }> }>('GET', '/instance/list', { templateName: TEMPLATE_NAME })
        if (listed.code !== 0) return listed
        let serviceId = listed.data?.instanceList?.[0]?.serviceId ?? ''
        if (!serviceId) {
          const made = await this.request<{ instance: { serviceId: string } }>('POST', '/instance/create', { templateName: TEMPLATE_NAME })
          if (made.code !== 0) {
            const reason = reasonOf(made)
            return reason === 'audience'
              ? { code: made.code, message: 'This account may not keep a cloud of Tab Utils (it lacks the role product-tab-utils)' }
              : made
          }
          serviceId = made.data?.instance?.serviceId ?? ''
        }
        runInAction(() => { this.cloudServiceId = serviceId })
        return { code: 0 }
      })().finally(() => {
        this.cloudPromise = null
      })
    }
    return this.cloudPromise
  }

  // an api of the cloud. an api that runs as a job (treeRemove, indexSync) answers { job }: jobWait
  async api<T = Record<string, unknown>>(name: string, params: Record<string, unknown> = {}): Promise<RemoteResult<T>> {
    const cloud = await this.cloudEnsure()
    if (cloud.code !== 0) return cloud as RemoteResult<T>
    return this.request<T>('POST', '/api/call', { target: { templateName: TEMPLATE_NAME }, api: name, params })
  }

  // an api that runs as a job, asked and waited for -> what the job answered
  async apiJob<T = Record<string, unknown>>(name: string, params: Record<string, unknown> = {}): Promise<RemoteResult<T>> {
    const asked = await this.api<{ job: CloudJob }>(name, params)
    if (asked.code !== 0 || !asked.data?.job) return asked as unknown as RemoteResult<T>
    const timeEnd = Date.now() + JOB_WAIT_MS
    while (Date.now() < timeEnd) {
      await new Promise((resolve) => setTimeout(resolve, JOB_POLL_MS))
      const got = await this.request<{ job: CloudJob }>('GET', '/job/get', { serviceId: this.cloudServiceId, jobId: asked.data.job.jobId })
      if (got.code !== 0) return got as unknown as RemoteResult<T>
      const job = got.data?.job
      if (job && job.status !== 'pending' && job.status !== 'running' && job.status !== 'queued') {
        return (job.result ?? { code: -1, message: `the job ended ${job.status}` }) as RemoteResult<T>
      }
    }
    return { code: -6, message: 'The job did not end in time' }
  }

  // -------------------------------------------------------------------------
  // settings, signing in, the cloud overview
  // -------------------------------------------------------------------------

  setSettingsOpen(isOpen: boolean) {
    this.isSettingsOpen = isOpen
    if (!isOpen) {
      this.isLoginOpen = false
      this.settingsPassword = ''
      this.settingsChallenge = null
    }
    if (isOpen) {
      this.settingsMessageStatus = 'idle'
      this.settingsMessageText = ''
      void this.statusFetch()
    }
  }

  setLoginOpen(isOpen: boolean) {
    this.isLoginOpen = isOpen
    this.settingsPassword = ''
    this.settingsCode = ''
    this.settingsPasswordNew = ''
    this.settingsChallenge = null
    if (isOpen && !this.settingsUsername) this.settingsUsername = this.session.userName
    // what was said before is not of this sign-in
    if (isOpen) this.setSettingsMessage('idle', '')
  }

  setSettingsMessage(status: 'idle' | 'loading' | 'success' | 'error', text: string) {
    this.settingsMessageStatus = status
    this.settingsMessageText = text
  }

  setSettingsUsername(username: string) {
    this.settingsUsername = username
  }

  setSettingsPassword(password: string) {
    this.settingsPassword = password
  }

  setSettingsCode(code: string) {
    this.settingsCode = code.replace(/\D/g, '').slice(0, 6)
  }

  setSettingsPasswordNew(password: string) {
    this.settingsPasswordNew = password
  }

  // what is kept of a cloud is of the cloud it was read from: forgotten when the address changes
  cloudDataReset() {
    this.cloudServiceId = ''
    this.cloudCount = null
    this.searchState = 'unknown'
    this.searchStateText = ''
    this.windowById.clear()
    this.windowIds = []
    this.windowsFetchedAt = 0
    this.tagById.clear()
    this.tagIdsVisible = []
    this.tagsFetchedAt = 0
    this.items = []
    this.selectedIds = []
    this.context = null
    this.textCommitted = ''
    this.searchTagIdsSelected = []
    this.searchTagIdsCommitted = []
    this.isSearchMore = false
    this.setMessage('idle', '')
  }

  async updateEndpointUrl(endpointUrl: string) {
    const endpointUrlNext = endpointUrl.trim().replace(/\/+$/, '')
    if (endpointUrlNext === this.endpointUrl) return
    this.endpointUrl = endpointUrlNext
    this.cloudDataReset()
    this.authInfo = null
    await chrome.storage.local.set({ [STORAGE_ENDPOINT]: this.endpointUrl })
    await this.authInfoFetch()
    if (this.isSettingsOpen) void this.statusFetch()
  }

  async restoreBuildDefaults() {
    await this.updateEndpointUrl(remoteBuildDefaults.endpointUrl)
  }

  // the app client to sign in with: the one the session was made with, else the first the
  // subsystem names (each takes a user name and a password)
  clientIdGet() {
    return this.session.clientId || this.authInfo?.clientIdList?.[0] || ''
  }

  async login() {
    if (this.settingsAction) return false
    if (!this.authInfo) await this.authInfoFetch()
    if (!this.authInfo) {
      this.setSettingsMessage('error', 'The cloud was not reached: check its address')
      return false
    }
    if (this.isAuthNone) {
      this.setSettingsMessage('success', 'This backend asks nobody to sign in')
      this.isLoginOpen = false
      return true
    }
    this.settingsAction = 'login'
    this.setSettingsMessage('loading', 'Signing in...')
    const result = await cognitoSignIn(this.authInfo.region, this.authInfo.clientIdList[0] ?? '', this.settingsUsername.trim(), this.settingsPassword)
    return this.loginAnswerApply(result, this.authInfo.clientIdList[0] ?? '')
  }

  // the code of the authenticator app, or a new password, as Cognito asked
  async loginChallengeAnswer() {
    const challenge = this.settingsChallenge
    if (!challenge || this.settingsAction || !this.authInfo) return false
    this.settingsAction = 'login'
    this.setSettingsMessage('loading', 'Signing in...')
    const responseMap = challenge.name === CHALLENGE_MFA
      ? { SOFTWARE_TOKEN_MFA_CODE: this.settingsCode }
      : { NEW_PASSWORD: this.settingsPasswordNew }
    const clientId = this.authInfo.clientIdList[0] ?? ''
    const result = await cognitoChallengeAnswer(this.authInfo.region, clientId, challenge, responseMap)
    return this.loginAnswerApply(result, clientId)
  }

  loginAnswerApply(result: RemoteResult<CognitoSignInAnswer>, clientId: string) {
    return runInAction(() => {
      this.settingsAction = null
      if (result.code !== 0 || !result.data) {
        this.setSettingsMessage('error', result.message ?? 'Signing in failed')
        return false
      }
      const challenge = result.data.challenge
      if (challenge) {
        if (challenge.name !== CHALLENGE_MFA && challenge.name !== CHALLENGE_PASSWORD_NEW) {
          this.settingsChallenge = null
          this.setSettingsMessage('error', `Cognito asks for a step this popup does not offer (${challenge.name}): sign in once on the product's page`)
          return false
        }
        this.settingsChallenge = challenge
        this.settingsCode = ''
        this.setSettingsMessage('idle', challenge.name === CHALLENGE_MFA
          ? 'Type the 6-digit code your authenticator app shows'
          : 'This account must set a new password')
        return false
      }
      const tokens = result.data.tokens
      if (!tokens) {
        this.setSettingsMessage('error', 'Cognito answered no session')
        return false
      }
      this.sessionSave({
        userName: tokens.userName || this.settingsUsername.trim(), accessToken: tokens.accessToken, refreshToken: tokens.refreshToken,
        expireAtMs: tokens.expireAtMs, clientId, region: this.authInfo?.region ?? ''
      })
      this.cloudDataReset()
      this.isLoginOpen = false
      this.settingsPassword = ''
      this.settingsCode = ''
      this.settingsPasswordNew = ''
      this.settingsChallenge = null
      this.setSettingsMessage('success', `Signed in as ${this.session.userName}`)
      void this.statusFetch()
      return true
    })
  }

  async logout() {
    const session = this.session
    this.sessionSave({ ...SESSION_NONE, userName: session.userName })
    this.cloudDataReset()
    this.setSettingsMessage('idle', 'Signed out')
    if (session.refreshToken) await cognitoSignOut(session.region, session.clientId, session.refreshToken)
  }

  // what the cloud holds, and whether search is on
  async statusFetch() {
    if (!this.isLoggedIn) {
      this.setSettingsMessage(this.authInfo ? 'idle' : 'error', this.authInfo ? 'Sign in to use the cloud' : 'The cloud was not reached: check its address')
      return false
    }
    const result = await this.api<{ count: RemoteCloudCount }>(API.cloudGet)
    const isOk = runInAction(() => {
      if (result.code !== 0 || !result.data) {
        this.cloudCount = null
        this.setSettingsMessage('error', result.message ?? 'The cloud was not read')
        return false
      }
      this.cloudCount = result.data.count
      this.setSettingsMessage('success', `The cloud of ${this.loginDisplayName} is ready`)
      return true
    })
    if (isOk) void this.searchStateFetch()
    return isOk
  }

  // whether search answers: a search of a word nothing holds
  async searchStateFetch() {
    const result = await this.api(API.search, { query: '⁣', limit: 1 })
    runInAction(() => this.searchStateApply(result))
  }

  searchStateApply(result: RemoteResult<unknown>) {
    if (result.code === 0) {
      this.searchState = 'on'
      this.searchStateText = 'Windows, tabs, tags and bookmarks are found by any part of their titles and addresses'
    } else if (result.code === remoteCodeNotReady && reasonOf(result) === REASON_INFRA_UNAVAILABLE) {
      this.searchState = 'off'
      this.searchStateText = 'Search is off: the account has no index yet'
    } else if (result.code === remoteCodeNotReady) {
      this.searchState = 'away'
      this.searchStateText = `Search is not answering now: ${result.message ?? ''}`
    }
  }

  // search turned on: an index space made for the account, then everything the cloud holds indexed
  async searchTurnOn() {
    if (this.settingsAction) return false
    this.settingsAction = 'searchTurnOn'
    this.setSettingsMessage('loading', 'Turning search on (an index is made for your account)...')
    const made = await this.request('POST', '/instance/create', { templateName: INFRA_INDEX })
    if (made.code !== 0 && made.code !== -10) {
      runInAction(() => {
        this.settingsAction = null
        this.setSettingsMessage('error', reasonOf(made) === 'audience'
          ? 'This account may not have an index (it lacks the role doc-storage)'
          : made.message ?? 'The index was not made')
      })
      return false
    }
    return this.indexRebuildRun('Search is on')
  }

  async indexRebuild() {
    if (this.settingsAction) return false
    this.settingsAction = 'indexRebuild'
    return this.indexRebuildRun('The index was made again')
  }

  async indexRebuildRun(successText: string) {
    this.setSettingsMessage('loading', 'Indexing what the cloud holds...')
    const result = await this.apiJob<{ docCount: number }>(API.indexSync)
    return runInAction(() => {
      this.settingsAction = null
      if (result.code !== 0) {
        this.setSettingsMessage('error', result.message ?? 'Indexing failed')
        return false
      }
      this.searchState = 'on'
      this.searchStateText = 'Windows, tabs, tags and bookmarks are found by any part of their titles and addresses'
      this.setSettingsMessage('success', `${successText}: ${result.data?.docCount ?? 0} thing(s) indexed`)
      return true
    })
  }

  // -------------------------------------------------------------------------
  // the windows of the cloud, and the window selectors
  // -------------------------------------------------------------------------

  async windowsFetch() {
    if (this.isWindowsLoading) return false
    this.isWindowsLoading = true
    try {
      const result = await this.api<{ windowList: CloudWindow[] }>(API.windowList)
      return runInAction(() => {
        if (result.code !== 0 || !result.data) {
          this.setMessage('error', result.message ?? 'The windows of the cloud were not read')
          return false
        }
        this.windowById.clear()
        this.windowIds = []
        for (const window of result.data.windowList) {
          this.windowById.set(window.windowId, remoteWindowOf(window))
          this.windowIds.push(window.windowId)
        }
        this.windowsFetchedAt = Date.now()
        return true
      })
    } finally {
      runInAction(() => {
        this.isWindowsLoading = false
      })
    }
  }

  // Read-only lookup used by renders: a selector without stored state is closed with an empty
  // search text. It must not create the entry: a render must not mutate the store.
  selectorState(selectorId: string): RemoteSelectorState {
    return this.selectorStateById.get(selectorId) ?? SELECTOR_STATE_DEFAULT
  }

  // the returned object is re-read from the observable map (a plain object set into it would hand
  // out untracked state)
  selectorStateEnsure(selectorId: string): RemoteSelectorState {
    let state = this.selectorStateById.get(selectorId)
    if (!state) {
      this.selectorStateById.set(selectorId, { isOpen: false, searchText: '' })
      state = this.selectorStateById.get(selectorId) as RemoteSelectorState
    }
    return state
  }

  selectorSetOpen(selectorId: string, isOpen: boolean) {
    const state = this.selectorStateEnsure(selectorId)
    state.isOpen = isOpen
    if (isOpen) {
      state.searchText = ''
      if (this.windowIds.length === 0) void this.windowsFetch()
    }
  }

  selectorSetSearchText(selectorId: string, searchText: string) {
    this.selectorStateEnsure(selectorId).searchText = searchText
  }

  selectorClear(selectorId: string) {
    this.selectorStateById.delete(selectorId)
  }

  selectorWindowIdsVisible(selectorId: string) {
    const searchText = this.selectorState(selectorId).searchText.trim().toLocaleLowerCase()
    if (!searchText) return this.windowIds
    return this.windowIds.filter((windowId) => (this.windowById.get(windowId)?.title ?? '').toLocaleLowerCase().includes(searchText))
  }

  // -------------------------------------------------------------------------
  // tags
  // -------------------------------------------------------------------------

  tagSelectorSetOpen(selectorId: string, isOpen: boolean) {
    const state = this.selectorStateEnsure(selectorId)
    state.isOpen = isOpen
    if (isOpen) {
      this.tagSearchText = ''
      this.tagSearchMessageText = ''
      void this.tagSearch()
    }
  }

  setTagSearchText(text: string) {
    this.tagSearchText = text
    this.tagFilterApply()
  }

  tagFilterApply() {
    const text = this.tagSearchText.trim().toLocaleLowerCase()
    const tagList = [...this.tagById.values()].sort((one, other) => one.name.localeCompare(other.name))
    this.tagIdsVisible = tagList.filter((tag) => !text || tag.name.toLocaleLowerCase().includes(text)).map((tag) => tag.id)
  }

  async tagsFetch() {
    const result = await this.api<{ tagList: Array<{ tagId: string, name: string, color: string }> }>(API.tagList)
    return runInAction(() => {
      if (result.code !== 0 || !result.data) {
        this.tagSearchMessageText = result.message ?? 'The tags were not read'
        return false
      }
      this.tagById.clear()
      for (const tag of result.data.tagList) this.tagById.set(tag.tagId, { id: tag.tagId, name: tag.name, parentId: null, color: tag.color })
      this.tagsFetchedAt = Date.now()
      this.tagSearchMessageText = ''
      return true
    })
  }

  async tagSearch() {
    if (!this.isLoggedIn) {
      this.tagSearchMessageText = 'Not signed in'
      return false
    }
    this.tagSearchAction = 'search'
    const isOk = await this.tagsFetch()
    runInAction(() => {
      this.tagSearchAction = null
      this.tagFilterApply()
    })
    return isOk
  }

  // the cloud keeps few tags: they are all listed at once
  async tagSearchLoadMore() {
    return false
  }

  // a tag made from the selector -> its id. it is listed, not picked: the reader picks it
  async tagCreate(name: string): Promise<string | null> {
    const nameTrimmed = name.trim()
    if (!nameTrimmed || this.isTagCreating) return null
    this.isTagCreating = true
    const result = await this.api<{ tag: { tagId: string, name: string, color: string } }>(API.tagCreate, { name: nameTrimmed })
    return runInAction(() => {
      this.isTagCreating = false
      if (result.code !== 0 || !result.data) {
        this.tagSearchMessageText = result.message ?? 'The tag was not made'
        return null
      }
      const tag = result.data.tag
      this.tagById.set(tag.tagId, { id: tag.tagId, name: tag.name, parentId: null, color: tag.color })
      this.tagIdsVisible = [tag.tagId, ...this.tagIdsVisible.filter((one) => one !== tag.tagId)]
      this.tagSearchMessageText = ''
      return tag.tagId
    })
  }

  // -------------------------------------------------------------------------
  // the search of the tabs of the cloud (out of the trash, or in it)
  // -------------------------------------------------------------------------

  setTextInput(text: string) {
    this.textInput = text
    if (this.context) this.exitContext()
    if (this.searchTagIdsSelected.length === 0) this.queueCommit()
  }

  setSearchTagIds(tagIds: string[]) {
    this.searchTagIdsSelected = tagIds
    if (this.context) this.exitContext()
    if (tagIds.length === 0) {
      void this.search()
      return
    }
    this.setMessage('idle', 'Click Search to run the query')
  }

  setContentOffsetLeft(tabId: string, offsetLeft: number) {
    this.contentOffsetLeftById.set(tabId, Math.max(0, offsetLeft))
  }

  queueCommit() {
    this.searchToken += 1
    const searchToken = this.searchToken
    if (this.commitTimeoutId !== null) clearTimeout(this.commitTimeoutId)
    this.commitTimeoutId = setTimeout(() => {
      this.commitTimeoutId = null
      if (searchToken !== this.searchToken) return
      void this.search()
    }, 220)
  }

  setTrashScope(isTrashScope: boolean) {
    if (this.isTrashScope === isTrashScope) return
    this.isTrashScope = isTrashScope
    this.restorePick = { isOpen: false, windowIdSelected: null }
    if (this.context) this.exitContext()
    this.items = []
    this.selectedIds = []
    if (this.searchTagIdsSelected.length > 0) {
      this.isSearchMore = false
      this.setMessage('idle', 'Click Search to run the query in this scope')
      return
    }
    void this.search()
  }

  setSearchField(fieldName: 'title' | 'url', isEnabled: boolean) {
    if (fieldName === 'title') this.isSearchTitle = isEnabled
    else this.isSearchUrl = isEnabled
    if (!this.isSearchTitle && !this.isSearchUrl) {
      if (fieldName === 'title') this.isSearchUrl = true
      else this.isSearchTitle = true
    }
    if (this.searchTagIdsSelected.length === 0 && this.textInput.trim()) void this.search()
  }

  setSelectedIds(ids: string[]) {
    if (this.context) this.context.selectedIds = ids
    else this.selectedIds = ids
  }

  // a hit kept when it matched in a field asked for, and carries every tag picked
  hitIsKept(item: RemoteTabItem, tagIds: string[]) {
    if (tagIds.some((tagId) => !item.tagIdList.includes(tagId))) return false
    const fieldList = item.matchList?.map((match) => match.field) ?? []
    if (fieldList.length === 0) return true
    return (this.isSearchTitle && fieldList.includes('title')) || (this.isSearchUrl && fieldList.includes('url'))
  }

  // one page of the search: by text through the index, or (no text) the tabs of the picked tags /
  // what the trash holds -> { items, isMore }
  async searchPageFetch(searchText: string, tagIds: string[], offset: number): Promise<RemoteResult<{ items: RemoteTabItem[], isMore: boolean }>> {
    if (searchText) {
      const result = await this.api<{ hitList: CloudSearchHit[], isMore: boolean }>(API.search, {
        query: searchText, kindList: ['tab'], isTrashIncluded: this.isTrashScope, limit: REMOTE_SEARCH_PAGE_SIZE, offset
      })
      runInAction(() => this.searchStateApply(result))
      if (result.code !== 0 || !result.data) {
        if (result.code === remoteCodeNotReady && reasonOf(result) === REASON_INFRA_UNAVAILABLE) {
          return { code: result.code, message: `Search is off: turn it on (${CLOUD_SETTINGS_PLACE})` }
        }
        return { code: result.code, message: result.message }
      }
      const items = result.data.hitList
        .filter((hit) => hit.kind === 'tab' && Boolean(hit.isTrashed) === this.isTrashScope)
        .map((hit) => ({
          ...remoteTabOf(hit.item, hit.window?.title),
          matchList: hit.matchList.map((match) => ({ field: match.field, indexStart: match.start, indexEnd: match.end }))
        }))
        .filter((item) => this.hitIsKept(item, tagIds))
      return { code: 0, data: { items, isMore: result.data.isMore } }
    }
    if (this.isTrashScope) {
      const result = await this.api<{ windowList: CloudWindow[], tabList: CloudTab[] }>(API.trashList, { isWindowTabIncluded: true })
      if (result.code !== 0 || !result.data) return { code: result.code, message: result.message }
      const items = [
        ...result.data.tabList.map((tab) => remoteTabOf(tab)),
        ...result.data.windowList.flatMap((window) => (window.tabList ?? []).map((tab) => ({ ...remoteTabOf(tab, window.title), trashAt: window.timeTrashMs || null })))
      ].filter((item) => this.hitIsKept(item, tagIds)).slice(0, TRASH_LIST_MAX)
      return { code: 0, data: { items, isMore: false } }
    }
    const result = await this.api<{ tabList: CloudTab[], cursor: string }>(API.tabList, {
      tagId: tagIds[0] ?? null, cursor: offset ? String(offset) : null, limit: REMOTE_SEARCH_PAGE_SIZE
    })
    if (result.code !== 0 || !result.data) return { code: result.code, message: result.message }
    const items = result.data.tabList.map((tab) => remoteTabOf(tab, this.windowById.get(tab.windowId)?.title)).filter((item) => this.hitIsKept(item, tagIds))
    return { code: 0, data: { items, isMore: Boolean(result.data.cursor) } }
  }

  async search() {
    const searchText = this.textInput.trim()
    const tagIds = [...this.searchTagIdsSelected]
    this.searchToken += 1
    const searchToken = this.searchToken
    if (!this.isLoggedIn) {
      this.setMessage('error', SIGN_IN_FIRST)
      return false
    }
    this.searchAction = 'search'
    this.setMessage('loading', this.isTrashScope && !searchText ? 'Reading the trash...' : 'Searching the cloud...')
    if (this.windowIds.length === 0) await this.windowsFetch()
    const result = await this.searchPageFetch(searchText, tagIds, 0)
    return runInAction(() => {
      if (searchToken !== this.searchToken) return false
      this.searchAction = null
      if (result.code !== 0 || !result.data) {
        this.items = []
        this.selectedIds = []
        this.isSearchMore = false
        this.setMessage('error', result.message ?? 'The search failed')
        return false
      }
      this.textCommitted = searchText
      this.searchTagIdsCommitted = tagIds
      this.items = result.data.items
      this.isSearchMore = result.data.isMore
      this.searchOffsetNext = REMOTE_SEARCH_PAGE_SIZE
      const idSet = new Set(this.items.map((item) => item.id))
      this.selectedIds = this.selectedIds.filter((id) => idSet.has(id))
      const noun = this.isTrashScope ? 'tab(s) in the trash' : (searchText || tagIds.length ? 'tab(s) found' : 'tab(s) in the cloud, in the order of its windows')
      this.setMessage('success', `${this.items.length} ${noun}${this.isSearchMore ? ', more to load' : ''}`)
      return true
    })
  }

  async searchLoadMore() {
    if (this.searchAction || this.context || !this.isSearchMore || !this.isLoggedIn) return false
    this.searchToken += 1
    const searchToken = this.searchToken
    this.searchAction = 'searchMore'
    this.setMessage('loading', 'Loading more...')
    const result = await this.searchPageFetch(this.textCommitted, this.searchTagIdsCommitted, this.searchOffsetNext)
    return runInAction(() => {
      if (searchToken !== this.searchToken) return false
      this.searchAction = null
      if (result.code !== 0 || !result.data) {
        this.setMessage('error', result.message ?? 'Loading more failed')
        return false
      }
      const idSet = new Set(this.items.map((item) => item.id))
      this.items = [...this.items, ...result.data.items.filter((item) => !idSet.has(item.id))]
      this.isSearchMore = result.data.isMore
      this.searchOffsetNext += REMOTE_SEARCH_PAGE_SIZE
      this.setMessage('success', `${this.items.length} tab(s) loaded${this.isSearchMore ? ', more to load' : ''}`)
      return true
    })
  }

  async trashListLoad() {
    return this.search()
  }

  async refreshVisible() {
    if (this.context) return this.refreshContext()
    return this.search()
  }

  // the tab shown: what the cloud holds is listed once, without asking
  show() {
    if (this.isLoggedIn && this.items.length === 0 && !this.searchAction && this.messageStatus !== 'error') void this.search()
  }

  // -------------------------------------------------------------------------
  // the tabs around one, in its window of the cloud
  // -------------------------------------------------------------------------

  async enterContext(tabId: string) {
    if (this.isBusy) return false
    const countSide = this.getContextCountSide()
    this.searchAction = 'contextEnter'
    this.setMessage('loading', 'Reading the tabs around it...')
    const isEntered = await this.contextFetch(tabId, countSide, countSide, 'enter')
    runInAction(() => {
      this.searchAction = null
    })
    return isEntered
  }

  async contextFetch(tabCenterId: string, countBefore: number, countAfter: number, action: 'enter' | 'loadBefore' | 'loadAfter' | 'refresh') {
    const center = this.visibleItems.find((item) => item.id === tabCenterId) ?? this.context?.items.find((item) => item.id === tabCenterId)
    const windowId = center?.windowId
    const result = windowId
      ? await this.api<{ tabList: CloudTab[] }>(API.tabList, { windowId })
      : { code: -3, message: 'The tab is not in a window of the cloud' } as RemoteResult<{ tabList: CloudTab[] }>
    return runInAction(() => {
      const tabList = result.data?.tabList ?? []
      const indexCenter = tabList.findIndex((tab) => tab.tabId === tabCenterId)
      if (result.code !== 0 || indexCenter < 0) {
        if (action !== 'refresh') {
          this.setMessage('error', result.code !== 0 ? (result.message ?? 'The tabs around it were not read') : 'The tab is in the trash, or no more')
        } else {
          this.exitContext()
          this.setMessage('error', 'The tab is gone: back to the list')
        }
        return false
      }
      const start = Math.max(0, indexCenter - countBefore)
      const end = Math.min(tabList.length, indexCenter + countAfter + 1)
      const windowTitle = this.windowById.get(windowId ?? '')?.title
      const items = tabList.slice(start, end).map((tab) => remoteTabOf(tab, windowTitle))
      const selectedIds = this.context ? this.context.selectedIds.filter((id) => items.some((item) => item.id === id)) : [tabCenterId]
      this.context = {
        tabCenterId,
        items,
        countBefore,
        countAfter,
        isMoreBefore: start > 0,
        isMoreAfter: end < tabList.length,
        selectedIds,
        action: null,
        scrollRequestCount: (this.context?.scrollRequestCount ?? 0) + (action === 'enter' ? 1 : 0)
      }
      if (action === 'enter') this.setMessage('success', 'The tabs around it in its window of the cloud')
      return true
    })
  }

  async loadMoreContext(direction: 'before' | 'after') {
    const context = this.context
    if (!context || this.isBusy) return false
    if (direction === 'before' ? !context.isMoreBefore : !context.isMoreAfter) return false
    const countSide = this.getContextCountSide()
    const countBefore = context.countBefore + (direction === 'before' ? countSide : 0)
    const countAfter = context.countAfter + (direction === 'after' ? countSide : 0)
    context.action = direction === 'before' ? 'loadBefore' : 'loadAfter'
    const isLoaded = await this.contextFetch(context.tabCenterId, countBefore, countAfter, direction === 'before' ? 'loadBefore' : 'loadAfter')
    runInAction(() => {
      if (this.context) this.context.action = null
    })
    return isLoaded
  }

  async refreshContext() {
    const context = this.context
    if (!context) return false
    return this.contextFetch(context.tabCenterId, context.countBefore, context.countAfter, 'refresh')
  }

  exitContext() {
    if (!this.context) return
    const idSet = new Set(this.items.map((item) => item.id))
    this.selectedIds = this.context.selectedIds.filter((id) => idSet.has(id))
    this.context = null
  }

  // -------------------------------------------------------------------------
  // what is done with tabs of the cloud
  // -------------------------------------------------------------------------

  async runTabAction(actionName: string, loadingText: string, successText: string, apply: () => Promise<RemoteResult<unknown>>) {
    if (this.searchAction) return false
    this.searchAction = actionName
    this.setMessage('loading', loadingText)
    const result = await apply()
    let isOk = false
    runInAction(() => {
      this.searchAction = null
      if (result.code !== 0) {
        this.setMessage('error', result.message ?? `${actionName} failed`)
        return
      }
      this.setMessage('success', successText)
      isOk = true
    })
    if (isOk) await this.refreshVisible()
    return isOk
  }

  // tabs of the cloud opened in the browser; trashed in the cloud after (asked) once each is open
  async openTabs(tabIds: string[], isTrashAfterOpen: boolean) {
    const idSet = new Set(tabIds)
    const tabs = this.visibleItems.filter((item) => idSet.has(item.id))
    if (tabs.length === 0) return false
    this.searchAction = 'open'
    this.setMessage('loading', tabs.length === 1 ? 'Opening the tab...' : `Opening ${tabs.length} tabs...`)
    const tabIdsOpened: string[] = []
    try {
      for (const tab of tabs) {
        await chrome.tabs.create({ url: tab.url, active: false })
        tabIdsOpened.push(tab.id)
      }
    } catch (error) {
      runInAction(() => {
        this.searchAction = null
        this.setMessage('error', `Opening failed: ${getErrorText(error)}`)
      })
    }
    let isTrashOk = true
    if (isTrashAfterOpen && tabIdsOpened.length > 0) {
      const result = await this.api(API.trash, { tabIdList: tabIdsOpened })
      isTrashOk = result.code === 0
      if (!isTrashOk) {
        runInAction(() => {
          this.setMessage('error', `Opened, but not put in the trash of the cloud: ${result.message ?? ''}`)
        })
      }
    }
    runInAction(() => {
      this.searchAction = null
      if (isTrashOk && tabIdsOpened.length === tabs.length) {
        this.setMessage('success', isTrashAfterOpen ? `${tabIdsOpened.length} tab(s) opened and put in the trash of the cloud` : `${tabIdsOpened.length} tab(s) opened`)
      }
    })
    if (isTrashAfterOpen) await this.refreshVisible()
    return isTrashOk
  }

  async trashTabs(tabIds: string[]) {
    if (tabIds.length === 0) return false
    return this.runTabAction('trash', 'Putting in the trash...', `${tabIds.length} tab(s) put in the trash`, () => this.api(API.trash, { tabIdList: tabIds }))
  }

  async restoreTabs(tabIds: string[], windowIdTarget: string | null) {
    if (tabIds.length === 0) return false
    return this.runTabAction('restore', 'Restoring...', `${tabIds.length} tab(s) restored`, () => this.api(API.restore, { tabIdList: tabIds, windowIdTo: windowIdTarget }))
  }

  async deleteTabsPermanent(tabIds: string[]) {
    if (tabIds.length === 0) return false
    return this.runTabAction('deletePermanent', 'Removing for good...', `${tabIds.length} tab(s) removed for good`, () => this.api(API.remove, { tabIdList: tabIds }))
  }

  // tabs put before or after another, in its window: the place is counted among the tabs it shows
  async moveTabs(tabIds: string[], targetTabId: string, placement: 'before' | 'after') {
    if (tabIds.length === 0) return false
    return this.runTabAction('move', 'Moving tabs...', `${tabIds.length} tab(s) moved`, async () => {
      const target = this.visibleItems.find((item) => item.id === targetTabId)
      if (!target?.windowId) return { code: -3, message: 'The tab they go next to is not found' }
      const listed = await this.api<{ tabList: CloudTab[] }>(API.tabList, { windowId: target.windowId })
      if (listed.code !== 0 || !listed.data) return listed
      const movedSet = new Set(tabIds)
      const stayList = listed.data.tabList.filter((tab) => !movedSet.has(tab.tabId))
      const at = stayList.findIndex((tab) => tab.tabId === targetTabId)
      if (at < 0) return { code: -3, message: 'The tab they go next to is no more in its window' }
      return this.api(API.tabMove, { tabIdList: tabIds, windowId: target.windowId, index: placement === 'before' ? at : at + 1 })
    })
  }

  setRestorePickOpen(isOpen: boolean) {
    this.restorePick = { isOpen, windowIdSelected: null }
  }

  setRestorePickWindowId(windowId: string | null) {
    this.restorePick.windowIdSelected = windowId
  }

  async applyRestorePick() {
    const isOk = await this.restoreTabs(this.visibleSelectedIds, this.restorePick.windowIdSelected)
    if (isOk) {
      runInAction(() => {
        this.restorePick = { isOpen: false, windowIdSelected: null }
      })
    }
    return isOk
  }

  // -------------------------------------------------------------------------
  // the upload panel (opened from the Search tab)
  // -------------------------------------------------------------------------

  openUploadPanel(tabList: RemoteUploadTab[], sourceText: string) {
    if (!this.isLoggedIn) {
      this.setMessage('error', SIGN_IN_FIRST)
      return false
    }
    this.uploadPanel = {
      tabList: tabList.map((tab) => ({ ...tab, status: 'pending', errorText: '' })),
      sourceText,
      isCloseOnSuccess: true,
      isApplying: false,
      isStopRequested: false,
      windowIdSelected: null,
      tagIdsSelected: []
    }
    this.uploadPanelOpenCount += 1
    return true
  }

  async openUploadPanelForWindow(windowSourceId: number) {
    if (!this.isLoggedIn) {
      this.setMessage('error', SIGN_IN_FIRST)
      return false
    }
    const tabs = await chrome.tabs.query({ windowId: windowSourceId })
    const tabList = tabs.filter((tab) => Number.isInteger(tab.id)).map((tab) => ({ tabSourceId: tab.id as number, title: tab.title ?? '', url: tab.url ?? '' }))
    runInAction(() => {
      this.openUploadPanel(tabList, 'this window')
    })
    return true
  }

  closeUploadPanel() {
    this.uploadPanel = null
  }

  setUploadCloseOnSuccess(isCloseOnSuccess: boolean) {
    if (this.uploadPanel) this.uploadPanel.isCloseOnSuccess = isCloseOnSuccess
  }

  setUploadWindowId(windowId: string | null) {
    if (this.uploadPanel) this.uploadPanel.windowIdSelected = windowId
  }

  setUploadTagIds(tagIds: string[]) {
    if (this.uploadPanel) this.uploadPanel.tagIdsSelected = tagIds
  }

  requestUploadStop() {
    if (this.uploadPanel?.isApplying) this.uploadPanel.isStopRequested = true
  }

  get uploadProgress() {
    const panel = this.uploadPanel
    if (!panel) return null
    const countSuccess = panel.tabList.filter((tab) => tab.status === 'success').length
    const countFail = panel.tabList.filter((tab) => tab.status === 'fail').length
    return { countTotal: panel.tabList.length, countSuccess, countFail, countDone: countSuccess + countFail }
  }

  // The tabs of the panel uploaded one by one, each its own call, so one that fails does not stop
  // the rest. With close-on-success, a tab of the browser is closed right after its own upload is
  // confirmed. Without a window chosen, the first tab makes a new window of the cloud and every later
  // one goes into it. Applying again after a partial failure tries only what is not uploaded.
  async applyUpload(): Promise<{ isOk: boolean, messageText: string }> {
    const panel = this.uploadPanel
    if (!panel || panel.isApplying || panel.tabList.length === 0) return { isOk: false, messageText: 'Nothing to upload' }
    if (!this.isLoggedIn) return { isOk: false, messageText: SIGN_IN_FIRST }
    panel.isApplying = true
    panel.isStopRequested = false
    for (const tab of panel.tabList) {
      if (tab.status === 'success') continue
      tab.status = 'pending'
      tab.errorText = ''
    }
    let closeFailCount = 0
    try {
      let windowId = panel.windowIdSelected
      for (const tab of panel.tabList) {
        if (tab.status === 'success') continue
        if (panel.isStopRequested) break
        runInAction(() => {
          tab.status = 'uploading'
        })
        const tabOne = [{ title: tab.title, url: tab.url }]
        const tagIdList = [...panel.tagIdsSelected]
        const result = windowId
          ? await this.api<{ tabList: CloudTab[] }>(API.tabCreate, { windowId, tabList: tabOne, tagIdList })
          : await this.api<{ window: CloudWindow, tabList: CloudTab[] }>(API.windowCreate, { title: '', tabList: tabOne, tagIdList })
        if (result.code !== 0 || !result.data) {
          runInAction(() => {
            tab.status = 'fail'
            tab.errorText = result.message ?? 'Upload failed'
          })
          continue
        }
        windowId = result.data.tabList[0]?.windowId ?? windowId
        runInAction(() => {
          tab.status = 'success'
        })
        if (panel.isCloseOnSuccess) {
          try {
            await chrome.tabs.remove(tab.tabSourceId)
          } catch {
            // uploaded; the tab may have been closed meanwhile
            closeFailCount += 1
          }
        }
      }
    } finally {
      runInAction(() => {
        if (this.uploadPanel) {
          this.uploadPanel.isApplying = false
          this.uploadPanel.isStopRequested = false
        }
        this.windowsFetchedAt = 0
      })
    }
    const countSuccess = panel.tabList.filter((tab) => tab.status === 'success').length
    const countFail = panel.tabList.filter((tab) => tab.status === 'fail').length
    const countSkipped = panel.tabList.length - countSuccess - countFail
    const parts = [`${countSuccess} tab(s) uploaded`]
    if (countFail > 0) parts.push(`${countFail} failed`)
    if (countSkipped > 0) parts.push(`${countSkipped} not tried (stopped)`)
    if (closeFailCount > 0) parts.push(`${closeFailCount} tab(s) of the browser not closed`)
    return { isOk: countFail === 0 && countSkipped === 0, messageText: parts.join(', ') }
  }
}

export { remoteCodeNetwork }

function getErrorText(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}
