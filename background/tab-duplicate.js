(() => {
  // Duplicate tab detection (refer to /doc/tab_duplicate.md).
  //
  // A key rule maps a tab URL to a comparison key. Rules are tried in order;
  // the first enabled rule whose URL pattern matches decides: it either gives
  // the key, or (rule action 'skip') leaves the tab out of detection. Tabs with
  // the same key form one duplicate group. In each group one tab is the kept
  // tab; the others are the extra tabs that the close actions remove.
  //
  // Rules are data, not code: extension pages and the background cannot run
  // eval or new Function under Manifest V3, so a rule is a regular expression
  // plus a key template instead of a JavaScript function.
  const api = globalThis.TabSnapshot
  if (api.isTabDuplicateRegistered) return
  api.isTabDuplicateRegistered = true

  const rulesStorageKey = 'tabDuplicateRulesV1'
  const keepPolicies = ['recent', 'first', 'last']
  // What makes two tabs duplicates: the exact URL and title, the exact URL,
  // the exact title, or the key rules.
  const matchModes = ['url-title', 'url', 'title', 'rules']
  const matchModeDefault = 'url-title'
  const ruleActions = ['key', 'skip']
  // Placeholders naming a part of the parsed URL. A named capture group must
  // not use one of these names.
  const urlPartNames = ['href', 'origin', 'host', 'path', 'search', 'hash']
  const ruleNameLengthMax = 80
  const rulePatternLengthMax = 2000
  const ruleCountMax = 200

  // Built-in rules, in their default order. builtinId is the stable identity
  // of a definition: a stored copy may be edited, disabled or deleted, and is
  // restored from this list. The last one is the general fallback.
  const rulesBuiltin = [
    {
      builtinId: 'youtube-video',
      name: 'YouTube video',
      isEnabled: true,
      urlPattern: '^https?://(?:(?:www|m|music)\\.)?(?:youtube\\.com/(?:watch\\?(?:[^#]*&)?v=|shorts/|embed/|live/)|youtu\\.be/)([\\w-]{11})',
      ruleAction: 'key',
      keyTemplate: 'youtube:{1}'
    },
    {
      builtinId: 'bilibili-video',
      name: 'Bilibili video part',
      isEnabled: true,
      urlPattern: '^https?://(?:(?:www|m)\\.)?bilibili\\.com/video/(BV\\w+|av\\d+)',
      ruleAction: 'key',
      keyTemplate: 'bilibili:{1}:p{query.p|1}'
    },
    {
      builtinId: 'x-post',
      name: 'X (Twitter) post',
      isEnabled: true,
      urlPattern: '^https?://(?:(?:www|mobile)\\.)?(?:twitter|x)\\.com/[^/?#]+/status/(\\d+)',
      ruleAction: 'key',
      keyTemplate: 'x-post:{1}'
    },
    {
      builtinId: 'amazon-product',
      name: 'Amazon product',
      isEnabled: true,
      urlPattern: '^https?://(?:www\\.)?amazon\\.([a-z.]+)/(?:[^?#]*/)?(?:dp|gp/product)/([A-Z0-9]{10})',
      ruleAction: 'key',
      keyTemplate: 'amazon.{1}:{2}'
    },
    {
      builtinId: 'arxiv-paper',
      name: 'arXiv paper (any version, abstract or PDF)',
      isEnabled: true,
      urlPattern: '^https?://(?:www\\.)?arxiv\\.org/(?:abs|pdf|html)/(\\d{4}\\.\\d{4,5})',
      ruleAction: 'key',
      keyTemplate: 'arxiv:{1}'
    },
    {
      builtinId: 'wikipedia-article',
      name: 'Wikipedia article (desktop or mobile)',
      isEnabled: true,
      urlPattern: '^https?://([a-z-]+)\\.(?:m\\.)?wikipedia\\.org/wiki/([^?#]+)',
      ruleAction: 'key',
      keyTemplate: 'wikipedia:{1}:{2}'
    },
    {
      builtinId: 'browser-page',
      name: 'Browser and extension pages',
      isEnabled: false,
      urlPattern: '^(?:chrome|edge|brave|about|moz-extension|chrome-extension):',
      ruleAction: 'skip',
      keyTemplate: ''
    },
    {
      builtinId: 'address-without-fragment',
      name: 'Same address, ignoring the #part',
      isEnabled: true,
      urlPattern: '^([^#]+)',
      ruleAction: 'key',
      keyTemplate: '{1}'
    }
  ]
  const builtinById = new Map(rulesBuiltin.map((rule) => [rule.builtinId, rule]))
  const builtinFields = ['name', 'isEnabled', 'urlPattern', 'ruleAction', 'keyTemplate']

  let rulesCache = null
  let rulesCacheLoading = null

  api.tabDuplicateRulesBuiltin = rulesBuiltin

  api.createTabDuplicateRuleId = () => {
    const values = crypto.getRandomValues(new Uint32Array(2))
    return `${values[0].toString(36)}${values[1].toString(36)}`.slice(0, 10)
  }

  // Parse a key template into literal parts and placeholders. A placeholder is
  // {name} or {name|fallback}; '{{' and '}}' are literal braces.
  api.parseTabDuplicateKeyTemplate = (template) => {
    const parts = []
    let literal = ''
    let index = 0
    const text = String(template ?? '')
    while (index < text.length) {
      const char = text[index]
      if ((char === '{' || char === '}') && text[index + 1] === char) {
        literal += char
        index += 2
        continue
      }
      if (char === '}') throw new Error('Unmatched "}" in the key. Write "}}" for a brace')
      if (char !== '{') {
        literal += char
        index += 1
        continue
      }
      const indexEnd = text.indexOf('}', index + 1)
      if (indexEnd < 0) throw new Error('Unclosed "{" in the key. Write "{{" for a brace')
      const body = text.slice(index + 1, indexEnd)
      const indexPipe = body.indexOf('|')
      const name = (indexPipe < 0 ? body : body.slice(0, indexPipe)).trim()
      if (!name) throw new Error('Empty placeholder "{}" in the key')
      if (literal) parts.push({ literal })
      literal = ''
      parts.push({ name, fallback: indexPipe < 0 ? null : body.slice(indexPipe + 1) })
      index = indexEnd + 1
    }
    if (literal) parts.push({ literal })
    return parts
  }

  // Compile one rule. Returns { rule, regex, parts } or throws an error whose
  // field tells which input of the rule is wrong.
  api.compileTabDuplicateRule = (rule) => {
    let regex
    try {
      if (!rule.urlPattern) throw new Error('The URL pattern is empty')
      if (rule.urlPattern.length > rulePatternLengthMax) {
        throw new Error(`The URL pattern is longer than ${rulePatternLengthMax} characters`)
      }
      regex = new RegExp(rule.urlPattern)
    } catch (error) {
      throw getFieldError('urlPattern', error)
    }
    if (rule.ruleAction === 'skip') return { rule, regex, parts: [] }
    let parts
    try {
      if (!rule.keyTemplate) {
        throw new Error('The key is empty. Choose "Skip the tab" to leave matched tabs out')
      }
      parts = api.parseTabDuplicateKeyTemplate(rule.keyTemplate)
      // An empty alternative makes the pattern match '', which reveals its
      // group count and group names without knowing a matching URL.
      const matchEmpty = new RegExp(`${rule.urlPattern}|`).exec('')
      const groupCount = matchEmpty.length - 1
      const groupNames = new Set(Object.keys(matchEmpty.groups ?? {}))
      for (const name of groupNames) {
        if (urlPartNames.includes(name)) {
          throw new Error(`The group name "${name}" is reserved for a URL part`)
        }
      }
      for (const part of parts) {
        if (part.name === undefined) continue
        const name = part.name
        if (/^\d+$/.test(name)) {
          if (Number(name) > groupCount) {
            throw new Error(
              `{${name}} needs group ${name}, but the pattern has ${groupCount} group${groupCount === 1 ? '' : 's'}`
            )
          }
          continue
        }
        if (name.startsWith('query.')) {
          if (name.length === 'query.'.length) throw new Error('{query.} needs a parameter name')
          continue
        }
        if (urlPartNames.includes(name) || groupNames.has(name)) continue
        throw new Error(
          `Unknown placeholder {${name}}. Use a group number, a group name, ` +
          `${urlPartNames.map((item) => `{${item}}`).join(' ')} or {query.name}`
        )
      }
    } catch (error) {
      throw getFieldError('keyTemplate', error)
    }
    return { rule, regex, parts }
  }

  // Apply one compiled rule to one URL:
  // - null: the rule does not decide, the next rule is tried
  // - { action: 'skip' }: the tab is left out of detection
  // - { action: 'key', key }: the comparison key
  // A placeholder without a fallback that resolves empty makes the rule not
  // decide, so 'youtube:{query.v}' does not apply to a page without v.
  api.applyTabDuplicateRule = (compiled, url) => {
    const match = compiled.regex.exec(url)
    if (!match) return null
    if (compiled.rule.ruleAction === 'skip') return { action: 'skip' }
    let urlParsed
    let key = ''
    for (const part of compiled.parts) {
      if (part.name === undefined) {
        key += part.literal
        continue
      }
      if (urlParsed === undefined) urlParsed = parseUrl(url)
      const value = getPlaceholderValue(part.name, match, urlParsed)
      if (value) {
        key += value
        continue
      }
      if (part.fallback === null) return null
      key += part.fallback
    }
    return key ? { action: 'key', key } : null
  }

  // The first enabled rule that decides gives the result; null when no rule
  // decides (the tab has no key and is never a duplicate).
  api.getTabDuplicateKey = (rulesCompiled, url) => {
    for (const compiled of rulesCompiled) {
      const result = api.applyTabDuplicateRule(compiled, url)
      if (result) return { ...result, ruleId: compiled.rule.ruleId }
    }
    return null
  }

  // The key of a tab in a simple match mode: the exact URL and title, the
  // exact URL or the exact title. A URL has no line break, so the parts
  // joined by one cannot run into each other. A tab without the compared
  // value (no title yet, no URL) has no key.
  api.getTabDuplicateKeySimple = (matchMode, tab) => {
    const url = String(tab.url ?? '')
    const title = String(tab.title ?? '')
    if (matchMode === 'url') return url ? `url\n${url}` : null
    if (matchMode === 'title') return title ? `title\n${title}` : null
    return url ? `url-title\n${url}\n${title}` : null
  }

  // Normalize one stored or submitted rule. Unknown builtinIds are dropped;
  // an empty name becomes the default name shown by the popup.
  api.normalizeTabDuplicateRule = (ruleInput = {}, index = 0) => ({
    ruleId: /^[0-9a-z]{4,24}$/.test(String(ruleInput.ruleId ?? ''))
      ? String(ruleInput.ruleId)
      : api.createTabDuplicateRuleId(),
    builtinId: builtinById.has(ruleInput.builtinId) ? ruleInput.builtinId : null,
    name: String(ruleInput.name ?? '').trim().slice(0, ruleNameLengthMax) || `Rule ${index + 1}`,
    isEnabled: ruleInput.isEnabled !== false,
    urlPattern: String(ruleInput.urlPattern ?? ''),
    ruleAction: ruleActions.includes(ruleInput.ruleAction) ? ruleInput.ruleAction : 'key',
    keyTemplate: String(ruleInput.keyTemplate ?? '')
  })

  api.getTabDuplicateRules = async () => {
    const cache = await getRulesCache()
    return api.cloneValue(cache.rules)
  }

  // Replace the whole rule list. Every rule must compile; the first error is
  // reported with the rule's name and nothing is saved.
  api.saveTabDuplicateRules = async (rulesInput) => {
    if (!Array.isArray(rulesInput)) throw new Error('A rule list is required')
    if (rulesInput.length > ruleCountMax) throw new Error(`At most ${ruleCountMax} rules are allowed`)
    const rules = rulesInput.map((rule, index) => api.normalizeTabDuplicateRule(rule, index))
    const ruleIdSet = new Set()
    for (const rule of rules) {
      if (ruleIdSet.has(rule.ruleId)) rule.ruleId = api.createTabDuplicateRuleId()
      ruleIdSet.add(rule.ruleId)
      try {
        api.compileTabDuplicateRule(rule)
      } catch (error) {
        throw new Error(`Rule "${rule.name}": ${api.toErrorText(error)}`)
      }
    }
    await writeRules(rules)
    return api.cloneValue(rules)
  }

  // Restore built-in rules: an edited one gets its original definition back in
  // its place, a deleted one is inserted at its default place. Custom rules are
  // kept. builtinIds limits the restore; absent means every built-in rule.
  api.restoreTabDuplicateRulesBuiltin = async (builtinIds = null) => {
    const builtinIdSet = Array.isArray(builtinIds) ? new Set(builtinIds) : null
    let rules = api.cloneValue((await getRulesCache()).rules)
    let countAdded = 0
    let countReset = 0
    for (const builtin of rulesBuiltin) {
      if (builtinIdSet && !builtinIdSet.has(builtin.builtinId)) continue
      const rule = rules.find((item) => item.builtinId === builtin.builtinId)
      if (!rule) {
        rules = insertBuiltinAtDefaultPlace(rules, builtin)
        countAdded += 1
        continue
      }
      if (builtinFields.some((field) => rule[field] !== builtin[field])) {
        Object.assign(rule, pickBuiltinFields(builtin))
        countReset += 1
      }
    }
    await writeRules(rules)
    return { rules: api.cloneValue(rules), countAdded, countReset }
  }

  // Try one rule alone, as it is being edited, without saving it: its result
  // for one URL, and what it would do to the open tabs.
  api.testTabDuplicateRule = async ({ rule: ruleInput, url } = {}) => {
    const rule = api.normalizeTabDuplicateRule(ruleInput)
    let compiled
    try {
      compiled = api.compileTabDuplicateRule(rule)
    } catch (error) {
      return {
        errorField: error.field ?? 'urlPattern',
        errorText: api.toErrorText(error)
      }
    }
    const state = await api.ensureBrowserState()
    const countByKey = new Map()
    let tabCountMatched = 0
    let urlSampleMatched = null
    for (const windowItem of state.windows) {
      for (const tab of windowItem.tabs) {
        const result = api.applyTabDuplicateRule(compiled, tab.url)
        if (!result) continue
        tabCountMatched += 1
        if (urlSampleMatched === null) urlSampleMatched = tab.url
        if (result.action === 'key') {
          countByKey.set(result.key, (countByKey.get(result.key) ?? 0) + 1)
        }
      }
    }
    const groupSizes = [...countByKey.values()].filter((count) => count > 1)
    return {
      errorField: null,
      errorText: null,
      urlResult: typeof url === 'string' && url ? api.applyTabDuplicateRule(compiled, url) : null,
      tabCountMatched,
      groupCount: groupSizes.length,
      tabCountExtra: groupSizes.reduce((sum, count) => sum + count - 1, 0),
      urlSampleMatched
    }
  }

  // Find the duplicate groups of the live state.
  // query.windowSourceId: limit detection to one window (absent: all windows)
  // query.matchMode: 'url-title' | 'url' | 'title' | 'rules' (default 'url-title')
  // query.keepPolicy: 'recent' | 'first' | 'last', refer to chooseTabKept
  // query.isPinnedProtected: pinned tabs are never extra tabs (default true)
  // query.tabCurrentSourceId: the tab the user is on; the popup knows it more
  //   reliably than the focus flags of the state while it is open
  // query.tabSourceIdKeepByKey: the kept tab chosen by the user per group key
  api.findTabDuplicates = async (query = {}) => {
    const options = getFindOptions(query)
    const [state, cache] = await Promise.all([api.ensureBrowserState(), getRulesCache()])
    const tabCurrentSourceId = options.tabCurrentSourceId ?? state.tabFocusedSourceId ?? null
    const ruleById = new Map(cache.rules.map((rule) => [rule.ruleId, rule]))
    const groupByKey = new Map()
    let tabCountChecked = 0
    let tabCountSkipped = 0
    let tabCountNoKey = 0
    for (const windowItem of state.windows) {
      if (
        options.windowSourceId !== null &&
        windowItem.windowSourceId !== options.windowSourceId
      ) continue
      for (const tab of windowItem.tabs) {
        tabCountChecked += 1
        let result = null
        if (options.matchMode === 'rules') {
          result = api.getTabDuplicateKey(cache.rulesCompiled, tab.url)
        } else {
          const key = api.getTabDuplicateKeySimple(options.matchMode, tab)
          result = key === null ? null : { action: 'key', key, ruleId: null }
        }
        if (!result) {
          tabCountNoKey += 1
          continue
        }
        if (result.action === 'skip') {
          tabCountSkipped += 1
          continue
        }
        let group = groupByKey.get(result.key)
        if (!group) {
          group = { key: result.key, ruleIds: [], tabs: [] }
          groupByKey.set(result.key, group)
        }
        if (result.ruleId !== null && !group.ruleIds.includes(result.ruleId)) {
          group.ruleIds.push(result.ruleId)
        }
        group.tabs.push({
          ...tab,
          windowSourceId: windowItem.windowSourceId,
          windowIndex: windowItem.windowIndex,
          isWindowFocused: windowItem.isFocused,
          ruleId: result.ruleId
        })
      }
    }
    const groups = []
    for (const group of groupByKey.values()) {
      if (group.tabs.length < 2) continue
      const tabKept = chooseTabKept(group.tabs, {
        keepPolicy: options.keepPolicy,
        tabCurrentSourceId,
        tabSourceIdKeep: options.tabSourceIdKeepByKey[group.key]
      })
      groups.push({
        key: group.key,
        ruleNames: group.ruleIds.map((ruleId) => ruleById.get(ruleId)?.name ?? ''),
        tabSourceIdKeep: tabKept.tabSourceId,
        tabSourceIdsExtra: group.tabs
          .filter((tab) => (
            tab.tabSourceId !== tabKept.tabSourceId &&
            !(options.isPinnedProtected && tab.isPinned)
          ))
          .map((tab) => tab.tabSourceId),
        tabs: group.tabs
      })
    }
    return {
      stateId: state.stateId,
      stateRevision: state.stateRevision,
      windowSourceId: options.windowSourceId,
      matchMode: options.matchMode,
      keepPolicy: options.keepPolicy,
      isPinnedProtected: options.isPinnedProtected,
      tabCurrentSourceId,
      tabCountChecked,
      tabCountSkipped,
      tabCountNoKey,
      tabCountExtra: groups.reduce((sum, group) => sum + group.tabSourceIdsExtra.length, 0),
      groups
    }
  }

  // Close the extra tabs of some or all groups. The groups are computed again
  // from the live state at this moment with the same options, so a tab whose
  // URL changed, or a kept tab that was closed meanwhile, never leads to
  // closing a tab that is no longer a duplicate: every group keeps one tab.
  // query.keys: group keys to act on (absent: every group)
  api.closeTabDuplicates = async (query = {}) => {
    const found = await api.findTabDuplicates(query)
    const keySet = Array.isArray(query.keys) ? new Set(query.keys.map(String)) : null
    const groupsActed = found.groups.filter((group) => (
      (keySet === null || keySet.has(group.key)) && group.tabSourceIdsExtra.length > 0
    ))
    const tabSourceIds = groupsActed.flatMap((group) => group.tabSourceIdsExtra)
    if (tabSourceIds.length > 0) await chrome.tabs.remove(tabSourceIds)
    return {
      tabSourceIds,
      groupCount: groupsActed.length
    }
  }

  api.runTabDuplicateCommand = async (message) => {
    if (message.action === 'tabDuplicateRulesGet') {
      return {
        success: true,
        rules: await api.getTabDuplicateRules(),
        rulesBuiltin: api.cloneValue(rulesBuiltin)
      }
    }
    if (message.action === 'tabDuplicateRulesSave') {
      return {
        success: true,
        rules: await api.saveTabDuplicateRules(message.rules),
        rulesBuiltin: api.cloneValue(rulesBuiltin)
      }
    }
    if (message.action === 'tabDuplicateRulesRestoreBuiltin') {
      const restored = await api.restoreTabDuplicateRulesBuiltin(message.builtinIds ?? null)
      return {
        success: true,
        ...restored,
        rulesBuiltin: api.cloneValue(rulesBuiltin)
      }
    }
    if (message.action === 'tabDuplicateRuleTest') {
      return { success: true, result: await api.testTabDuplicateRule(message) }
    }
    if (message.action === 'tabDuplicateFind') {
      return { success: true, result: await api.findTabDuplicates(message.query) }
    }
    if (message.action === 'tabDuplicateClose') {
      return { success: true, result: await api.closeTabDuplicates(message.query) }
    }
    throw new Error('Unsupported duplicate tab action')
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!String(message?.action ?? '').startsWith('tabDuplicate')) return false
    api.runTabDuplicateCommand(message)
      .then((response) => sendResponse(response))
      .catch((error) => sendResponse({ success: false, error: api.toErrorText(error) }))
    return true
  })

  function getFieldError(field, error) {
    const errorField = new Error(error instanceof Error ? error.message : String(error))
    errorField.field = field
    return errorField
  }

  function parseUrl(url) {
    try {
      return new URL(url)
    } catch {
      return null
    }
  }

  function getPlaceholderValue(name, match, urlParsed) {
    if (/^\d+$/.test(name)) return match[Number(name)] ?? ''
    if (name.startsWith('query.')) {
      return urlParsed?.searchParams.get(name.slice('query.'.length)) ?? ''
    }
    if (urlPartNames.includes(name)) {
      if (!urlParsed) return ''
      if (name === 'href') return urlParsed.href
      if (name === 'origin') return urlParsed.origin === 'null' ? '' : urlParsed.origin
      if (name === 'host') return urlParsed.hostname
      if (name === 'path') return urlParsed.pathname
      if (name === 'search') return urlParsed.search
      return urlParsed.hash
    }
    return match.groups?.[name] ?? ''
  }

  function getFindOptions(query) {
    const tabSourceIdKeepByKey = {}
    for (const [key, value] of Object.entries(query.tabSourceIdKeepByKey ?? {})) {
      if (Number.isInteger(value)) tabSourceIdKeepByKey[key] = value
    }
    return {
      windowSourceId: Number.isInteger(query.windowSourceId) ? query.windowSourceId : null,
      matchMode: matchModes.includes(query.matchMode) ? query.matchMode : matchModeDefault,
      keepPolicy: keepPolicies.includes(query.keepPolicy) ? query.keepPolicy : 'recent',
      isPinnedProtected: query.isPinnedProtected !== false,
      tabCurrentSourceId: Number.isInteger(query.tabCurrentSourceId)
        ? query.tabCurrentSourceId
        : null,
      tabSourceIdKeepByKey
    }
  }

  // The kept tab of one group: the tab the user chose, else the first by
  // these ranks: the current tab, a pinned tab, a tab active in its window,
  // then the keep policy (most recently used, leftmost or rightmost; windows
  // count in their order, so "leftmost" means the first window first).
  function chooseTabKept(tabs, { keepPolicy, tabCurrentSourceId, tabSourceIdKeep }) {
    const tabChosen = tabs.find((tab) => tab.tabSourceId === tabSourceIdKeep)
    if (tabChosen) return tabChosen
    const getPositionOrder = (tabA, tabB) => (
      tabA.windowIndex - tabB.windowIndex || tabA.tabIndex - tabB.tabIndex
    )
    const getRanks = (tab) => [
      tab.tabSourceId === tabCurrentSourceId ? 0 : 1,
      tab.isPinned ? 0 : 1,
      tab.isActive ? 0 : 1
    ]
    return [...tabs].sort((tabA, tabB) => {
      const ranksA = getRanks(tabA)
      const ranksB = getRanks(tabB)
      for (let index = 0; index < ranksA.length; index += 1) {
        if (ranksA[index] !== ranksB[index]) return ranksA[index] - ranksB[index]
      }
      if (keepPolicy === 'recent') {
        const accessedA = Number.isFinite(tabA.lastAccessedAtMs) ? tabA.lastAccessedAtMs : -Infinity
        const accessedB = Number.isFinite(tabB.lastAccessedAtMs) ? tabB.lastAccessedAtMs : -Infinity
        if (accessedA !== accessedB) return accessedB - accessedA
        return getPositionOrder(tabA, tabB)
      }
      if (keepPolicy === 'last') return getPositionOrder(tabB, tabA)
      return getPositionOrder(tabA, tabB)
    })[0]
  }

  function pickBuiltinFields(builtin) {
    return Object.fromEntries(builtinFields.map((field) => [field, builtin[field]]))
  }

  function createRuleOfBuiltin(builtin) {
    return {
      ruleId: api.createTabDuplicateRuleId(),
      builtinId: builtin.builtinId,
      ...pickBuiltinFields(builtin)
    }
  }

  // Insert a built-in rule before the next built-in rule of the default order
  // that the list holds, else after the previous one, else at the end.
  function insertBuiltinAtDefaultPlace(rules, builtin) {
    const indexDefault = rulesBuiltin.indexOf(builtin)
    const ruleNew = createRuleOfBuiltin(builtin)
    for (const builtinNext of rulesBuiltin.slice(indexDefault + 1)) {
      const index = rules.findIndex((rule) => rule.builtinId === builtinNext.builtinId)
      if (index >= 0) return [...rules.slice(0, index), ruleNew, ...rules.slice(index)]
    }
    for (const builtinPrev of rulesBuiltin.slice(0, indexDefault).reverse()) {
      const index = rules.findIndex((rule) => rule.builtinId === builtinPrev.builtinId)
      if (index >= 0) return [...rules.slice(0, index + 1), ruleNew, ...rules.slice(index + 1)]
    }
    return [...rules, ruleNew]
  }

  async function writeRules(rules) {
    await chrome.storage.local.set({
      [rulesStorageKey]: {
        schemaVersion: 1,
        rules,
        // A built-in rule added by a later version is inserted once into a
        // stored list; one the user deleted stays deleted.
        builtinIdsSeen: rulesBuiltin.map((rule) => rule.builtinId)
      }
    })
    rulesCache = buildRulesCache(rules)
  }

  function buildRulesCache(rules) {
    const rulesCompiled = []
    for (const rule of rules) {
      if (!rule.isEnabled) continue
      try {
        rulesCompiled.push(api.compileTabDuplicateRule(rule))
      } catch {
        // A stored rule that no longer compiles takes no part; the editor
        // shows its error when it is opened.
      }
    }
    return { rules, rulesCompiled }
  }

  // The first read stores the default list, so rule IDs stay the same across
  // background restarts. Concurrent first reads share one load.
  function getRulesCache() {
    if (rulesCache) return Promise.resolve(rulesCache)
    if (!rulesCacheLoading) {
      rulesCacheLoading = loadRules().finally(() => {
        rulesCacheLoading = null
      })
    }
    return rulesCacheLoading
  }

  async function loadRules() {
    const result = await chrome.storage.local.get(rulesStorageKey)
    const stored = result?.[rulesStorageKey]
    if (!stored || !Array.isArray(stored.rules)) {
      await writeRules(rulesBuiltin.map(createRuleOfBuiltin))
      return rulesCache
    }
    let rules = stored.rules.map((rule, index) => api.normalizeTabDuplicateRule(rule, index))
    const builtinIdSeenSet = new Set(stored.builtinIdsSeen ?? [])
    const builtinsUnseen = rulesBuiltin.filter((builtin) => (
      !builtinIdSeenSet.has(builtin.builtinId) &&
      !rules.some((rule) => rule.builtinId === builtin.builtinId)
    ))
    for (const builtin of builtinsUnseen) rules = insertBuiltinAtDefaultPlace(rules, builtin)
    if (builtinsUnseen.length > 0) {
      await writeRules(rules)
      return rulesCache
    }
    rulesCache = buildRulesCache(rules)
    return rulesCache
  }
})()
