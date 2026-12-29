import { observer } from 'mobx-react-lite'
import { FileIcon, FolderView } from '@wwf971/react-comp-misc'
import { ControlBar, TabItem, type ControlBarButton, type TabItemBadge } from '@wwf971/tab-manage-frontend-common'
import { DESTINATION_ID_TAB_CLOUD, type CaptureJob } from '../shared/CaptureType'
import { sizeText, timeText } from '../shared/captureText'
import type { CaptureStore } from './CaptureStore'

// The Extract mode, its last part: the pages extracted as single HTML files in this browser session,
// those running and those that ended. The list is as long as they are: the tab scrolls, never the list.

const stateWordByState: Record<CaptureJob['state'], string> = {
  queued: 'Waiting',
  capturing: 'Extracting',
  sending: 'Sending',
  done: 'Done',
  failed: 'Failed'
}

const stateToneByState: Record<CaptureJob['state'], TabItemBadge['tone']> = {
  queued: 'neutral',
  capturing: 'info',
  sending: 'info',
  done: 'success',
  failed: 'danger'
}

// what a job says of itself, in a line
export function jobDetailText(job: CaptureJob) {
  if (job.state === 'queued') return 'Waiting for the pages before it'
  if (job.state === 'capturing' || job.state === 'sending') return job.progressText || stateWordByState[job.state]
  const partList: string[] = []
  if (job.capture) partList.push(`extracted ${timeText(job.capture.timeCaptureMs, job.capture.zoneMin)}, ${sizeText(job.capture.sizeByte)}`)
  if (job.pageText) partList.push(job.pageText)
  for (const result of job.resultList) {
    if (result.state === 'done') partList.push(`${result.destinationName}: ${result.message}`)
  }
  if (job.state === 'failed') partList.push(`failed: ${job.errorText}`)
  if (job.isTabClosedDone) partList.push('its tab was closed')
  else if (job.state === 'failed' && job.isTabClosed) partList.push('its tab was left open')
  return partList.join('; ')
}

function JobCell({ data }: { data?: CaptureJob }) {
  if (!data) return null
  const badges: TabItemBadge[] = [{
    id: 'state', labelText: stateWordByState[data.state], tone: stateToneByState[data.state], titleText: jobDetailText(data)
  }]
  // done, and yet something of the page may not be in the file: said beside it, never only in the line below
  if (data.isPagePartly) badges.push({ id: 'partly', labelText: 'Not whole', tone: 'warning', titleText: data.pageText })
  return (
    <TabItem
      data={{
        id: data.jobId,
        icon: data.tab.favIconUrl ? <img className="tab-item-icon-image" src={data.tab.favIconUrl} alt="" /> : <FileIcon />,
        title: data.capture?.title || data.tab.title || 'Untitled tab',
        url: data.capture?.url || data.tab.url,
        matchTexts: [],
        statuses: [],
        badges
      }}
      config={{
        layoutMode: 'list', sizeMode: 'compact', responsiveMode: 'container',
        isIconVisible: true, isCloseVisible: false, isCloseEnabled: false
      }}
    />
  )
}

export const CaptureJobPanel = observer(function CaptureJobPanel({ store }: { store: CaptureStore }) {
  const jobsSelected = store.jobsSelected
  const isFailedSelected = jobsSelected.some((job) => job.state === 'failed')
  const isEndedSelected = jobsSelected.some((job) => job.state === 'done' || job.state === 'failed')
  const jobFocused = jobsSelected[0] ?? store.jobListShown.find((job) => job.state === 'capturing' || job.state === 'sending') ?? store.jobListShown[0] ?? null

  const buttons: ControlBarButton[] = [
    {
      id: 'retry', labelText: 'Try Again',
      titleText: isFailedSelected ? 'Try the selected failed ones again: what was already sent is not sent twice' : 'Select one that failed first',
      isDisabled: !isFailedSelected, onClick: () => void store.jobsRetry()
    },
    {
      id: 'dismiss', labelText: 'Remove from List',
      titleText: isEndedSelected ? 'Take the selected ended ones out of this list (the files stay where they were sent)' : 'Select one that ended first',
      isDisabled: !isEndedSelected, onClick: () => void store.jobsDismiss(false)
    },
    {
      id: 'clear', labelText: 'Clear Ended',
      titleText: store.jobCountEnded > 0 ? 'Take every one that ended out of this list' : 'None has ended',
      isDisabled: store.jobCountEnded === 0, onClick: () => void store.jobsDismiss(true)
    }
  ]

  return (
    <div className="capture-panel">
      <div className="capture-section-title">Extracted in This Browser Session</div>
      <ControlBar data={{ buttons }} />
      <div className="tab-search-results capture-job-results">
        {store.jobListShown.length === 0 ? (
          <div className="popup-empty" style={{ height: 54 }}>Nothing yet</div>
        ) : <FolderView
          data={{
            columns: { job: { data: 'Page', align: 'left' } },
            colsOrder: ['job'],
            rows: store.jobListShown.map((job) => ({ id: job.jobId, data: { job } })),
            rowIdsSelected: store.jobIdsSelected,
            viewCurrent: 'list',
            statusBar: { itemCount: store.jobList.length, messageState: null }
          }}
          config={{
            colSizeById: { job: { width: 240, minWidth: 140, resizable: false } },
            isLastColFilled: true,
            isListOnly: true,
            isStatusBarVisible: false,
            isLocked: false,
            isRowReorderAllowed: false,
            selectionMode: 'multiple',
            compBodyByColId: (colId: string) => (colId === 'job' ? JobCell : undefined)
          }}
          onEvent={async (eventType, eventData) => {
            if (eventType === 'rowIdsSelectedChange') store.setJobIdsSelected(((eventData.rowIdsSelected as string[] | undefined) ?? []).map(String))
            return { code: 0 }
          }}
        />}
      </div>
      {jobFocused ? <div className={`capture-job-detail ${jobFocused.state === 'failed' ? 'tab-search-message-error' : ''}`}>
        {`${jobFocused.capture?.title || jobFocused.tab.title || jobFocused.tab.url}: ${jobDetailText(jobFocused)}`}
        {jobFocused.resultList.filter((result) => result.linkUrl).map((result) => (
          <a key={result.destinationId} className="capture-link" href={result.linkUrl} target="_blank" rel="noreferrer">
            {' '}open at {result.destinationName}
          </a>
        ))}
        {jobFocused.resultList.some((result) => result.destinationId === DESTINATION_ID_TAB_CLOUD && result.captureId) ? (
          <button
            type="button"
            className="capture-link-button"
            onClick={() => {
              const result = jobFocused.resultList.find((one) => one.destinationId === DESTINATION_ID_TAB_CLOUD)
              if (result?.captureId) void store.captureOpen(result.captureId)
            }}
          >
            read the page
          </button>
        ) : null}
      </div> : null}
    </div>
  )
})
