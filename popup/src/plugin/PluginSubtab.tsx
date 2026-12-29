import { observer } from 'mobx-react-lite'
import { SegmentedControl } from '@wwf971/react-comp-misc'
import type { PluginStore } from './PluginStore'

// A tab the plugins that are on add to the popup (/doc/plugin.md#a-tab-of-the-popup). Plugins that
// name one tab share it: its modes are those of all of them, and what each puts into the mode shown
// stands one under another, drawn with the plugin's own store. The popup knows no more of it.

export const PluginSubtabMode = observer(function PluginSubtabMode({ store, tabId }: { store: PluginStore, tabId: string }) {
  const subtab = store.subtabGet(tabId)
  if (!subtab) return null
  return (
    <div className="search-workspace-mode-control">
      <SegmentedControl
        data={{
          valueSelected: store.subtabModeGet(tabId),
          segList: subtab.modeList.map((mode) => ({ value: mode.id, labelText: mode.labelText }))
        }}
        onEvent={(eventType: string, eventData: Record<string, unknown>) => {
          if (eventType === 'valueSelectedChange') store.subtabModeSet(tabId, String(eventData.valueSelected))
        }}
      />
    </div>
  )
})

export const PluginSubtabWorkspace = observer(function PluginSubtabWorkspace({ store, tabId }: { store: PluginStore, tabId: string }) {
  const partList = store.subtabPartList(tabId, store.subtabModeGet(tabId))
  return (
    <div className="plugin-subtab">
      {partList.map((part, index) => <part.Comp key={part.key} store={part.store} isFirst={index === 0} />)}
    </div>
  )
})
