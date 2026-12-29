import { useState } from 'react'
import { observer } from 'mobx-react-lite'
import { FolderView, SegmentedControl } from '@wwf971/react-comp-misc'
import { ControlBar, type ControlBarButton } from '@wwf971/tab-manage-frontend-common'
import { KIND_HTTP } from '../shared/CaptureType'
import { isDestinationBuiltIn } from '../shared/CaptureDefault'
import type { CaptureStore } from './CaptureStore'
import { NameValueRows } from './NameValueRows'

// The Destinations mode: where a capture can be sent. Download and Tab cloud are built in; an
// endpoint is the reader's own: one http request carrying the page, whose address, form, fields
// and headers are said here (nothing of it is code).

const colSizeById = {
  name: { width: 110, minWidth: 70, resizable: true },
  kind: { width: 70, minWidth: 50, resizable: true },
  isDefault: { width: 64, minWidth: 50, resizable: true },
  says: { width: 320, minWidth: 120, resizable: true }
}

const wordsText = 'Words filled from the page: {url} {host} {title} {time} {timeMs} {date} {clock} {zone} {zoneMin} {zoneHour} {sizeByte} {sha256} {fileName} {engine} {tabId}'

function TextCell({ data }: { data?: unknown }) {
  const text = `${data ?? ''}`
  return <span className="snapshot-cell-text" title={text}>{text}</span>
}

