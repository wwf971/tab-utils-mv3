// The plugin host of the background context (/background/plugin-host.js), as a plugin written in
// TypeScript sees it. Refer to /doc/plugin.md.

export interface PluginHost {
  pluginId: string
  // the plugin's own data in storage.local
  dataGet: () => Promise<unknown>
  dataSet: (value: unknown) => Promise<void>
  // a change notice to the open extension pages: { action: 'pluginChanged', pluginId, what, data }
  notify: (what: string, data?: unknown) => void
}

export interface PluginDescriptor {
  id: string
  name: string
  says: string
  isEnabledDefault?: boolean
  permission?: { permissions?: string[], origins?: string[] }
  dataCollectionList?: string[]
  menuList?: Array<{ id: string, title: string, contexts?: string[] }>
  commandList?: string[]
  start?: (host: PluginHost) => Promise<void> | void
  stop?: () => Promise<void> | void
  onMessage?: (method: string, params: Record<string, unknown>, sender: unknown) => Promise<{ code: number, message?: string, data?: unknown }>
  onMenu?: (menuId: string, info: unknown, tab?: chrome.tabs.Tab) => Promise<void> | void
  onCommand?: (command: string, tab?: chrome.tabs.Tab) => Promise<void> | void
}

declare global {
  // eslint-disable-next-line no-var
  var TabUtilsPlugin: {
    register: (descriptor: PluginDescriptor) => void
    ready: () => Promise<void>
    isStarted: (pluginId: string) => boolean
  }
}
