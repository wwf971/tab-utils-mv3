import { observer } from 'mobx-react-lite'
import { FileIcon, SegmentedControl } from '@wwf971/react-comp-misc'
import { TabItem } from '@wwf971/tab-manage-frontend-common'
import { SignInHint } from '../../../popup/src/remote/SignInHint'
import type { CaptureStore } from './CaptureStore'
import { CaptureTabPickDialog } from './CaptureTabPickDialog'

// The Extract mode, its first part: what is extracted (the tab the reader came from, or the tabs
// selected in the Search tab), and the page extracted as a single HTML file: where it is sent, the
// button. The work is a job of the background: the popup may be closed while it runs.

export const CaptureRunPanel = observer(function CaptureRunPanel({ store }: { store: CaptureStore }) {
  const tabsSource = store.tabsSource
  const countSelected = store.tabsSelectedSearch.length
  const whyNot = store.captureWhyNot

  return (
    <div className="capture-panel">
      <div className="capture-row">
        <span className="capture-label">Page</span>
        <SegmentedControl
          data={{
            valueSelected: store.sourceMode,
            segList: [
              { value: 'current', labelText: 'The current tab' },
              { value: 'selected', labelText: `Tabs selected in Search (${countSelected})` }
            ]
          }}
          onEvent={(eventType: string, eventData: Record<string, unknown>) => {
            if (eventType === 'valueSelectedChange') store.setSourceMode(eventData.valueSelected)
          }}
        />
      </div>

      <div className="capture-source">
        {tabsSource.length === 0 ? (
          <div className="capture-empty">
            {store.sourceMode === 'selected' ? 'No tab is selected in the Search tab' : 'No tab is open in the window you came from'}
          </div>
        ) : tabsSource.length === 1 ? (
          <TabItem
            data={{
              id: String(tabsSource[0].tabSourceId),
              icon: tabsSource[0].favIconUrl ? <img className="tab-item-icon-image" src={tabsSource[0].favIconUrl} alt="" /> : <FileIcon />,
              title: tabsSource[0].title || 'Untitled tab',
              url: tabsSource[0].url,
              matchTexts: [],
              statuses: []
            }}
            config={{ layoutMode: 'list', sizeMode: 'compact', responsiveMode: 'container', isIconVisible: true, isCloseVisible: false, isCloseEnabled: false }}
          />
        ) : (
          <div className="capture-source-count" title={tabsSource.map((tab) => tab.title || tab.url).join('\n')}>
            {tabsSource.length} tabs, extracted one after another: {tabsSource.slice(0, 3).map((tab) => tab.title || tab.url).join(', ')}{tabsSource.length > 3 ? ', ...' : ''}
          </div>
        )}
      </div>

      <div className="capture-section-title">As Single HTML</div>
      <div className="capture-row">
        <span className="capture-label">Send to</span>
        <div className="capture-check-list">
          {store.destinationList.map((destination) => (
            <label className="control-bar-check" key={destination.id} title={store.destinationSummary(destination)}>
              <input
                type="checkbox"
                checked={store.destinationIdsEffective.includes(destination.id)}
                onChange={() => store.destinationToggle(destination.id)}
              />
              {destination.name}
            </label>
          ))}
        </div>
      </div>

      {store.isCloudChecked && !store.remote.isLoggedIn ? (
        <SignInHint store={store.remote} says="The Tab cloud keeps files for your account: sign in, or leave it out." isLine />
      ) : null}
      {store.isCloudChecked && store.remote.isLoggedIn ? (
        <div className="capture-row">
          <span className="capture-label">In the cloud</span>
          <SegmentedControl
            data={{
              valueSelected: store.attachTab ? 'tab' : 'none',
              segList: [
                { value: 'none', labelText: 'On its own' },
                { value: 'tab', labelText: store.attachTab ? 'With the tab' : 'With a tab of the cloud...' }
              ]
            }}
            onEvent={(eventType: string, eventData: Record<string, unknown>) => {
              if (eventType !== 'valueSelectedChange') return
              if (eventData.valueSelected === 'none') store.setAttachTab(null)
              else store.tabPickOpen('capture')
            }}
          />
          {store.attachTab ? (
            <button type="button" className="capture-chip" title="Choose another tab of the cloud" onClick={() => store.tabPickOpen('capture')}>
              {store.attachTab.title}
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="capture-row">
        <span className="capture-label" />
        <span title={whyNot}>
          <button
            type="button"
            className="control-bar-button control-bar-button-primary"
            disabled={whyNot !== ''}
            onClick={() => void store.captureStart()}
          >
            {store.action === 'start' ? 'Starting...' : tabsSource.length > 1 ? `Extract ${tabsSource.length} Tabs as Single HTML` : 'Extract as Single HTML'}
          </button>
        </span>
        <span className={`capture-message tab-search-message-${whyNot && store.messageStatus === 'idle' ? 'idle' : store.messageStatus}`}>
          {store.messageText || whyNot || 'The whole page as it is now, in one file'}
        </span>
      </div>

      {store.tabPick ? <CaptureTabPickDialog store={store} /> : null}
    </div>
  )
})
