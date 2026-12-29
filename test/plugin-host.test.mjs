import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

// The plugin host of the background context (background/plugin-host.js, doc/plugin.md), on a
// browser of a few lines: what is granted, what is stored, the menus, the messages.

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function createChromeMock({ granted = { permissions: [], origins: [] } } = {}) {
  const storageLocal = {}
  const listenerList = { message: [], menu: [], command: [], permissionAdded: [], permissionRemoved: [] }
  const menuIdSet = new Set()
  const sentList = []
  const chrome = {
    storageLocal,
    granted,
    menuIdSet,
    sentList,
    listenerList,
    runtime: {
      lastError: undefined,
      sendMessage: async (message) => { sentList.push(message) },
      onMessage: { addListener: (listener) => listenerList.message.push(listener) }
    },
    storage: {
      local: {
        get: async (key) => ({ [key]: storageLocal[key] }),
        set: async (values) => { Object.assign(storageLocal, JSON.parse(JSON.stringify(values))) }
      }
    },
    permissions: {
      contains: async (asked) => (asked.permissions ?? []).every((one) => granted.permissions.includes(one)) &&
        (asked.origins ?? []).every((one) => granted.origins.includes(one)),
      remove: async (gone) => {
        granted.permissions = granted.permissions.filter((one) => !(gone.permissions ?? []).includes(one))
        granted.origins = granted.origins.filter((one) => !(gone.origins ?? []).includes(one))
        return true
      },
      onAdded: { addListener: (listener) => listenerList.permissionAdded.push(listener) },
      onRemoved: { addListener: (listener) => listenerList.permissionRemoved.push(listener) }
    },
    contextMenus: {
      create: (menu, done) => { menuIdSet.add(menu.id); done?.() },
      remove: (id, done) => { menuIdSet.delete(id); done?.() },
      onClicked: { addListener: (listener) => listenerList.menu.push(listener) }
    },
    commands: { onCommand: { addListener: (listener) => listenerList.command.push(listener) } }
  }
  return chrome
}

async function loadHost(chrome) {
  const context = vm.createContext({ chrome, console: { ...console, error: () => undefined, warn: () => undefined }, Map, Set, Promise, JSON, Object, String, Error, setTimeout })
  context.globalThis = context
  const source = await readFile(path.join(projectDir, 'background', 'plugin-host.js'), 'utf8')
  vm.runInContext(source, context, { filename: 'plugin-host.js' })
  return context.TabUtilsPlugin
}

// a message of an extension page, as the browser hands it to the listener of the host
function ask(chrome, message) {
  return new Promise((resolve, reject) => {
    const isAsync = chrome.listenerList.message[0](message, {}, resolve)
    if (isAsync !== true) reject(new Error('the host did not take the message'))
  })
}

function pluginMake(log, more = {}) {
  return {
    id: 'sample',
    name: 'Sample',
    says: 'A plugin of a test',
    permission: { permissions: ['scripting'], origins: ['<all_urls>'] },
    menuList: [{ id: 'do', title: 'Do it', contexts: ['page'] }],
    commandList: ['sample_command'],
    start: async (host) => { log.push('start'); log.host = host },
    stop: async () => { log.push('stop') },
    onMessage: async (method, params) => ({ code: 0, data: { method, params } }),
    onMenu: async (menuId) => { log.push(`menu:${menuId}`) },
    onCommand: async (command) => { log.push(`command:${command}`) },
    ...more
  }
}

test('a plugin is off until it is turned on, and is started only with what it needs granted', async () => {
  const chrome = createChromeMock()
  const host = await loadHost(chrome)
  const log = []
  host.register(pluginMake(log))
  const listed = await ask(chrome, { action: 'pluginList' })
  assert.equal(listed.code, 0)
  assert.equal(listed.data.pluginList.length, 1)
  assert.equal(listed.data.pluginList[0].isEnabled, false)
  assert.equal(listed.data.pluginList[0].isStarted, false)
  assert.deepEqual(JSON.parse(JSON.stringify(listed.data.pluginList[0].permission)), { permissions: ['scripting'], origins: ['<all_urls>'] })

  const off = await ask(chrome, { action: 'pluginCall', pluginId: 'sample', method: 'hello', params: {} })
  assert.equal(off.code, -4)
  assert.equal(off.data.reason, 'pluginOff')

  // turned on before the browser granted anything: refused, with what to ask the browser
  const refused = await ask(chrome, { action: 'pluginEnableSet', pluginId: 'sample', isEnabled: true })
  assert.equal(refused.code, -4)
  assert.equal(refused.data.reason, 'permission')
  assert.deepEqual(log, [])

  chrome.granted.permissions = ['scripting']
  chrome.granted.origins = ['<all_urls>']
  const on = await ask(chrome, { action: 'pluginEnableSet', pluginId: 'sample', isEnabled: true })
  assert.equal(on.code, 0)
  assert.equal(on.data.plugin.isStarted, true)
  assert.deepEqual([...log], ['start'])
  assert.equal(chrome.menuIdSet.has('plugin:sample:do'), true)
  assert.equal(chrome.storageLocal.pluginStateV1.sample.isEnabled, true)

  const called = await ask(chrome, { action: 'pluginCall', pluginId: 'sample', method: 'hello', params: { a: 1 } })
  assert.deepEqual(JSON.parse(JSON.stringify(called)), { code: 0, data: { method: 'hello', params: { a: 1 } } })
  assert.equal((await ask(chrome, { action: 'pluginCall', pluginId: 'none', method: 'x' })).code, -3)
})

