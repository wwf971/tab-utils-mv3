// The popup parts of the plugins of this build, each loaded when its plugin is on (a part of the
// popup's code of its own, never read while the plugin is off). One line per plugin: the id its
// background part registers with, and its popup module.

import type { PluginPopup } from './PluginPopup'

export const pluginPopupLoaderById: Record<string, () => Promise<{ pluginPopup: PluginPopup<any> }>> = {
  'page-capture': () => import('../../../plugin/page-capture/popup'),
  'page-extract': () => import('../../../plugin/page-extract/popup')
}
