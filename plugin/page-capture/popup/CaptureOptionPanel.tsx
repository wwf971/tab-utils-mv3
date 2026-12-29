import { useEffect, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { SegmentedControl } from '@wwf971/react-comp-misc'
import { DESTINATION_ID_DOWNLOAD } from '../shared/CaptureType'
import { ENGINE_ID_EXTENSION, downloadConfigNormalize } from '../shared/CaptureDefault'
import { FILE_NAME_TEMPLATE_DEFAULT } from '../shared/captureText'
import type { CaptureStore } from './CaptureStore'
import { NameValueRows } from './NameValueRows'

// The Options mode: which engine captures and what it is told, and how a downloaded capture is
// named. A switch is saved as it is flipped; a text is a draft until it is saved (it leaves its
// field, or Enter), and Escape gives the saved text back.

function DraftInput({
  value, placeholder, isDisabled, onCommit
}: {
  value: string
  placeholder?: string
  isDisabled?: boolean
  onCommit: (value: string) => void
}) {
  const [draft, setDraft] = useState(value)
  useEffect(() => { setDraft(value) }, [value])
  const isDirty = draft !== value
  return (
    <input
      className={`popup-dialog-input ${isDirty ? 'capture-input-dirty' : ''}`}
      type="text"
      spellCheck={false}
      placeholder={placeholder}
      value={draft}
      disabled={isDisabled}
      title={isDirty ? 'Not saved yet: Enter saves, Escape gives the saved text back' : ''}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => { if (isDirty) onCommit(draft) }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          if (isDirty) onCommit(draft)
        }
        if (event.key === 'Escape') setDraft(value)
      }}
    />
  )
}

export const CaptureOptionPanel = observer(function CaptureOptionPanel({ store }: { store: CaptureStore }) {
  const config = store.config
  if (!config) return null
  const option = config.engineOption
  const engine = store.engineList.find((one) => one.id === config.engineId) ?? null
  const download = downloadConfigNormalize(store.destinationList.find((one) => one.id === DESTINATION_ID_DOWNLOAD)?.config)

  const check = (labelText: string, titleText: string, isChecked: boolean, onChange: (isChecked: boolean) => void) => (
    <label className="control-bar-check capture-option-check" title={titleText}>
      <input type="checkbox" checked={isChecked} onChange={(event) => onChange(event.target.checked)} />
      {labelText}
    </label>
  )

  return (
    <div className="capture-panel capture-option-panel">
      <div className={`tab-search-message tab-search-message-${store.optionMessageStatus}`}>
        {store.optionMessageText || 'What makes a single HTML file of a page, and what it is told'}
      </div>

      <div className="capture-section-title">Engine</div>
      <div className="capture-row">
        <SegmentedControl
          data={{ valueSelected: config.engineId, segList: store.engineList.map((one) => ({ value: one.id, labelText: one.label })) }}
          onEvent={(eventType: string, eventData: Record<string, unknown>) => {
            if (eventType === 'valueSelectedChange') void store.configSet({ engineId: String(eventData.valueSelected) })
          }}
        />
      </div>
      <div className={`capture-note ${engine && !engine.isAvailable ? 'capture-error' : ''}`}>
        {engine ? `${engine.says} (${engine.note})` : `The engine ${config.engineId} is not in this build: choose another`}
      </div>
      {config.engineId === ENGINE_ID_EXTENSION ? (
        <div className="popup-dialog-form capture-option-form">
          <span className="popup-dialog-label">Extension id</span>
          <DraftInput
            value={config.singleFileExtensionId}
            placeholder="the SingleFile of this browser's store; or the id of another install"
            onCommit={(value) => void store.configSet({ singleFileExtensionId: value.trim() })}
          />
        </div>
      ) : null}

      <div className="capture-section-title">The Page</div>
      <div className="capture-option-list">
        {check('Read long lists to their end', 'A long chat draws only the part on the screen. It is scrolled from its start to its end first, so all of it is in the file; then you are back where you were', option.isWholeRead,
          (isChecked) => void store.engineOptionSet({ isWholeRead: isChecked }))}
      </div>
      <div className="capture-note">
        For a page that draws only what is on the screen, such as a long chat: you see it scroll once. Any other page is not scrolled.
      </div>

      <div className="capture-section-title">What the engine is told</div>
      <div className="capture-option-list">
        {check('Load what loads late', 'The page is told that all of it is on the screen, so pictures it loads only when they are seen are in the file. Nothing is scrolled', option.isLazyLoaded,
          (isChecked) => void store.engineOptionSet({ isLazyLoaded: isChecked }))}
        {check('Leave out what the page hides', 'Elements the page does not show are not kept: a smaller file', option.isHiddenRemoved,
          (isChecked) => void store.engineOptionSet({ isHiddenRemoved: isChecked }))}
        {check('Keep the frames of the page', 'The content of the frames is kept inside the one file', option.isFrameKept,
          (isChecked) => void store.engineOptionSet({ isFrameKept: isChecked }))}
        {check('Hook every page as it loads', 'Fonts a script of a page makes are then known when it is extracted. Off: no page is touched until it is extracted (the bundled engine)', option.isPageHooked,
          (isChecked) => void store.engineOptionSet({ isPageHooked: isChecked }))}
      </div>
      <div className="capture-note">
        More options, each by the engine&apos;s own name, e.g. removeAlternativeFonts or blockVideos. A value reads as yes or no (true, false), as a number, or else as a text.
      </div>
      <div className="capture-rows">
        <NameValueRows
          rows={store.extraRows}
          headerNameText="Option of the engine"
          headerValueText="Its value"
          nameBase="option"
          nameColWidth="200px"
          isNameUnique
          onChange={(rows) => store.extraRowsSave(rows)}
        />
      </div>

      <div className="capture-section-title">A Downloaded File</div>
      <div className="popup-dialog-form capture-option-form">
        <span className="popup-dialog-label">File name</span>
        <DraftInput value={download.fileNameTemplate} placeholder={FILE_NAME_TEMPLATE_DEFAULT} onCommit={(value) => void store.downloadConfigSet({ fileNameTemplate: value })} />
        <div className="popup-dialog-hint">Words: {'{title} {host} {date} {clock} {zone} {time} {timeMs}'}. The file ends in .html.</div>
        <span className="popup-dialog-label">Folder</span>
        <DraftInput value={download.folder} placeholder="the download folder itself; or a folder inside it: pages" onCommit={(value) => void store.downloadConfigSet({ folder: value })} />
      </div>
      <div className="capture-option-list">
        {check('Ask where to save each time', 'The browser shows its Save As window for every downloaded file', download.isSaveAsShown,
          (isChecked) => void store.downloadConfigSet({ isSaveAsShown: isChecked }))}
      </div>
    </div>
  )
})
