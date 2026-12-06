import { makeAutoObservable, runInAction } from 'mobx'

// State of the Duplicates tab (refer to /doc/tab_duplicate.md). The
// background owns the key rules, computes the duplicate groups from the live
// browser state and closes tabs; this store keeps what the panel shows and
// sends the user's intent.

export type DuplicateMode = 'groups' | 'rules' | 'options'
export type DuplicateScope = 'all' | 'window'
export type DuplicateKeepPolicy = 'recent' | 'first' | 'last'
// What makes tabs duplicates: the exact URL and title (the safest, the
// default), the exact URL, the exact title, or the key rules.
export type DuplicateMatchMode = 'url-title' | 'url' | 'title' | 'rules'
export type DuplicateRuleAction = 'key' | 'skip'
export type DuplicateMessageStatus = 'idle' | 'loading' | 'success' | 'error'

export const duplicateKeepPolicyDefault: DuplicateKeepPolicy = 'recent'
export const duplicateMatchModeDefault: DuplicateMatchMode = 'url-title'

export const duplicateMatchModeList: { value: DuplicateMatchMode, labelText: string, titleText: string }[] = [
  {
    value: 'url-title',
    labelText: 'URL and Title',
    titleText: 'Tabs are duplicates when both the address and the title are exactly the same. The safest to close in one click'
  },
  {
    value: 'url',
    labelText: 'URL',
    titleText: 'Tabs are duplicates when the address is exactly the same, the #part included'
  },
  {
    value: 'title',
    labelText: 'Title',
    titleText: 'Tabs are duplicates when the title is exactly the same; tabs without a title are left out'
  },
  {
    value: 'rules',
    labelText: 'Key Rules',
    titleText: 'Tabs are duplicates when the key rules give them the same key (Key Rules), e.g. one YouTube video under different addresses'
  }
]

export const duplicateKeepPolicyText: Record<DuplicateKeepPolicy, string> = {
  recent: 'the most recently used tab',
  first: 'the leftmost tab',
  last: 'the rightmost tab'
}

export interface DuplicateRule {
  ruleId: string
  builtinId: string | null
  name: string
  isEnabled: boolean
  urlPattern: string
  ruleAction: DuplicateRuleAction
  keyTemplate: string
}

export interface DuplicateTab {
  tabSourceId: number
  tabIndex: number
  title: string
  url: string
  favIconUrl?: string
  isActive: boolean
  isSelected: boolean
  isPinned: boolean
  groupSourceId: number | null
  windowSourceId: number
  windowIndex: number
  isWindowFocused: boolean
  lastAccessedAtMs?: number | null
}

export interface DuplicateGroup {
  key: string
  ruleNames: string[]
  tabSourceIdKeep: number
  tabSourceIdsExtra: number[]
  tabs: DuplicateTab[]
}

export interface DuplicateCheck {
  matchMode: DuplicateMatchMode
  windowSourceId: number | null
  tabCurrentSourceId: number | null
  tabCountChecked: number
  tabCountSkipped: number
  tabCountNoKey: number
  tabCountExtra: number
  groups: DuplicateGroup[]
  checkedAtMs: number
}

export interface DuplicateRuleTest {
  errorField: 'urlPattern' | 'keyTemplate' | null
  errorText: string | null
  urlResult?: { action: DuplicateRuleAction, key?: string } | null
  tabCountMatched?: number
  groupCount?: number
  tabCountExtra?: number
  urlSampleMatched?: string | null
}

export interface DuplicateRuleEditor {
  // null while making a new rule
  ruleIdEditing: string | null
  draft: DuplicateRule
  // the name used when the name field is left empty
  nameDefault: string
  urlTest: string
  // the test address was typed; until then it follows the open tabs
  isUrlTestTyped: boolean
  test: DuplicateRuleTest | null
  isTesting: boolean
  isSaving: boolean
}

export type DuplicateConfirm =
  | { kind: 'closeAll', tabCount: number, groupCount: number }
  | { kind: 'deleteRule', ruleId: string }
  | { kind: 'restoreBuiltin', countAdded: number, countReset: number }

const checkQueueDelayMs = 150
const ruleTestDelayMs = 200

