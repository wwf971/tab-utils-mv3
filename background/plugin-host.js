// The plugin host of the background context. A plugin is an optional part of the extension the
// reader turns on or off: it is loaded with the background (a background script cannot be loaded
// later), and does nothing until it is started. Refer to /doc/plugin.md.
//
//   a plugin registers itself when its script is loaded:
//     TabUtilsPlugin.register({
//       id, name, says,                 what it is, as the Plugins list of the popup shows it
//       isEnabledDefault,               true: on until the reader turns it off (only for a plugin
//                                       that needs no permission: a permission must be asked first)
//       permission: { permissions, origins },   what it needs of the browser (optional permissions of
//                                       the manifest), asked when it is turned on, given back when off
//       dataCollectionList,             Firefox: the data it sends away (optional data collection)
//       menuList: [{ id, title, contexts }],    entries of the browser's menus, there while it is on
//       commandList: [name],            commands of the manifest it answers while it is on
//       start(host), stop(),            turned on (and at every background start while on), turned off
//       onMessage(method, params, sender),      a call of an extension page -> { code, message, data }
//       onMenu(menuId, info, tab), onCommand(command, tab)
//     })
//
//   the host hands a started plugin:
//     host.pluginId
//     host.dataGet(), host.dataSet(value)       its own data in storage.local (one key per plugin)
//     host.notify(what, data)                   a change notice to the open extension pages:
//                                               { action: 'pluginChanged', pluginId, what, data }
//
//   an extension page asks:
//     { action: 'pluginList' }                              -> { code, data: { pluginList } }
//     { action: 'pluginEnableSet', pluginId, isEnabled }    -> { code, message, data: { plugin } }
//     { action: 'pluginCall', pluginId, method, params }    -> what the plugin answers
//
// Every answer is { code, message, data }, code 0 = done. -4 with data.reason 'pluginOff': the plugin
// is not on; 'permission': the browser has not granted what it needs (the page asks the browser,
// from a click, then asks again).
(() => {
  const stateStorageKey = 'pluginStateV1'
  const dataStorageKeyPrefix = 'pluginData:'
  const menuIdPrefix = 'plugin:'
  const codeOff = -4

  // id -> { descriptor, isStarted, startError }
  const pluginById = new Map()
  // id -> { isEnabled }
  let stateById = {}
  let readyPromise = null

  function answer(code, message = '', data = undefined) {
    return data === undefined ? { code, message } : { code, message, data }
  }

  function errorText(error) {
    return error instanceof Error ? error.message : String(error)
  }

  function permissionOf(descriptor) {
    return {
      permissions: [...(descriptor.permission?.permissions ?? [])],
      origins: [...(descriptor.permission?.origins ?? [])]
    }
  }

  function isPermissionEmpty(permission) {
    return permission.permissions.length === 0 && permission.origins.length === 0
  }

  async function isPermissionGranted(descriptor) {
    const permission = permissionOf(descriptor)
    if (isPermissionEmpty(permission) || !chrome.permissions?.contains) return true
    try {
      return await chrome.permissions.contains(permission)
    } catch (error) {
      console.warn(`Plugin ${descriptor.id}: the permissions were not read`, error)
      return false
    }
  }

  function isEnabled(pluginId) {
    const state = stateById[pluginId]
    if (state && typeof state.isEnabled === 'boolean') return state.isEnabled
    return pluginById.get(pluginId)?.descriptor.isEnabledDefault === true
  }

  async function stateSave() {
    await chrome.storage.local.set({ [stateStorageKey]: stateById })
  }

  function hostMake(pluginId) {
    const dataKey = `${dataStorageKeyPrefix}${pluginId}`
    return {
      pluginId,
      async dataGet() {
        return (await chrome.storage.local.get(dataKey))[dataKey] ?? null
      },
      async dataSet(value) {
        await chrome.storage.local.set({ [dataKey]: value })
      },
      notify(what, data) {
        Promise.resolve(chrome.runtime.sendMessage({ action: 'pluginChanged', pluginId, what, data }))
          // no extension page is open: nobody to tell
          .catch(() => undefined)
      }
    }
  }

  function menuIdOf(pluginId, menuId) {
    return `${menuIdPrefix}${pluginId}:${menuId}`
  }

  async function menusSet(descriptor, isShown) {
    if (!chrome.contextMenus) return
    for (const menu of descriptor.menuList ?? []) {
      const id = menuIdOf(descriptor.id, menu.id)
      // removed first: the browser keeps menus across background starts, and refuses an id twice
      await new Promise((resolve) => {
        chrome.contextMenus.remove(id, () => {
          void chrome.runtime.lastError
          resolve()
        })
      })
      if (!isShown) continue
      await new Promise((resolve) => {
        chrome.contextMenus.create({ id, title: menu.title, contexts: menu.contexts ?? ['page'] }, () => {
          if (chrome.runtime.lastError) console.warn(`Plugin ${descriptor.id}: menu ${menu.id}`, chrome.runtime.lastError.message)
          resolve()
        })
      })
    }
  }

  async function pluginStart(entry) {
    if (entry.isStarted) return true
    entry.startError = ''
    try {
      await entry.descriptor.start?.(hostMake(entry.descriptor.id))
      entry.isStarted = true
      await menusSet(entry.descriptor, true)
      return true
    } catch (error) {
      entry.startError = errorText(error)
      console.error(`Plugin ${entry.descriptor.id} did not start`, error)
      return false
    }
  }

  async function pluginStop(entry) {
    if (!entry.isStarted) return
    entry.isStarted = false
    try {
      await entry.descriptor.stop?.()
    } catch (error) {
      console.error(`Plugin ${entry.descriptor.id} did not stop cleanly`, error)
    }
    await menusSet(entry.descriptor, false)
  }

  // a plugin runs while it is turned on AND the browser grants what it needs
  async function pluginSync(entry) {
    const isWanted = isEnabled(entry.descriptor.id) && await isPermissionGranted(entry.descriptor)
    if (isWanted) await pluginStart(entry)
    else await pluginStop(entry)
  }

  function ready() {
    if (!readyPromise) {
      readyPromise = (async () => {
        const stored = await chrome.storage.local.get(stateStorageKey)
        stateById = stored[stateStorageKey] ?? {}
        for (const entry of pluginById.values()) await pluginSync(entry)
      })().catch((error) => {
        console.error('The plugin host did not start', error)
      })
    }
    return readyPromise
  }

  async function pluginPublic(entry) {
    const descriptor = entry.descriptor
    return {
      id: descriptor.id,
      name: descriptor.name ?? descriptor.id,
      says: descriptor.says ?? '',
      permission: permissionOf(descriptor),
      dataCollectionList: [...(descriptor.dataCollectionList ?? [])],
      isEnabled: isEnabled(descriptor.id),
      isPermissionGranted: await isPermissionGranted(descriptor),
      isStarted: entry.isStarted,
      startError: entry.startError ?? ''
    }
  }

  // what the plugins that stay on need: nothing of it is given back when another is turned off
  function permissionKept(pluginIdOff) {
    const kept = { permissions: new Set(), origins: new Set() }
    for (const entry of pluginById.values()) {
      if (entry.descriptor.id === pluginIdOff || !isEnabled(entry.descriptor.id)) continue
      const permission = permissionOf(entry.descriptor)
      permission.permissions.forEach((one) => kept.permissions.add(one))
      permission.origins.forEach((one) => kept.origins.add(one))
    }
    return kept
  }

  async function permissionGiveBack(descriptor) {
    if (!chrome.permissions?.remove) return
    const kept = permissionKept(descriptor.id)
    const permission = permissionOf(descriptor)
    const gone = {
      permissions: permission.permissions.filter((one) => !kept.permissions.has(one)),
      origins: permission.origins.filter((one) => !kept.origins.has(one))
    }
    if (isPermissionEmpty(gone)) return
    try {
      await chrome.permissions.remove(gone)
    } catch (error) {
      // a permission the manifest requires cannot be given back: it stays
      console.warn(`Plugin ${descriptor.id}: the permissions were not given back`, error)
    }
  }

  async function enableSet(pluginId, isEnabledNext) {
    const entry = pluginById.get(pluginId)
    if (!entry) return answer(-3, `No plugin is named ${pluginId} in this build`)
    if (isEnabledNext && !await isPermissionGranted(entry.descriptor)) {
      return answer(codeOff, `${entry.descriptor.name} needs a permission of the browser first`, {
        reason: 'permission', permission: permissionOf(entry.descriptor)
      })
    }
    stateById = { ...stateById, [pluginId]: { ...(stateById[pluginId] ?? {}), isEnabled: isEnabledNext } }
    await stateSave()
    await pluginSync(entry)
    if (!isEnabledNext) await permissionGiveBack(entry.descriptor)
    if (isEnabledNext && !entry.isStarted) {
      return answer(-1, `${entry.descriptor.name} did not start: ${entry.startError || 'unknown reason'}`, { plugin: await pluginPublic(entry) })
    }
    return answer(0, '', { plugin: await pluginPublic(entry) })
  }

  async function call(pluginId, method, params, sender) {
    const entry = pluginById.get(pluginId)
    if (!entry) return answer(-3, `No plugin is named ${pluginId} in this build`)
    if (!entry.isStarted) {
      const isGranted = await isPermissionGranted(entry.descriptor)
      return answer(codeOff, isEnabled(pluginId) && !isGranted
        ? `${entry.descriptor.name} is on, but the browser no longer grants what it needs: turn it on again`
        : `${entry.descriptor.name} is turned off`, { reason: isEnabled(pluginId) && !isGranted ? 'permission' : 'pluginOff' })
    }
    if (typeof entry.descriptor.onMessage !== 'function') return answer(-1, `${entry.descriptor.name} answers no call`)
    const result = await entry.descriptor.onMessage(String(method ?? ''), params ?? {}, sender)
    return result && typeof result.code === 'number' ? result : answer(-1, `${entry.descriptor.name} answered nothing that reads`)
  }

  async function messageRun(message, sender) {
    await ready()
    if (message.action === 'pluginList') {
      const pluginList = []
      for (const entry of pluginById.values()) pluginList.push(await pluginPublic(entry))
      return answer(0, '', { pluginList })
    }
    if (message.action === 'pluginEnableSet') return enableSet(String(message.pluginId ?? ''), message.isEnabled === true)
    return call(String(message.pluginId ?? ''), message.method, message.params, sender)
  }

  const api = {
    register(descriptor) {
      if (!descriptor || typeof descriptor.id !== 'string' || !descriptor.id) throw new Error('A plugin has an id')
      if (pluginById.has(descriptor.id)) throw new Error(`The plugin ${descriptor.id} is registered twice`)
      const entry = { descriptor, isStarted: false, startError: '' }
      pluginById.set(descriptor.id, entry)
      // registered after the host got ready (not at load): started now when it is on
      if (readyPromise) void readyPromise.then(() => pluginSync(entry))
    },
    ready,
    isStarted: (pluginId) => pluginById.get(pluginId)?.isStarted === true,
    // for tests
    pluginIdList: () => [...pluginById.keys()]
  }
  globalThis.TabUtilsPlugin = api

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const action = message?.action
    if (action !== 'pluginList' && action !== 'pluginEnableSet' && action !== 'pluginCall') return false
    messageRun(message, sender)
      .then((result) => sendResponse(result))
      .catch((error) => sendResponse(answer(-1, errorText(error))))
    return true
  })

  // the browser's own settings may take a permission away, or give one back
  for (const eventName of ['onAdded', 'onRemoved']) {
    chrome.permissions?.[eventName]?.addListener(() => {
      void ready().then(async () => {
        for (const entry of pluginById.values()) await pluginSync(entry)
        Promise.resolve(chrome.runtime.sendMessage({ action: 'pluginChanged', pluginId: '', what: 'permission' })).catch(() => undefined)
      })
    })
  }

  chrome.contextMenus?.onClicked.addListener((info, tab) => {
    const menuId = String(info.menuItemId ?? '')
    if (!menuId.startsWith(menuIdPrefix)) return
    void ready().then(() => {
      for (const entry of pluginById.values()) {
        const prefix = menuIdOf(entry.descriptor.id, '')
        if (!menuId.startsWith(prefix) || !entry.isStarted) continue
        Promise.resolve(entry.descriptor.onMenu?.(menuId.slice(prefix.length), info, tab))
          .catch((error) => console.error(`Plugin ${entry.descriptor.id}: menu ${menuId}`, error))
      }
    })
  })

  chrome.commands?.onCommand.addListener((command, tab) => {
    void ready().then(() => {
      for (const entry of pluginById.values()) {
        if (!entry.isStarted || !(entry.descriptor.commandList ?? []).includes(command)) continue
        Promise.resolve(entry.descriptor.onCommand?.(command, tab))
          .catch((error) => console.error(`Plugin ${entry.descriptor.id}: command ${command}`, error))
      }
    })
  })

  // the plugins of the build register right after this script; then those turned on are started
  Promise.resolve().then(() => setTimeout(() => { void ready() }, 0))
})()