const EndpointDialog = observer(function EndpointDialog({ store }: { store: CaptureStore }) {
  const draft = store.endpointDraft
  if (!draft) return null
  const config = draft.config
  const isBusy = draft.action !== null
  const fileFieldLabel = config.bodyKind === 'json' ? 'Page key' : 'File field'
  return (
    <div className="popup-dialog-backdrop capture-endpoint-backdrop" onClick={() => store.endpointDraftClose()}>
      <div className="popup-dialog" onClick={(event) => event.stopPropagation()}>
        <div className="popup-dialog-title">{draft.id ? 'Endpoint' : 'A new endpoint'}</div>
        <div className="popup-dialog-text">One http request carrying the page is sent to the address. {wordsText}.</div>
        <div className="popup-dialog-form">
          <span className="popup-dialog-label">Name</span>
          <input
            className={`popup-dialog-input ${draft.errorField === 'name' ? 'popup-dialog-input-error' : ''}`}
            type="text" spellCheck={false} placeholder="My archive" value={draft.name} disabled={isBusy}
            onChange={(event) => store.setEndpointName(event.target.value)}
          />
          <span className="popup-dialog-label">Address</span>
          <input
            className={`popup-dialog-input ${draft.errorField === 'url' ? 'popup-dialog-input-error' : ''}`}
            type="text" spellCheck={false} placeholder="https://example.com/file/upload_file" value={config.url} disabled={isBusy}
            onChange={(event) => store.setEndpointConfig({ url: event.target.value })}
          />
          <span className="popup-dialog-label">Method</span>
          <div className="capture-form-row">
            <SegmentedControl
              data={{ valueSelected: config.method, segList: [{ value: 'POST', labelText: 'POST' }, { value: 'PUT', labelText: 'PUT' }] }}
              config={{ isDisabled: isBusy }}
              onEvent={(eventType: string, eventData: Record<string, unknown>) => {
                if (eventType === 'valueSelectedChange') store.setEndpointConfig({ method: eventData.valueSelected === 'PUT' ? 'PUT' : 'POST' })
              }}
            />
          </div>
          <span className="popup-dialog-label">Sent as</span>
          <div className="capture-form-row">
            <SegmentedControl
              data={{
                valueSelected: config.bodyKind,
                segList: [
                  { value: 'multipart', labelText: 'A file of a form' },
                  { value: 'raw', labelText: 'The body' },
                  { value: 'json', labelText: 'A text in JSON' }
                ]
              }}
              config={{ isDisabled: isBusy }}
              onEvent={(eventType: string, eventData: Record<string, unknown>) => {
                if (eventType !== 'valueSelectedChange') return
                const bodyKind = eventData.valueSelected === 'raw' || eventData.valueSelected === 'json' ? eventData.valueSelected : 'multipart'
                store.setEndpointConfig({ bodyKind })
              }}
            />
            <label className="control-bar-check" title="The page is sent as its gzip (in JSON: as base64 of it)">
              <input type="checkbox" checked={config.isGzip} disabled={isBusy} onChange={(event) => store.setEndpointConfig({ isGzip: event.target.checked })} />
              gzip
            </label>
          </div>
          {config.bodyKind !== 'raw' ? (
            <>
              <span className="popup-dialog-label">{fileFieldLabel}</span>
              <input
                className="popup-dialog-input" type="text" spellCheck={false} placeholder="file" value={config.fileField} disabled={isBusy}
                onChange={(event) => store.setEndpointConfig({ fileField: event.target.value })}
              />
              <span className="popup-dialog-label capture-label-top">Fields</span>
              <div className="capture-rows">
                <NameValueRows
                  rows={draft.fieldRows}
                  headerNameText="Field"
                  headerValueText="Its value (words of the page are filled)"
                  nameBase="field"
                  isLocked={isBusy}
                  onChange={(rows) => store.setEndpointRows('fieldRows', rows)}
                />
              </div>
            </>
          ) : null}
          <span className="popup-dialog-label capture-label-top">Headers</span>
          <div className="capture-rows">
            <NameValueRows
              rows={draft.headerRows}
              headerNameText="Header"
              headerValueText="Its value (kept in this browser as it is typed)"
              nameBase="Authorization"
              isLocked={isBusy}
              isNameUnique
              onChange={(rows) => store.setEndpointRows('headerRows', rows)}
            />
          </div>
          <span className="popup-dialog-label">Done when</span>
          <input
            className="popup-dialog-input" type="text" spellCheck={false} placeholder="any 2xx answer; or a path of its JSON that is true: is_success"
            value={config.successPath} disabled={isBusy}
            onChange={(event) => store.setEndpointConfig({ successPath: event.target.value })}
          />
          <span className="popup-dialog-label">Page is at</span>
          <input
            className="popup-dialog-input" type="text" spellCheck={false} placeholder="nothing shown; or https://example.com/file/{response.data.file_id}"
            value={config.resultUrl} disabled={isBusy}
            onChange={(event) => store.setEndpointConfig({ resultUrl: event.target.value })}
          />
        </div>
        <div className={`popup-dialog-text capture-test-text tab-search-message-${draft.errorText ? 'error' : draft.testStatus}`}>
          {draft.errorText || draft.testText || 'Try sends a test page of a few lines to the endpoint as it is typed here, without saving it.'}
        </div>
        <div className="popup-dialog-actions">
          <button type="button" className="control-bar-button" disabled={isBusy} onClick={() => void store.endpointTest()}>
            {draft.action === 'test' ? 'Trying...' : 'Try'}
          </button>
          <button type="button" className="control-bar-button control-bar-button-primary" disabled={isBusy} onClick={() => void store.endpointSave()}>
            {draft.action === 'save' ? 'Saving...' : 'Save'}
          </button>
          <button type="button" className="control-bar-button" disabled={isBusy} onClick={() => store.endpointDraftClose()}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
})

export const CaptureDestinationPanel = observer(function CaptureDestinationPanel({ store }: { store: CaptureStore }) {
  const [idSelected, setIdSelected] = useState<string | null>(null)
  const selected = store.destinationList.find((one) => one.id === idSelected) ?? null
  const isEndpoint = selected?.kind === KIND_HTTP
  const defaultIdList = store.config?.destinationIdListDefault ?? []
  const removeAsk = store.destinationList.find((one) => one.id === store.endpointRemoveAskId) ?? null
  const whyEndpoint = selected ? (isEndpoint ? '' : `${selected.name} is built in: its settings are in Options`) : 'Select an endpoint first'

  const buttons: ControlBarButton[] = [
    { id: 'add', labelText: 'Add an Endpoint...', titleText: 'A destination of your own: one http request carrying the page', onClick: () => store.endpointDraftOpen(null) },
    { id: 'edit', labelText: 'Edit...', titleText: whyEndpoint || 'Change the endpoint', isDisabled: !isEndpoint, onClick: () => store.endpointDraftOpen(selected) },
    { id: 'remove', labelText: 'Remove...', className: 'control-bar-button-danger', titleText: whyEndpoint || 'Remove the endpoint', isDisabled: !isEndpoint, onClick: () => store.setEndpointRemoveAsk(selected?.id ?? null) }
  ]
  // whether the destination selected is one a capture goes to by default: a state, so a check
  const defaultCheck = (
    <label
      className="control-bar-check"
      title={selected
        ? 'A page extracted from its menu or by the shortcut is sent to the destinations used by default; they are also the ones checked when the Extract tab opens'
        : 'Select a destination first'}
    >
      <input
        type="checkbox"
        checked={selected !== null && defaultIdList.includes(selected.id)}
        disabled={!selected}
        onChange={() => { if (selected) void store.defaultToggle(selected.id) }}
      />
      Used by default
    </label>
  )

  return (
    <div className="capture-panel">
      <ControlBar data={{ buttons }} controlAfterById={{ remove: defaultCheck }} />
      <div className={`tab-search-message tab-search-message-${store.optionMessageStatus}`}>
        {store.optionMessageText || 'A file is sent to each destination checked when it is made'}
      </div>
      <div className="snapshot-list capture-destination-results">
        <FolderView
          data={{
            columns: {
              name: { data: 'Destination', align: 'left' },
              kind: { data: 'Kind', align: 'left' },
              isDefault: { data: 'By default', align: 'left' },
              says: { data: 'What it does', align: 'left' }
            },
            colsOrder: ['name', 'kind', 'isDefault', 'says'],
            rows: store.destinationList.map((destination) => ({
              id: destination.id,
              data: {
                name: destination.name,
                kind: isDestinationBuiltIn(destination.id) ? 'built in' : store.kindLabel(destination.kind),
                isDefault: defaultIdList.includes(destination.id) ? 'yes' : '',
                says: store.destinationSummary(destination)
              }
            })),
            rowIdsSelected: idSelected ? [idSelected] : [],
            viewCurrent: 'list',
            statusBar: { itemCount: store.destinationList.length, messageState: null }
          }}
          config={{
            bodyHeight: 200,
            colSizeById,
            isLastColFilled: true,
            isListOnly: true,
            isStatusBarVisible: false,
            isLocked: false,
            isRowReorderAllowed: false,
            selectionMode: 'single',
            compBodyByColId: () => TextCell
          }}
          onEvent={async (eventType, eventData) => {
            if (eventType === 'rowIdsSelectedChange') {
              const rowIds = (eventData.rowIdsSelected as string[] | undefined) ?? []
              setIdSelected(rowIds.length > 0 ? String(rowIds[rowIds.length - 1]) : null)
            }
            if (eventType === 'rowDoubleClick') {
              const destination = store.destinationList.find((one) => one.id === String(eventData.rowId ?? ''))
              if (destination?.kind === KIND_HTTP) store.endpointDraftOpen(destination)
            }
            return { code: 0 }
          }}
        />
      </div>

      {store.endpointDraft ? <EndpointDialog store={store} /> : null}

      {removeAsk ? (
        <div className="popup-dialog-backdrop" onClick={() => store.setEndpointRemoveAsk(null)}>
          <div className="popup-dialog popup-dialog-narrow" onClick={(event) => event.stopPropagation()}>
            <div className="popup-dialog-title">Remove the endpoint "{removeAsk.name}"?</div>
            <div className="popup-dialog-text">Files are no more sent there. What it already took stays where it is.</div>
            <div className="popup-dialog-actions">
              <button type="button" className="control-bar-button control-bar-button-danger" onClick={() => void store.endpointRemove()}>Remove</button>
              <button type="button" className="control-bar-button" onClick={() => store.setEndpointRemoveAsk(null)}>Cancel</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
})
