// The Page Capture plugin, popup part: what it gives the popup (PluginPopup.ts of the popup). Loaded
// only while the plugin is on. The background part: ../background/index.ts; the design:
// /doc/page_capture.md.

import type { PluginPopup } from '../../../popup/src/plugin/PluginPopup'
import { PLUGIN_ID } from '../shared/CaptureType'
import { fileCountText } from '../shared/captureText'
import { CaptureStore } from './CaptureStore'
import { CaptureDestinationPart, CaptureFilePart, CaptureJobPart, CaptureOptionPart, CaptureRunPart } from './CapturePanel'
import { CaptureViewer } from './CaptureViewer'

export const pluginPopup: PluginPopup<CaptureStore> = {
  id: PLUGIN_ID,
  storeMake: (host) => new CaptureStore(host),
  subtab: {
    // shared with the plugin Page Extract, whose part stands at 20
    tabId: 'extract',
    name: 'Extract',
    partList: [
      { modeId: 'extract', order: 10, Comp: CaptureRunPart, modeLabel: (store) => (store.jobCountRunning > 0 ? `Extract (${store.jobCountRunning} running)` : 'Extract') },
      { modeId: 'extract', order: 30, Comp: CaptureJobPart },
      { modeId: 'file', order: 40, Comp: CaptureFilePart, modeLabel: () => 'Single HTML Files' },
      { modeId: 'destination', order: 50, Comp: CaptureDestinationPart, modeLabel: () => 'Destinations' },
      { modeId: 'option', order: 60, Comp: CaptureOptionPart, modeLabel: () => 'Options' }
    ]
  },
  viewByName: {
    capture: CaptureViewer
  },
  uploadOption: {
    id: 'capture',
    labelText: 'Also extract each page as a single HTML file, kept with its tab in the cloud',
    isChecked: (store) => store.isUploadOptionChecked,
    onCheck: (store, isChecked) => store.setUploadOptionChecked(isChecked),
    whyNot: () => '',
    buttonText: (count) => `Upload with Single HTML (${count})`,
    run: (store, ask) => store.uploadRun(ask)
  },
  remoteTabMenuList: [
    {
      id: 'captures',
      labelText: (store, tabId) => {
        const count = store.captureCountByTabId.get(tabId) ?? 0
        return count > 0 ? `Single HTML files of this tab (${count})` : 'Single HTML files of this tab'
      },
      onClick: (store, tabId) => store.showCapturesOfTab(tabId)
    }
  ],
  remoteTabBadgeList: (store, tabId) => {
    store.captureEnsure()
    const count = store.captureCountByTabId.get(tabId) ?? 0
    return count > 0
      ? [{ id: 'capture', labelText: count === 1 ? 'HTML' : `HTML ×${count}`, tone: 'info', titleText: `${fileCountText(count)} of this tab kept in the cloud: its menu lists them` }]
      : []
  }
}
