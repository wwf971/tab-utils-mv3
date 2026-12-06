import assert from 'node:assert/strict'
import { webcrypto } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

async function loadDuplicateApi(chrome) {
  const context = vm.createContext({
    chrome,
    console,
    crypto: webcrypto,
    Date,
    JSON,
    Map,
    Math,
    Number,
    Object,
    Promise,
    RegExp,
    Set,
    String,
    TextEncoder,
    URL,
    Uint32Array,
    clearTimeout,
    setTimeout
  })
  context.globalThis = context
  for (const fileName of ['snapshot-base.js', 'browser-state.js', 'tab-duplicate.js']) {
    const source = await readFile(path.join(projectDir, 'background', fileName), 'utf8')
    vm.runInContext(source, context, { filename: fileName })
  }
  context.TabSnapshot.getConfig = async () => ({
    ...context.TabSnapshot.snapshotConfigDefault
  })
  context.TabSnapshot.ensureBrowserRunId = async () => 'browser-run-test'
  return context.TabSnapshot
}

// Two windows. Window 1: tabs 10-14; window 2: tabs 20-23.
function createChromeMock(tabsInput) {
  const storageLocal = {}
  const tabsRemoved = []
  const tabs = tabsInput ?? [
    tab(10, 1, 0, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s', { lastAccessed: 100 }),
    tab(11, 1, 1, 'https://example.com/page#part-2', { lastAccessed: 300 }),
    tab(12, 1, 2, 'https://youtu.be/dQw4w9WgXcQ', { active: true, lastAccessed: 50 }),
    tab(13, 1, 3, 'https://www.bilibili.com/video/BV1xx411c7mD?p=2&spm_id_from=a'),
    tab(14, 1, 4, 'https://example.com/page', { pinned: true, lastAccessed: 10 }),
    tab(20, 2, 0, 'https://m.youtube.com/watch?feature=share&v=dQw4w9WgXcQ', { lastAccessed: 200 }),
    tab(21, 2, 1, 'https://www.bilibili.com/video/BV1xx411c7mD', { active: true }),
    tab(22, 2, 2, 'https://example.com/page#top', { lastAccessed: 400 }),
    tab(23, 2, 3, 'https://www.bilibili.com/video/BV1xx411c7mD?p=1')
  ]
  return {
    storageLocal,
    tabsRemoved,
    tabsList: tabs,
    runtime: {
      sendMessage: async () => undefined,
      onMessage: { addListener: () => undefined }
    },
    storage: {
      local: {
        get: async (key) => ({ [key]: storageLocal[key] }),
        set: async (values) => {
          Object.assign(storageLocal, JSON.parse(JSON.stringify(values)))
        }
      }
    },
    windows: {
      getAll: async () => [1, 2].map((windowId) => ({
        id: windowId,
        type: 'normal',
        state: 'normal',
        focused: windowId === 1,
        incognito: false,
        tabs: tabs.filter((item) => item.windowId === windowId)
      }))
    },
    tabs: {
      remove: async (tabIds) => {
        tabsRemoved.push(...tabIds)
      }
    }
  }
}

function tab(id, windowId, index, url, options = {}) {
  return {
    id,
    windowId,
    index,
    title: options.title ?? `Tab ${id}`,
    url,
    active: options.active === true,
    highlighted: options.active === true,
    pinned: options.pinned === true,
    incognito: false,
    groupId: -1,
    lastAccessed: options.lastAccessed
  }
}

// Values from the vm context have that context's prototypes; compare plain copies.
function plain(value) {
  return JSON.parse(JSON.stringify(value))
}

function deepEqualPlain(actual, expected) {
  assert.deepEqual(plain(actual), plain(expected))
}

function groupOf(result, key) {
  return result.groups.find((group) => group.key === key)
}

test('built-in rules key video links by their id and other pages by address', async () => {
  const api = await loadDuplicateApi(createChromeMock())
  const rulesCompiled = (await api.getTabDuplicateRules())
    .filter((rule) => rule.isEnabled)
    .map((rule) => api.compileTabDuplicateRule(rule))
  const keyOf = (url) => api.getTabDuplicateKey(rulesCompiled, url)?.key ?? null

  for (const url of [
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://www.youtube.com/watch?list=PL1&v=dQw4w9WgXcQ&index=3',
    'https://youtu.be/dQw4w9WgXcQ?si=abc',
    'https://www.youtube.com/shorts/dQw4w9WgXcQ',
    'https://music.youtube.com/watch?v=dQw4w9WgXcQ'
  ]) {
    assert.equal(keyOf(url), 'youtube:dQw4w9WgXcQ', url)
  }
  assert.equal(keyOf('https://www.bilibili.com/video/BV1xx411c7mD/?spm=x'), 'bilibili:BV1xx411c7mD:p1')
  assert.equal(keyOf('https://www.bilibili.com/video/BV1xx411c7mD?p=3'), 'bilibili:BV1xx411c7mD:p3')
  assert.equal(keyOf('https://x.com/someone/status/123456/photo/1'), 'x-post:123456')
  assert.equal(keyOf('https://twitter.com/other/status/123456'), 'x-post:123456')
  assert.equal(keyOf('https://en.m.wikipedia.org/wiki/Tab#History'), 'wikipedia:en:Tab')
  assert.equal(keyOf('https://arxiv.org/pdf/2401.01234v2'), 'arxiv:2401.01234')
  // a YouTube page without a video falls through to the address rule
  assert.equal(keyOf('https://www.youtube.com/feed/subscriptions#x'), 'https://www.youtube.com/feed/subscriptions')
  assert.equal(keyOf('https://example.com/a?b=1#c'), 'https://example.com/a?b=1')
})

test('key templates resolve URL parts and fallbacks, and report their mistakes', async () => {
  const api = await loadDuplicateApi(createChromeMock())
  const compile = (urlPattern, keyTemplate, ruleAction = 'key') => api.compileTabDuplicateRule(
    api.normalizeTabDuplicateRule({ name: 'Test', urlPattern, keyTemplate, ruleAction })
  )
  const apply = (urlPattern, keyTemplate, url) => (
    api.applyTabDuplicateRule(compile(urlPattern, keyTemplate), url)?.key ?? null
  )

  assert.equal(apply('^https://(?<site>[^/]+)/', '{site}|{path}|{query.q}', 'https://a.example/x/y?q=7'), 'a.example|/x/y|7')
  assert.equal(apply('^https://', '{host}:{query.page|1}', 'https://A.example/'), 'a.example:1')
  assert.equal(apply('^https://', '{{{host}}}', 'https://a.example/'), '{a.example}')
  // a placeholder without fallback that resolves empty: the rule does not decide
  assert.equal(apply('^https://', 'q:{query.q}', 'https://a.example/'), null)
  assert.equal(
    api.applyTabDuplicateRule(compile('^chrome:', '', 'skip'), 'chrome://newtab/')?.action,
    'skip'
  )

  const errorOf = (urlPattern, keyTemplate) => {
    try {
      compile(urlPattern, keyTemplate)
      return null
    } catch (error) {
      return { field: error.field, text: error.message }
    }
  }
  assert.equal(errorOf('^(a', '{1}').field, 'urlPattern')
  assert.match(errorOf('^(a)', '{2}').text, /has 1 group/)
  assert.match(errorOf('^a', '{nothing}').text, /Unknown placeholder/)
  assert.match(errorOf('^a', 'x{1').text, /Unclosed/)
  assert.match(errorOf('^a', 'x}').text, /Unmatched/)
  assert.match(errorOf('^a', '').text, /key is empty/)
  assert.match(errorOf('^(?<host>a)', '{host}').text, /reserved/)
})

test('duplicate groups keep the current tab, then pinned, active and policy order', async () => {
  const chrome = createChromeMock()
  const api = await loadDuplicateApi(chrome)

  const result = await api.findTabDuplicates({ matchMode: 'rules', tabCurrentSourceId: 12, keepPolicy: 'recent' })
  assert.equal(result.tabCountChecked, 9)
  deepEqualPlain(result.groups.map((group) => group.key), [
    'youtube:dQw4w9WgXcQ',
    'https://example.com/page',
    'bilibili:BV1xx411c7mD:p1'
  ])
  const youtube = groupOf(result, 'youtube:dQw4w9WgXcQ')
  deepEqualPlain(youtube.tabs.map((item) => item.tabSourceId), [10, 12, 20])
  assert.equal(youtube.tabSourceIdKeep, 12)
  deepEqualPlain(youtube.tabSourceIdsExtra, [10, 20])
  // the pinned tab is kept, and the address group ignores the #part
  const example = groupOf(result, 'https://example.com/page')
  assert.equal(example.tabSourceIdKeep, 14)
  deepEqualPlain(example.tabSourceIdsExtra, [11, 22])
  // p=2 is another part of the video, so tab 13 has no duplicate
  deepEqualPlain(groupOf(result, 'bilibili:BV1xx411c7mD:p1').tabs.map((item) => item.tabSourceId), [21, 23])
  assert.equal(result.tabCountExtra, 5)

  // without a current tab in the group, an active tab wins over the policy
  const noCurrent = await api.findTabDuplicates({ matchMode: 'rules', tabCurrentSourceId: 21, keepPolicy: 'recent' })
  assert.equal(groupOf(noCurrent, 'youtube:dQw4w9WgXcQ').tabSourceIdKeep, 12)

  // keep policies decide between tabs of equal rank
  chrome.tabsList[2].active = false
  chrome.tabsList[2].highlighted = false
  await api.refreshBrowserState()
  const keptBy = async (keepPolicy) => groupOf(
    await api.findTabDuplicates({ matchMode: 'rules', tabCurrentSourceId: 21, keepPolicy }),
    'youtube:dQw4w9WgXcQ'
  ).tabSourceIdKeep
  assert.equal(await keptBy('recent'), 20)
  assert.equal(await keptBy('first'), 10)
  assert.equal(await keptBy('last'), 20)
  // an activation makes a tab the most recently used one; switching back
  // leaves both inactive, so the policy decides
  api.dispatchBrowserChange('tabActivated', { tabSourceId: 10, windowSourceId: 1 })
  api.dispatchBrowserChange('tabActivated', { tabSourceId: 11, windowSourceId: 1 })
  assert.equal(await keptBy('recent'), 10)

  // a kept tab chosen by the user wins over every rank
  const chosen = await api.findTabDuplicates({ matchMode: 'rules',
    tabCurrentSourceId: 12,
    tabSourceIdKeepByKey: { 'https://example.com/page': 22 }
  })
  assert.equal(groupOf(chosen, 'https://example.com/page').tabSourceIdKeep, 22)
  // the pinned tab is still protected from closing
  deepEqualPlain(groupOf(chosen, 'https://example.com/page').tabSourceIdsExtra, [11])
  const unprotected = await api.findTabDuplicates({ matchMode: 'rules',
    tabCurrentSourceId: 12,
    isPinnedProtected: false,
    tabSourceIdKeepByKey: { 'https://example.com/page': 22 }
  })
  deepEqualPlain(groupOf(unprotected, 'https://example.com/page').tabSourceIdsExtra, [11, 14])

  // one window only
  const windowOnly = await api.findTabDuplicates({ matchMode: 'rules', windowSourceId: 1, tabCurrentSourceId: 12 })
  deepEqualPlain(windowOnly.groups.map((group) => group.key), [
    'youtube:dQw4w9WgXcQ',
    'https://example.com/page'
  ])
  assert.equal(windowOnly.tabCountChecked, 5)
})

test('simple match modes compare the exact URL and title, the URL or the title', async () => {
  const chrome = createChromeMock([
    tab(30, 1, 0, 'https://example.com/a', { title: 'A', active: true }),
    tab(31, 1, 1, 'https://example.com/a', { title: 'A' }),
    tab(32, 1, 2, 'https://example.com/a', { title: 'A (2)' }),
    tab(33, 1, 3, 'https://example.com/b', { title: 'A' }),
    tab(34, 1, 4, 'https://example.com/c', { title: '' }),
    tab(35, 1, 5, 'https://example.com/d', { title: '' }),
    tab(36, 1, 6, 'https://example.com/a#x', { title: 'A' })
  ])
  const api = await loadDuplicateApi(chrome)
  const groupsOf = async (matchMode) => {
    const result = await api.findTabDuplicates({ matchMode, tabCurrentSourceId: 30 })
    return result.groups.map((group) => group.tabs.map((item) => item.tabSourceId))
  }

  // the default mode is the exact URL and title; the #part counts
  deepEqualPlain(await groupsOf(undefined), [[30, 31]])
  deepEqualPlain(await groupsOf('url-title'), [[30, 31]])
  deepEqualPlain(await groupsOf('url'), [[30, 31, 32]])
  // tabs without a title have no key in the title mode
  deepEqualPlain(await groupsOf('title'), [[30, 31, 33, 36]])
  const byTitle = await api.findTabDuplicates({ matchMode: 'title' })
  assert.equal(byTitle.tabCountNoKey, 2)
  assert.equal(byTitle.matchMode, 'title')
  deepEqualPlain(byTitle.groups[0].ruleNames, [])
  // the key rules ignore the #part and the title
  deepEqualPlain(await groupsOf('rules'), [[30, 31, 32, 36]])

  const closed = await api.closeTabDuplicates({ tabCurrentSourceId: 30 })
  deepEqualPlain(closed.tabSourceIds, [31])
})

test('closing duplicates removes extra tabs only, of the named groups', async () => {
  const chrome = createChromeMock()
  const api = await loadDuplicateApi(chrome)

  const closedOne = await api.closeTabDuplicates({ matchMode: 'rules',
    tabCurrentSourceId: 12,
    keys: ['youtube:dQw4w9WgXcQ']
  })
  deepEqualPlain(closedOne.tabSourceIds, [10, 20])
  assert.equal(closedOne.groupCount, 1)

  chrome.tabsRemoved.length = 0
  const closedAll = await api.closeTabDuplicates({ matchMode: 'rules', tabCurrentSourceId: 12 })
  deepEqualPlain([...chrome.tabsRemoved].sort(), [10, 11, 20, 22, 23])
  assert.equal(closedAll.groupCount, 3)
  assert.ok(!chrome.tabsRemoved.includes(12))
  assert.ok(!chrome.tabsRemoved.includes(14))
})

test('rules are stored, restored to built-in definitions, and new built-ins added once', async () => {
  const chrome = createChromeMock()
  const api = await loadDuplicateApi(chrome)
  const rules = await api.getTabDuplicateRules()
  assert.equal(rules.length, api.tabDuplicateRulesBuiltin.length)
  const ruleIdsFirst = rules.map((rule) => rule.ruleId)

  // delete YouTube, edit the address rule, add one custom rule first
  const rulesEdited = rules
    .filter((rule) => rule.builtinId !== 'youtube-video')
    .map((rule) => rule.builtinId === 'address-without-fragment'
      ? { ...rule, keyTemplate: '{1}!' }
      : rule)
  rulesEdited.unshift({
    name: '',
    urlPattern: '^https://example\\.com/',
    ruleAction: 'key',
    keyTemplate: 'example'
  })
  const saved = await api.saveTabDuplicateRules(rulesEdited)
  assert.equal(saved[0].name, 'Rule 1')
  assert.equal(saved.length, rules.length)
  await assert.rejects(
    () => api.saveTabDuplicateRules([{ name: 'Broken', urlPattern: '(', keyTemplate: 'x' }]),
    /Rule "Broken"/
  )

  // a reload reads the same rules with the same IDs
  const apiReloaded = await loadDuplicateApi(chrome)
  const rulesReloaded = await apiReloaded.getTabDuplicateRules()
  deepEqualPlain(rulesReloaded.map((rule) => rule.ruleId), saved.map((rule) => rule.ruleId))
  assert.ok(ruleIdsFirst.includes(rulesReloaded[1].ruleId))

  const restored = await apiReloaded.restoreTabDuplicateRulesBuiltin()
  assert.equal(restored.countAdded, 1)
  assert.equal(restored.countReset, 1)
  assert.equal(restored.rules[0].name, 'Rule 1')
  // YouTube is back before the next built-in rule of the default order
  const builtinIds = restored.rules.map((rule) => rule.builtinId)
  assert.ok(builtinIds.indexOf('youtube-video') < builtinIds.indexOf('bilibili-video'))
  assert.equal(
    restored.rules.find((rule) => rule.builtinId === 'address-without-fragment').keyTemplate,
    '{1}'
  )

  // a built-in rule this list has never seen (from a later version) is
  // inserted once; a deleted one stays deleted
  const stored = chrome.storageLocal.tabDuplicateRulesV1
  stored.rules = stored.rules.filter((rule) => (
    rule.builtinId !== 'x-post' && rule.builtinId !== 'arxiv-paper'
  ))
  stored.builtinIdsSeen = stored.builtinIdsSeen.filter((builtinId) => builtinId !== 'arxiv-paper')
  const apiUpdated = await loadDuplicateApi(chrome)
  const builtinIdsUpdated = (await apiUpdated.getTabDuplicateRules()).map((rule) => rule.builtinId)
  assert.ok(builtinIdsUpdated.includes('arxiv-paper'))
  assert.ok(!builtinIdsUpdated.includes('x-post'))
})

test('a rule under edit is tested against one URL and the open tabs', async () => {
  const api = await loadDuplicateApi(createChromeMock())
  const result = await api.testTabDuplicateRule({
    rule: {
      urlPattern: '^https://www\\.bilibili\\.com/video/(BV\\w+)',
      ruleAction: 'key',
      keyTemplate: 'b:{1}'
    },
    url: 'https://www.bilibili.com/video/BV9?p=4'
  })
  assert.equal(result.errorText, null)
  assert.equal(result.urlResult.key, 'b:BV9')
  assert.equal(result.tabCountMatched, 3)
  assert.equal(result.groupCount, 1)
  assert.equal(result.tabCountExtra, 2)
  assert.equal(result.urlSampleMatched, 'https://www.bilibili.com/video/BV1xx411c7mD?p=2&spm_id_from=a')

  const broken = await api.testTabDuplicateRule({
    rule: { urlPattern: '^a', ruleAction: 'key', keyTemplate: '{3}' }
  })
  assert.equal(broken.errorField, 'keyTemplate')
})
