import type { ComponentType } from 'react'
import { observer } from 'mobx-react-lite'
import type { CaptureStore } from './CaptureStore'
import { CaptureRunPanel } from './CaptureRunPanel'
import { CaptureJobPanel } from './CaptureJobPanel'
import { CaptureCloudPanel } from './CaptureCloudPanel'
import { CaptureDestinationPanel } from './CaptureDestinationPanel'
import { CaptureOptionPanel } from './CaptureOptionPanel'
import './CapturePanel.css'

// What this plugin puts into the tab Extract of the popup (index.tsx says where each part stands):
//   Extract             the page chosen, extracted as a single HTML file; under what other plugins
//                       put there, what was extracted in this browser session
//   Single HTML Files   the files the tab cloud keeps
//   Destinations        where a file can be sent: the built-in ones, the reader's endpoints
//   Options             the engine and what it is told
//
// A part is drawn once the plugin answered what it is set to.
function partOf(Panel: ComponentType<{ store: CaptureStore, isFirst: boolean }>) {
  return observer(function CapturePart({ store, isFirst }: { store: CaptureStore, isFirst: boolean }) {
    if (!store.isStateLoaded) {
      return isFirst ? <div className="capture-empty">{store.messageStatus === 'error' ? store.messageText : 'Reading the plugin...'}</div> : null
    }
    return <Panel store={store} isFirst={isFirst} />
  })
}

export const CaptureRunPart = partOf(CaptureRunPanel)
export const CaptureJobPart = partOf(CaptureJobPanel)
export const CaptureFilePart = partOf(CaptureCloudPanel)
export const CaptureDestinationPart = partOf(CaptureDestinationPanel)
export const CaptureOptionPart = partOf(CaptureOptionPanel)