test('a started plugin is handed its own data and tells the open pages of a change', async () => {
  const chrome = createChromeMock({ granted: { permissions: ['scripting'], origins: ['<all_urls>'] } })
  const host = await loadHost(chrome)
  const log = []
  host.register(pluginMake(log))
  await ask(chrome, { action: 'pluginEnableSet', pluginId: 'sample', isEnabled: true })
  assert.equal(await log.host.dataGet(), null)
  await log.host.dataSet({ kept: true })
  assert.deepEqual(await log.host.dataGet(), { kept: true })
  assert.deepEqual(chrome.storageLocal['pluginData:sample'], { kept: true })
  log.host.notify('job', { count: 2 })
  // read through json: the host's objects are of its own world
  assert.deepEqual(JSON.parse(JSON.stringify(chrome.sentList.at(-1))), { action: 'pluginChanged', pluginId: 'sample', what: 'job', data: { count: 2 } })
})

test('menus and commands reach a plugin only while it is on; turned off, it gives back what it was granted', async () => {
  const chrome = createChromeMock({ granted: { permissions: ['scripting', 'tabs'], origins: ['<all_urls>'] } })
  const host = await loadHost(chrome)
  const log = []
  host.register(pluginMake(log))
  await ask(chrome, { action: 'pluginEnableSet', pluginId: 'sample', isEnabled: true })
  chrome.listenerList.menu[0]({ menuItemId: 'plugin:sample:do' }, { id: 7 })
  chrome.listenerList.command[0]('sample_command', { id: 7 })
  chrome.listenerList.command[0]('another_command', { id: 7 })
  await new Promise((resolve) => setTimeout(resolve, 5))
  assert.deepEqual([...log], ['start', 'menu:do', 'command:sample_command'])

  const off = await ask(chrome, { action: 'pluginEnableSet', pluginId: 'sample', isEnabled: false })
  assert.equal(off.code, 0)
  assert.equal(off.data.plugin.isStarted, false)
  assert.equal(chrome.menuIdSet.size, 0)
  // what the plugin asked for is given back; what the extension itself holds stays
  assert.deepEqual(chrome.granted, { permissions: ['tabs'], origins: [] })
  chrome.listenerList.menu[0]({ menuItemId: 'plugin:sample:do' }, { id: 7 })
  await new Promise((resolve) => setTimeout(resolve, 5))
  assert.deepEqual([...log], ['start', 'menu:do', 'command:sample_command', 'stop'])
})

test('a plugin that was on is started again when the background starts; a permission taken away stops it', async () => {
  const chrome = createChromeMock({ granted: { permissions: ['scripting'], origins: ['<all_urls>'] } })
  chrome.storageLocal.pluginStateV1 = { sample: { isEnabled: true } }
  const host = await loadHost(chrome)
  const log = []
  host.register(pluginMake(log))
  await host.ready()
  assert.deepEqual([...log], ['start'])
  assert.equal(host.isStarted('sample'), true)

  // the reader takes the permission away in the browser's own settings
  chrome.granted.origins = []
  chrome.listenerList.permissionRemoved[0]({ origins: ['<all_urls>'] })
  await new Promise((resolve) => setTimeout(resolve, 5))
  assert.equal(host.isStarted('sample'), false)
  const called = await ask(chrome, { action: 'pluginCall', pluginId: 'sample', method: 'hello' })
  assert.equal(called.code, -4)
  assert.equal(called.data.reason, 'permission')
  const listed = await ask(chrome, { action: 'pluginList' })
  assert.equal(listed.data.pluginList[0].isEnabled, true)
  assert.equal(listed.data.pluginList[0].isPermissionGranted, false)
})

test('two plugins sharing a permission: turning one off leaves what the other needs', async () => {
  const chrome = createChromeMock({ granted: { permissions: ['scripting', 'downloads'], origins: ['<all_urls>'] } })
  const host = await loadHost(chrome)
  host.register(pluginMake([]))
  host.register(pluginMake([], { id: 'other', name: 'Other', permission: { permissions: ['scripting', 'downloads'], origins: [] }, menuList: [] }))
  await ask(chrome, { action: 'pluginEnableSet', pluginId: 'sample', isEnabled: true })
  await ask(chrome, { action: 'pluginEnableSet', pluginId: 'other', isEnabled: true })
  await ask(chrome, { action: 'pluginEnableSet', pluginId: 'sample', isEnabled: false })
  assert.deepEqual(chrome.granted, { permissions: ['scripting', 'downloads'], origins: [] })
  assert.throws(() => host.register(pluginMake([])), /registered twice/)
})