export class DuplicateStore {
  mode: DuplicateMode = 'groups'
  scope: DuplicateScope = 'all'
  keepPolicy: DuplicateKeepPolicy = duplicateKeepPolicyDefault
  matchMode: DuplicateMatchMode = duplicateMatchModeDefault
  isPinnedProtected = true
  // The Duplicates tab is shown: browser changes re-run the check.
  isVisible = false

  check: DuplicateCheck | null = null
  isChecking = false
  checkTimeoutId: ReturnType<typeof setTimeout> | null = null
  // A running close or rule change; checks run silently beside it.
  action: string | null = null
  messageStatus: DuplicateMessageStatus = 'idle'
  messageText = ''
  confirm: DuplicateConfirm | null = null

  tabIdsSelected: string[] = []
  contentOffsetLeftById = new Map<number, number>()
  // Kept tab chosen by the user per group key, for this popup session.
  tabSourceIdKeepByKey: Record<string, number> = {}

  rules: DuplicateRule[] = []
  rulesBuiltin: DuplicateRule[] = []
  isRulesLoaded = false
  ruleIdSelected: string | null = null
  ruleColWidthById: Record<string, number> = {
    isEnabled: 30,
    name: 175,
    urlPattern: 205,
    keyTemplate: 140
  }
  ruleEditor: DuplicateRuleEditor | null = null
  ruleEditorOpenCount = 0
  ruleTestTimeoutId: ReturnType<typeof setTimeout> | null = null
  ruleTestRequestCount = 0

  constructor() {
    makeAutoObservable(this, {
      checkTimeoutId: false,
      ruleTestTimeoutId: false,
      ruleTestRequestCount: false
    }, { autoBind: true })
  }

  get isBusy() {
    return this.action !== null
  }

  get ruleSelected() {
    return this.rules.find((rule) => rule.ruleId === this.ruleIdSelected) ?? null
  }

  get ruleSelectedIndex() {
    return this.rules.findIndex((rule) => rule.ruleId === this.ruleIdSelected)
  }

  get tabSourceIdsSelected() {
    return this.tabIdsSelected.map(Number).filter(Number.isInteger)
  }

  get groupByKey() {
    return new Map((this.check?.groups ?? []).map((group) => [group.key, group]))
  }

  // Counts of what Restore Built-in Rules would change.
  get builtinRestoreCounts() {
    let countAdded = 0
    let countReset = 0
    for (const builtin of this.rulesBuiltin) {
      const rule = this.rules.find((item) => item.builtinId === builtin.builtinId)
      if (!rule) countAdded += 1
      else if (isRuleChanged(rule, builtin, true)) countReset += 1
    }
    return { countAdded, countReset }
  }

  getRuleBuiltin(builtinId: string | null) {
    if (!builtinId) return null
    return this.rulesBuiltin.find((rule) => rule.builtinId === builtinId) ?? null
  }

  // A built-in rule whose definition (not its on/off state) differs.
  isRuleEdited(rule: DuplicateRule) {
    const builtin = this.getRuleBuiltin(rule.builtinId)
    return builtin !== null && isRuleChanged(rule, builtin, false)
  }

  async init() {
    try {
      const settings = await chrome.storage.sync.get([
        'duplicate_keep_policy',
        'duplicate_pinned_protected',
        'duplicate_match_mode'
      ])
      runInAction(() => {
        this.keepPolicy = getKeepPolicyValid(settings.duplicate_keep_policy)
        this.matchMode = getMatchModeValid(settings.duplicate_match_mode)
        this.isPinnedProtected = settings.duplicate_pinned_protected !== false
      })
    } catch {
      // defaults stay
    }
  }

  dispose() {
    this.clearCheckQueue()
    if (this.ruleTestTimeoutId !== null) clearTimeout(this.ruleTestTimeoutId)
    this.ruleTestTimeoutId = null
  }

  setMessage(status: DuplicateMessageStatus, text: string) {
    this.messageStatus = status
    this.messageText = text
  }

  setVisible(isVisible: boolean) {
    if (this.isVisible === isVisible) return
    this.isVisible = isVisible
    if (!isVisible) {
      this.clearCheckQueue()
      return
    }
    if (!this.isRulesLoaded) void this.loadRules()
    void this.runCheck()
  }

  setMode(mode: unknown) {
    this.mode = mode === 'rules' ? 'rules' : mode === 'options' ? 'options' : 'groups'
    // the message line is shared by the modes; an outcome belongs to its mode
    if (this.action === null) this.setMessage('idle', '')
    if (this.mode === 'groups' && this.isVisible) void this.runCheck()
  }

