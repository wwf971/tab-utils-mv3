import { observer } from 'mobx-react-lite'
import { FileIcon } from '@wwf971/react-comp-misc'
import { TabItem } from '@wwf971/tab-manage-frontend-common'
import { SignInHint } from '../../../popup/src/remote/SignInHint'
import type { ExtractStore } from './ExtractStore'
import './ExtractPanel.css'

// What this plugin puts into the tab Extract of the popup: the page of the tab the reader came from
// extracted as Markdown. One press opens the page of the plugin beside that tab; there the tab is
// extracted as a single HTML file, the recipes of its extract task are run, and the assistant is at
// hand. Nothing is downloaded or uploaded by hand, and the popup may close.
//
// isFirst: the plugin Page Capture, whose part stands over this one, is off. Then the page is shown
// here, and the reader is asked to allow what both ways of extracting need.
//
// Buttons and message lines are the popup's shared ones (control-bar-button, tab-search-message-*).

export const ExtractPanel = observer(function ExtractPanel({ store, isFirst }: { store: ExtractStore, isFirst: boolean }) {
  const tab = store.tabCurrent
  const whyNot = store.extractWhyNot
  return (
    <div className="extract-panel">
      {isFirst ? (
        <div className="extract-row">
          <span className="extract-label">Page</span>
          <div className="extract-source">
            {tab ? (
              <TabItem
                data={{
                  id: String(tab.tabId),
                  icon: tab.favIconUrl ? <img className="tab-item-icon-image" src={tab.favIconUrl} alt="" /> : <FileIcon />,
                  title: tab.title || 'Untitled tab',
                  url: tab.url,
                  matchTexts: [],
                  statuses: []
                }}
                config={{ layoutMode: 'list', sizeMode: 'compact', responsiveMode: 'container', isIconVisible: true, isCloseVisible: false, isCloseEnabled: false }}
              />
            ) : <div className="extract-empty">No tab is open in the window you came from</div>}
          </div>
        </div>
      ) : null}

      {store.capturePlugin && !store.isCaptureOn ? (
        <>
          <div className="extract-section-title">Allow It Once</div>
          <div className="extract-row">
            <span className="extract-label" />
            <button type="button" className="control-bar-button control-bar-button-primary" onClick={() => void store.captureTurnOn()}
              title="The browser asks you whether Tab Utils may read the pages you extract and save files">
              Allow Extracting Pages...
            </button>
            <span className="extract-note">The browser asks you once. Then a page is extracted as a single HTML file, or as Markdown</span>
          </div>
        </>
      ) : null}

      <div className="extract-section-title">As Markdown</div>
      {store.isSignInNeeded ? <SignInHint store={store.host.popup.remote} says="Recipes, and what they find, are kept for your account." isLine /> : null}
      <div className="extract-row">
        <span className="extract-label" />
        <span title={whyNot}>
          <button type="button" className="control-bar-button control-bar-button-primary" disabled={whyNot !== '' || store.action !== null} onClick={() => void store.extractCurrent()}>
            {store.action === 'extract' ? 'Opening...' : 'Extract as Markdown'}
          </button>
        </span>
        <span className={`extract-message tab-search-message-${whyNot && store.messageStatus === 'idle' ? 'idle' : store.messageStatus}`}>
          {store.messageText || whyNot || 'Only the text of the current tab: a chat as its messages'}
        </span>
      </div>
      <div className="extract-row">
        <span className="extract-label" />
        <button type="button" className="control-bar-button" disabled={store.action !== null} onClick={() => void store.workbenchOpen()}
          title="A page of its own: every single HTML file kept in the cloud, the extract tasks and their recipes, the results; another tab is extracted from there too">
          Open the Workbench
        </button>
        <span className="extract-note">Recipes, results and the assistant that writes recipes</span>
      </div>
    </div>
  )
})
