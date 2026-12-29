// The Page Extract plugin, popup part: what it gives the popup (PluginPopup.ts of the popup). Loaded
// only while the plugin is on. The background part: ../background/index.ts; the page the work is
// done in: /extract (built into ../build/page by ../build.mjs); the design: /doc/page_extract.md.

import type { PluginPopup } from '../../../popup/src/plugin/PluginPopup'
import { PLUGIN_ID } from '../shared/ExtractType'
import { ExtractPanel } from './ExtractPanel'
import { ExtractStore } from './ExtractStore'

export const pluginPopup: PluginPopup<ExtractStore> = {
  id: PLUGIN_ID,
  storeMake: (host) => new ExtractStore(host),
  subtab: {
    // shared with the plugin Page Capture, which puts "as Single HTML" over this part and what was
    // extracted in this session under it, while it is on
    tabId: 'extract',
    name: 'Extract',
    partList: [
      { modeId: 'extract', order: 20, Comp: ExtractPanel, modeLabel: () => 'Extract' }
    ]
  }
}