  handleBrowserStateChanged() {
    if (this.isVisible) this.queueCheck()
  }

  queueCheck() {
    this.clearCheckQueue()
    this.checkTimeoutId = setTimeout(() => {
      this.checkTimeoutId = null
      if (this.isChecking || this.action !== null) {
        this.queueCheck()
        return
      }
      void this.runCheck()
    }, checkQueueDelayMs)
  }

  clearCheckQueue() {
    if (this.checkTimeoutId !== null) clearTimeout(this.checkTimeoutId)
    this.checkTimeoutId = null
  }

  setScope(scope: unknown) {
    const scopeNext: DuplicateScope = scope === 'window' ? 'window' : 'all'
    if (scopeNext === this.scope) return
    this.scope = scopeNext
    this.tabIdsSelected = []
    void this.runCheck()
  }

  async updateSetting(valueId: string, valueNext: unknown) {
    const settings: Record<string, unknown> = {}
    if (valueId === 'duplicate_keep_policy') {
      this.keepPolicy = getKeepPolicyValid(valueNext)
      // a chosen kept tab would hide what the new policy picks
      this.tabSourceIdKeepByKey = {}
      settings.duplicate_keep_policy = this.keepPolicy
    }
    if (valueId === 'duplicate_match_mode') {
      const matchModeNext = getMatchModeValid(valueNext)
      if (matchModeNext === this.matchMode) return
      this.matchMode = matchModeNext
      // the group keys of another mode mean other groups
      this.tabSourceIdKeepByKey = {}
      this.tabIdsSelected = []
      settings.duplicate_match_mode = this.matchMode
    }
    if (valueId === 'duplicate_pinned_protected') {
      this.isPinnedProtected = Boolean(valueNext)
      settings.duplicate_pinned_protected = this.isPinnedProtected
    }
    if (Object.keys(settings).length === 0) return
    await chrome.runtime.sendMessage({ action: 'updateSettings', settings })
    if (this.isVisible) void this.runCheck()
  }

  // Check the live state for duplicates. The current tab and window are those
  // of the browser window the user was in before opening the popup (opening
  // the popup clears the focus flags of the windows).
  async runCheck() {
    if (this.isChecking) {
      this.queueCheck()
      return false
    }
    this.isChecking = true
    try {
      const tabsActive = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
        .catch(() => [] as chrome.tabs.Tab[])
      const tabCurrent = tabsActive[0]
      const windowSourceIdCurrent = Number.isInteger(tabCurrent?.windowId)
        ? tabCurrent.windowId
        : null
      if (this.scope === 'window' && windowSourceIdCurrent === null) {
        throw new Error('The current window cannot be found')
      }
      const response = await chrome.runtime.sendMessage({
        action: 'tabDuplicateFind',
        query: {
          windowSourceId: this.scope === 'window' ? windowSourceIdCurrent : null,
          matchMode: this.matchMode,
          keepPolicy: this.keepPolicy,
          isPinnedProtected: this.isPinnedProtected,
          tabCurrentSourceId: Number.isInteger(tabCurrent?.id) ? tabCurrent.id : null,
          tabSourceIdKeepByKey: { ...this.tabSourceIdKeepByKey }
        }
      })
      if (!response?.success) throw new Error(response?.error ?? 'Duplicate check failed')
      const result = response.result
      runInAction(() => {
        this.check = {
          matchMode: getMatchModeValid(result.matchMode),
          windowSourceId: result.windowSourceId ?? null,
          tabCurrentSourceId: result.tabCurrentSourceId ?? null,
          tabCountChecked: Number(result.tabCountChecked) || 0,
          tabCountSkipped: Number(result.tabCountSkipped) || 0,
          tabCountNoKey: Number(result.tabCountNoKey) || 0,
          tabCountExtra: Number(result.tabCountExtra) || 0,
          groups: (result.groups ?? []) as DuplicateGroup[],
          checkedAtMs: Date.now()
        }
        const tabIdSet = new Set(this.check.groups.flatMap((group) => (
          group.tabs.map((tab) => String(tab.tabSourceId))
        )))
        this.tabIdsSelected = this.tabIdsSelected.filter((tabId) => tabIdSet.has(tabId))
        if (this.messageStatus === 'error' && this.action === null) this.setMessage('idle', '')
      })
      return true
    } catch (error) {
      runInAction(() => {
        this.setMessage('error', getErrorText(error))
      })
      return false
    } finally {
      runInAction(() => {
        this.isChecking = false
      })
    }
  }

