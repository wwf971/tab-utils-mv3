import { useEffect } from 'react'
import { observer } from 'mobx-react-lite'
import { Download } from 'lucide-react'
import { sizeText, timeText } from '../shared/captureText'
import type { CaptureStore } from './CaptureStore'

// The page a capture of the cloud is read in (popup/build/index.html?view=capture&captureId=...):
// what it is, at the top, and the page as it was captured below. The page is shown in a frame that
// runs nothing of it and gives it no way to this extension (sandbox), whatever it holds.

export const CaptureViewer = observer(function CaptureViewer({ store }: { store: CaptureStore }) {
  const captureId = new URLSearchParams(window.location.search).get('captureId') ?? ''
  useEffect(() => {
    void store.viewerLoad(captureId)
  }, [store, captureId])
  const viewer = store.viewer
  const capture = viewer?.capture ?? null
  return (
    <div className="capture-viewer">
      <div className="capture-viewer-head">
        <div className="capture-viewer-text">
          <div className="capture-viewer-title">{capture ? (capture.title || 'Untitled page') : 'A single HTML file of the tab cloud'}</div>
          {capture ? (
            <div className="capture-viewer-facts">
              <a className="capture-link" href={capture.url} target="_blank" rel="noreferrer" title="Open the page as it is now">{capture.url}</a>
              <span>extracted {timeText(capture.timeCaptureMs, capture.zoneMin)}</span>
              <span>{sizeText(capture.sizeByte || capture.sizeStoredByte)}</span>
              <span>{capture.tab ? `kept with the tab "${capture.tab.title || capture.tab.url}"${capture.tab.isTrashed ? ' (in the trash)' : ''}` : 'kept on its own'}</span>
            </div>
          ) : null}
        </div>
        {capture ? (
          <button type="button" className="control-bar-button capture-viewer-button" onClick={() => store.viewerDownload()}>
            <Download size={13} />
            Download
          </button>
        ) : null}
      </div>
      {viewer?.status === 'ready' ? (
        <iframe className="capture-viewer-frame" title="The page as it was extracted" sandbox="" src={viewer.pageUrl} />
      ) : (
        <div className={`capture-viewer-wait ${viewer?.status === 'error' ? 'capture-error' : ''}`}>
          {!captureId ? 'No file is named' : viewer?.status === 'error' ? viewer.errorText : 'Reading the page from the cloud...'}
        </div>
      )}
    </div>
  )
})
