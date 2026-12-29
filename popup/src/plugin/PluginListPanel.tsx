import { observer } from 'mobx-react-lite'
import { SegmentedControl } from '@wwf971/react-comp-misc'
import { PluginStore, permissionTextList, type PluginInfo } from './PluginStore'
import './PluginListPanel.css'

// The Plugins group of the Common tab: every plugin of the build, what it is, and whether it is
// on. A plugin is on or off (a state, so it is a switch of the two); turning it on asks the
// browser for what it needs. Refer to /doc/plugin.md.

function stateTextOf(plugin: PluginInfo) {
  if (plugin.isStarted) return ''
  if (plugin.isEnabled && !plugin.isPermissionGranted) return 'On, but the browser no longer grants what it needs: turn it on again'
  if (plugin.isEnabled && plugin.startError) return `It did not start: ${plugin.startError}`
  return ''
}

export const PluginListPanel = observer(function PluginListPanel({ store }: { store: PluginStore }) {
  if (!store.isLoaded) return <div className="plugin-list-empty">Reading the plugins...</div>
  if (store.pluginList.length === 0) return <div className="plugin-list-empty">This build holds no plugin</div>
  return (
    <div className="plugin-list">
      {store.pluginList.map((plugin) => {
        const isOn = plugin.isEnabled && plugin.isPermissionGranted
        const askText = permissionTextList(plugin).join(', ')
        const stateText = stateTextOf(plugin)
        // where a plugin that is on is found: the tab it adds to the popup
        const subtab = store.subtabList.find((one) => one.pluginIdList.includes(plugin.id))
        return (
          <div className="plugin-list-item" key={plugin.id}>
            <div className="plugin-list-head">
              <span className="plugin-list-name">{plugin.name}</span>
              {subtab ? (
                <button
                  type="button"
                  className="plugin-list-tab"
                  title={`${plugin.name} is used on the tab ${subtab.name} of this popup`}
                  onClick={() => store.subtabShow(subtab.id)}
                >
                  Open its tab: {subtab.name}
                </button>
              ) : null}
              <span title={store.pluginIdBusy !== null ? 'Wait until the plugin being switched is done' : ''}>
                <SegmentedControl
                  data={{
                    valueSelected: isOn ? 'on' : 'off',
                    segList: [
                      { value: 'off', labelText: 'Off' },
                      { value: 'on', labelText: 'On' }
                    ]
                  }}
                  config={{ isDisabled: store.pluginIdBusy !== null }}
                  onEvent={(eventType: string, eventData: Record<string, unknown>) => {
                    if (eventType === 'valueSelectedChange') void store.enableSet(plugin.id, eventData.valueSelected === 'on')
                  }}
                />
              </span>
            </div>
            <div className="plugin-list-says">{plugin.says}</div>
            {askText ? (
              <div className="plugin-list-note">
                {isOn ? 'The browser lets it' : 'Turning it on asks the browser to let it'} {askText}.
              </div>
            ) : null}
            {stateText ? <div className="plugin-list-note plugin-list-note-error">{stateText}</div> : null}
          </div>
        )
      })}
      {store.messageText ? (
        <div className={`plugin-list-message tab-search-message-${store.messageStatus}`}>{store.messageText}</div>
      ) : null}
    </div>
  )
})