  setTabIdsSelected(tabIds: string[]) {
    this.tabIdsSelected = [...tabIds].map(String)
  }

  setContentOffsetLeft(tabSourceId: number, offsetLeft: number) {
    this.contentOffsetLeftById.set(tabSourceId, offsetLeft)
  }

  setTabKept(key: string, tabSourceId: number) {
    this.tabSourceIdKeepByKey = { ...this.tabSourceIdKeepByKey, [key]: tabSourceId }
    void this.runCheck()
  }

  // Make one tab the kept tab of its group and close the group's other tabs.
  async keepOnlyTab(key: string, tabSourceId: number) {
    this.tabSourceIdKeepByKey = { ...this.tabSourceIdKeepByKey, [key]: tabSourceId }
    return this.closeExtras([key])
  }

  openConfirmCloseAll() {
    const check = this.check
    if (!check || check.tabCountExtra === 0) return
    this.confirm = {
      kind: 'closeAll',
      tabCount: check.tabCountExtra,
      groupCount: check.groups.filter((group) => group.tabSourceIdsExtra.length > 0).length
    }
  }

  closeConfirm() {
    if (this.isBusy) return
    this.confirm = null
  }

  async applyConfirm() {
    const confirm = this.confirm
    if (!confirm || this.isBusy) return
    if (confirm.kind === 'closeAll') await this.closeExtras(null)
    if (confirm.kind === 'deleteRule') await this.deleteRule(confirm.ruleId)
    if (confirm.kind === 'restoreBuiltin') await this.restoreBuiltin()
    runInAction(() => {
      this.confirm = null
    })
  }

  // Close the extra tabs of the given groups (null: every group). The
  // background computes the groups again with the options of the shown check,
  // so every group keeps one tab even if tabs changed meanwhile.
  async closeExtras(keys: string[] | null) {
    const check = this.check
    if (!check || this.isBusy) return false
    this.action = 'close'
    this.setMessage('loading', 'Closing duplicate tabs...')
    try {
      const response = await chrome.runtime.sendMessage({
        action: 'tabDuplicateClose',
        query: {
          windowSourceId: check.windowSourceId,
          matchMode: check.matchMode,
          keepPolicy: this.keepPolicy,
          isPinnedProtected: this.isPinnedProtected,
          tabCurrentSourceId: check.tabCurrentSourceId,
          tabSourceIdKeepByKey: { ...this.tabSourceIdKeepByKey },
          keys
        }
      })
      if (!response?.success) throw new Error(response?.error ?? 'Closing duplicate tabs failed')
      const tabCount = response.result?.tabSourceIds?.length ?? 0
      const groupCount = response.result?.groupCount ?? 0
      runInAction(() => {
        this.setMessage('success', tabCount === 0
          ? 'No extra tab to close'
          : `Closed ${countText(tabCount, 'tab')} in ${countText(groupCount, 'group')}`)
      })
      return true
    } catch (error) {
      runInAction(() => {
        this.setMessage('error', getErrorText(error))
      })
      return false
    } finally {
      runInAction(() => {
        this.action = null
      })
      await this.runCheck()
    }
  }

  // Close exactly the given tabs, whatever their group: closing every tab of
  // a group is allowed.
  async closeTabs(tabSourceIds: number[]) {
    if (tabSourceIds.length === 0 || this.isBusy) return false
    this.action = 'close'
    this.setMessage('loading', tabSourceIds.length === 1 ? 'Closing tab...' : `Closing ${tabSourceIds.length} tabs...`)
    try {
      const response = await chrome.runtime.sendMessage({
        action: 'browserTabAction',
        operation: 'close',
        tabSourceIds
      })
      if (!response?.success) throw new Error(response?.error ?? 'Closing tabs failed')
      runInAction(() => {
        this.setMessage('success', `Closed ${countText(tabSourceIds.length, 'tab')}`)
        this.tabIdsSelected = []
      })
      return true
    } catch (error) {
      runInAction(() => {
        this.setMessage('error', getErrorText(error))
      })
      return false
    } finally {
      runInAction(() => {
        this.action = null
      })
      await this.runCheck()
    }
  }

  async activateTab(tabSourceId: number) {
    try {
      const response = await chrome.runtime.sendMessage({
        action: 'browserTabAction',
        operation: 'activate',
        tabSourceId
      })
      if (!response?.success) throw new Error(response?.error ?? 'Opening the tab failed')
    } catch (error) {
      runInAction(() => {
        this.setMessage('error', getErrorText(error))
      })
    }
  }

  // ---- key rules ----

  async loadRules() {
    try {
      const response = await chrome.runtime.sendMessage({ action: 'tabDuplicateRulesGet' })
      if (!response?.success) throw new Error(response?.error ?? 'Loading key rules failed')
      runInAction(() => this.applyRulesResponse(response))
      return true
    } catch (error) {
      runInAction(() => {
        this.setMessage('error', getErrorText(error))
      })
      return false
    }
  }

  applyRulesResponse(response: { rules?: DuplicateRule[], rulesBuiltin?: DuplicateRule[] }) {
    this.rules = response.rules ?? []
    this.rulesBuiltin = response.rulesBuiltin ?? []
    this.isRulesLoaded = true
    if (!this.rules.some((rule) => rule.ruleId === this.ruleIdSelected)) {
      this.ruleIdSelected = null
    }
  }

  setRuleIdSelected(ruleId: string | null) {
    this.ruleIdSelected = ruleId
  }

  setRuleColWidthById(colWidthById: Record<string, number>) {
    this.ruleColWidthById = { ...this.ruleColWidthById, ...colWidthById }
  }

  // Save the whole rule list; the groups are checked again with it.
  async saveRules(rulesNext: DuplicateRule[], successText: string) {
    if (this.isBusy) return false
    this.action = 'rules'
    this.setMessage('loading', 'Saving key rules...')
    try {
      const response = await chrome.runtime.sendMessage({
        action: 'tabDuplicateRulesSave',
        rules: rulesNext
      })
      if (!response?.success) throw new Error(response?.error ?? 'Saving key rules failed')
      runInAction(() => {
        this.applyRulesResponse(response)
        this.setMessage('success', successText)
      })
      return true
    } catch (error) {
      runInAction(() => {
        this.setMessage('error', getErrorText(error))
      })
      return false
    } finally {
      runInAction(() => {
        this.action = null
      })
      if (this.check) void this.runCheck()
    }
  }

  async toggleRuleEnabled(ruleId: string) {
    const rule = this.rules.find((item) => item.ruleId === ruleId)
    if (!rule) return false
    return this.saveRules(
      this.rules.map((item) => item.ruleId === ruleId ? { ...item, isEnabled: !item.isEnabled } : item),
      `Rule "${rule.name}" ${rule.isEnabled ? 'switched off' : 'switched on'}`
    )
  }

  async moveRuleSelected(offset: -1 | 1) {
    const index = this.ruleSelectedIndex
    const indexNext = index + offset
    if (index < 0 || indexNext < 0 || indexNext >= this.rules.length) return false
    const rulesNext = [...this.rules]
    const [rule] = rulesNext.splice(index, 1)
    rulesNext.splice(indexNext, 0, rule)
    return this.saveRules(rulesNext, `Rule "${rule.name}" moved ${offset < 0 ? 'up' : 'down'}`)
  }

  openConfirmDeleteRule() {
    const rule = this.ruleSelected
    if (!rule) return
    this.confirm = { kind: 'deleteRule', ruleId: rule.ruleId }
  }

  async deleteRule(ruleId: string) {
    const rule = this.rules.find((item) => item.ruleId === ruleId)
    if (!rule) return false
    return this.saveRules(
      this.rules.filter((item) => item.ruleId !== ruleId),
      `Rule "${rule.name}" deleted`
    )
  }

  openConfirmRestoreBuiltin() {
    const { countAdded, countReset } = this.builtinRestoreCounts
    if (countAdded + countReset === 0) return
    this.confirm = { kind: 'restoreBuiltin', countAdded, countReset }
  }

  async restoreBuiltin(builtinIds: string[] | null = null) {
    if (this.isBusy) return false
    this.action = 'rules'
    this.setMessage('loading', 'Restoring built-in rules...')
    try {
      const response = await chrome.runtime.sendMessage({
        action: 'tabDuplicateRulesRestoreBuiltin',
        builtinIds
      })
      if (!response?.success) throw new Error(response?.error ?? 'Restoring built-in rules failed')
      runInAction(() => {
        this.applyRulesResponse(response)
        const parts = []
        if (response.countAdded) parts.push(`${countText(response.countAdded, 'rule')} brought back`)
        if (response.countReset) parts.push(`${countText(response.countReset, 'rule')} reset`)
        this.setMessage('success', parts.length > 0
          ? `Built-in rules restored: ${parts.join(', ')}`
          : 'Built-in rules are already as shipped')
      })
      return true
    } catch (error) {
      runInAction(() => {
        this.setMessage('error', getErrorText(error))
      })
      return false
    } finally {
      runInAction(() => {
        this.action = null
      })
      if (this.check) void this.runCheck()
    }
  }

  // ---- rule editor ----

  async openRuleEditor(ruleId: string | null) {
    const rule = ruleId === null ? null : this.rules.find((item) => item.ruleId === ruleId)
    if (ruleId !== null && !rule) return
    const nameDefault = rule?.name ?? `Rule ${this.rules.length + 1}`
    this.ruleEditor = {
      ruleIdEditing: rule?.ruleId ?? null,
      draft: rule
        ? { ...rule }
        : {
          ruleId: '',
          builtinId: null,
          name: '',
          isEnabled: true,
          urlPattern: '',
          ruleAction: 'key',
          keyTemplate: ''
        },
      nameDefault,
      urlTest: '',
      isUrlTestTyped: false,
      test: null,
      isTesting: false,
      isSaving: false
    }
    this.ruleEditorOpenCount += 1
    // The test URL starts as an open tab the rule matches, else the current tab.
    const [response, tabsActive] = await Promise.all([
      this.requestRuleTest(),
      chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => [] as chrome.tabs.Tab[])
    ])
    runInAction(() => {
      const editor = this.ruleEditor
      if (!editor || editor.urlTest) return
      editor.urlTest = response?.urlSampleMatched ?? tabsActive[0]?.url ?? ''
    })
    this.queueRuleTest(0)
  }

  closeRuleEditor() {
    if (this.ruleEditor?.isSaving) return
    this.ruleEditor = null
    if (this.ruleTestTimeoutId !== null) clearTimeout(this.ruleTestTimeoutId)
    this.ruleTestTimeoutId = null
  }

  setRuleDraft(changes: Partial<DuplicateRule>) {
    const editor = this.ruleEditor
    if (!editor) return
    editor.draft = { ...editor.draft, ...changes }
    this.queueRuleTest()
  }

  setRuleUrlTest(url: string) {
    const editor = this.ruleEditor
    if (!editor) return
    editor.urlTest = url
    editor.isUrlTestTyped = true
    this.queueRuleTest()
  }

  // Put the shipped definition of a built-in rule back into the draft.
  restoreRuleDraftBuiltin() {
    const editor = this.ruleEditor
    const builtin = this.getRuleBuiltin(editor?.draft.builtinId ?? null)
    if (!editor || !builtin) return
    editor.draft = {
      ...editor.draft,
      name: builtin.name,
      urlPattern: builtin.urlPattern,
      ruleAction: builtin.ruleAction,
      keyTemplate: builtin.keyTemplate
    }
    this.queueRuleTest(0)
  }

  queueRuleTest(delayMs = ruleTestDelayMs) {
    if (this.ruleTestTimeoutId !== null) clearTimeout(this.ruleTestTimeoutId)
    this.ruleTestTimeoutId = setTimeout(() => {
      this.ruleTestTimeoutId = null
      void this.runRuleTest()
    }, delayMs)
  }

  async requestRuleTest(): Promise<DuplicateRuleTest | null> {
    const editor = this.ruleEditor
    if (!editor) return null
    try {
      const response = await chrome.runtime.sendMessage({
        action: 'tabDuplicateRuleTest',
        rule: { ...editor.draft, name: editor.draft.name || editor.nameDefault },
        url: editor.urlTest
      })
      if (!response?.success) throw new Error(response?.error ?? 'Testing the rule failed')
      return response.result as DuplicateRuleTest
    } catch (error) {
      return { errorField: null, errorText: getErrorText(error) }
    }
  }

  async runRuleTest() {
    const editor = this.ruleEditor
    if (!editor) return
    this.ruleTestRequestCount += 1
    const requestCount = this.ruleTestRequestCount
    editor.isTesting = true
    const result = await this.requestRuleTest()
    runInAction(() => {
      // a later edit started a newer test; this answer is stale
      if (this.ruleEditor !== editor || requestCount !== this.ruleTestRequestCount) return
      editor.test = result
      editor.isTesting = false
      // an address not typed by the user moves to an open tab the rule matches
      const urlSample = result?.urlSampleMatched ?? null
      if (
        !editor.isUrlTestTyped &&
        result?.urlResult === null &&
        urlSample !== null &&
        urlSample !== editor.urlTest
      ) {
        editor.urlTest = urlSample
        this.queueRuleTest(0)
      }
    })
  }

  get ruleEditorSaveWhy(): string | null {
    const editor = this.ruleEditor
    if (!editor) return 'No rule is being edited'
    if (editor.isSaving) return 'Saving...'
    if (!editor.draft.urlPattern) return 'Enter a URL pattern first'
    if (editor.draft.ruleAction === 'key' && !editor.draft.keyTemplate) {
      return 'Enter a key, or choose "Skip the tab"'
    }
    if (editor.isTesting || editor.test === null) return 'Checking the rule...'
    if (editor.test.errorText) return 'Fix the error shown in the form first'
    return null
  }

  // A new rule goes above the selected rule, or first when none is selected:
  // the first rule that matches decides, and the last built-in rule matches
  // every address.
  async saveRuleEditor() {
    const editor = this.ruleEditor
    if (!editor || this.ruleEditorSaveWhy !== null) return false
    const ruleSaved = { ...editor.draft, name: editor.draft.name.trim() || editor.nameDefault }
    let rulesNext: DuplicateRule[]
    if (editor.ruleIdEditing === null) {
      const index = Math.max(0, this.ruleSelectedIndex)
      rulesNext = [...this.rules]
      rulesNext.splice(index, 0, { ...ruleSaved, ruleId: '' })
    } else {
      rulesNext = this.rules.map((rule) => rule.ruleId === editor.ruleIdEditing ? ruleSaved : rule)
    }
    editor.isSaving = true
    const ruleIdsBefore = new Set(this.rules.map((rule) => rule.ruleId))
    const isSaved = await this.saveRules(
      rulesNext,
      editor.ruleIdEditing === null ? `Rule "${ruleSaved.name}" added` : `Rule "${ruleSaved.name}" saved`
    )
    runInAction(() => {
      if (this.ruleEditor === editor) editor.isSaving = false
      if (!isSaved) return
      if (editor.ruleIdEditing === null) {
        this.ruleIdSelected = this.rules.find((rule) => !ruleIdsBefore.has(rule.ruleId))?.ruleId
          ?? this.ruleIdSelected
      }
      this.closeRuleEditor()
    })
    return isSaved
  }
}

function isRuleChanged(rule: DuplicateRule, builtin: DuplicateRule, isEnabledCompared: boolean) {
  return (
    rule.name !== builtin.name ||
    rule.urlPattern !== builtin.urlPattern ||
    rule.ruleAction !== builtin.ruleAction ||
    rule.keyTemplate !== builtin.keyTemplate ||
    (isEnabledCompared && rule.isEnabled !== builtin.isEnabled)
  )
}

function getMatchModeValid(value: unknown): DuplicateMatchMode {
  return duplicateMatchModeList.some((item) => item.value === value)
    ? value as DuplicateMatchMode
    : duplicateMatchModeDefault
}

function getKeepPolicyValid(value: unknown): DuplicateKeepPolicy {
  return value === 'first' || value === 'last' || value === 'recent'
    ? value
    : duplicateKeepPolicyDefault
}

function getErrorText(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

export function countText(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

// A clock time with its zone, like 12:03:04 +09.
export function getTimeTextWithZone(timeMs: number) {
  const date = new Date(timeMs)
  const part = (value: number) => String(value).padStart(2, '0')
  const offsetMinute = -date.getTimezoneOffset()
  const zoneSign = offsetMinute >= 0 ? '+' : '-'
  const zoneHour = part(Math.floor(Math.abs(offsetMinute) / 60))
  const zoneMinute = Math.abs(offsetMinute) % 60
  return `${part(date.getHours())}:${part(date.getMinutes())}:${part(date.getSeconds())} ` +
    `${zoneSign}${zoneHour}${zoneMinute ? `:${part(zoneMinute)}` : ''}`
}
