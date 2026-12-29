// The jobs of the plugin. A JOB is everything asked for one browser tab: its page captured by the
// engine, the capture sent to each destination asked, and (asked) the tab closed once all of it
// is done. Jobs run here, in the background, one after another, so they go on when the popup is
// closed; the open pages are told of every change and read the list again.
//
//   queued -> capturing -> sending -> done
//                                  -> failed   (what failed is said; the tab is never closed then)
//
// A job that failed is tried again as it is: what was already sent is not sent twice, and the
// page captured is kept a while so it is not captured twice either.
//
// The list (without the pages) is kept for the browser session, so it is there after the
// background was stopped and started again; a job caught in the middle by that is said to have
// been interrupted.

import {
  CHANGE,
  DESTINATION_ID_TAB_CLOUD,
  type CaptureConfig,
  type CaptureInfo,
  type CaptureJob,
  type CaptureJobResult,
  type CaptureStartParams
} from '../shared/CaptureType'
import { zoneMinNow } from '../shared/captureText'
import { engineGet, type CaptureEngine } from './engine/CaptureEngine'
import { kindGet } from './destination/Destination'
import { pageWholeOpen } from './PageWhole'
import { errorText, sha256Hex } from './pageBytes'
import type { PluginHost } from './PluginHost'

const sessionStorageKey = 'pageCaptureJobList'
const jobCountMax = 200
const pageHeldMax = 3
const notifyGapMs = 250
const keepAliveMs = 20 * 1000

function idMake() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

function isEnded(job: CaptureJob) {
  return job.state === 'done' || job.state === 'failed'
}

export class CaptureJobRunner {
  jobList: CaptureJob[] = []
  host: PluginHost
  configGet: () => Promise<CaptureConfig>
  isRunning = false
  isStopped = false
  // what the jobs of one ask share (the window of the cloud the first of them made)
  sharedByBatch = new Map<string, Record<string, unknown>>()
  // the page of a job that failed after it was captured, for the next try
  pageByJobId = new Map<string, Blob>()
  waiterList: Array<{ jobIdList: string[], resolve: () => void }> = []
  notifyTimeoutId: ReturnType<typeof setTimeout> | null = null

  constructor(host: PluginHost, configGet: () => Promise<CaptureConfig>) {
    this.host = host
    this.configGet = configGet
  }

  // the list of the browser session read back; what was running is over, what waited goes on
  async load() {
    const stored = await chrome.storage.session?.get(sessionStorageKey).catch(() => ({})) as Record<string, unknown> | undefined
    const jobList = Array.isArray(stored?.[sessionStorageKey]) ? stored[sessionStorageKey] as CaptureJob[] : []
    this.jobList = jobList.map((job) => (
      job.state === 'capturing' || job.state === 'sending'
        ? { ...job, state: 'failed', progressText: '', errorText: 'Interrupted: the browser stopped the background of the extension. Try again', timeEndMs: Date.now() }
        : job
    ))
    if (this.jobList.some((job) => job.state === 'queued')) void this.run()
  }

  stop() {
    this.isStopped = true
    this.pageByJobId.clear()
  }

  save() {
    void chrome.storage.session?.set({ [sessionStorageKey]: this.jobList }).catch(() => undefined)
  }

  // a change of the list: kept, who waits for jobs that ended answered, the open pages told (not
  // more often than they can draw)
  changed() {
    this.save()
    this.waiterList = this.waiterList.filter((waiter) => {
      const isOver = waiter.jobIdList.every((jobId) => {
        const job = this.jobList.find((one) => one.jobId === jobId)
        return !job || isEnded(job)
      })
      if (isOver) waiter.resolve()
      return !isOver
    })
    if (this.notifyTimeoutId !== null) return
    this.notifyTimeoutId = setTimeout(() => {
      this.notifyTimeoutId = null
      this.host.notify(CHANGE.job)
    }, notifyGapMs)
  }

  jobSet(job: CaptureJob, patch: Partial<CaptureJob>) {
    Object.assign(job, patch)
    this.changed()
  }

  start(params: CaptureStartParams, config: CaptureConfig): { code: number, message: string, jobList: CaptureJob[] } {
    const tabList = (params.tabList ?? []).filter((tab) => Number.isInteger(tab?.tabSourceId))
    if (tabList.length === 0) return { code: -1, message: 'No tab to capture', jobList: [] }
    const cloudTab = params.cloudTab ?? { mode: 'none', tabId: '', windowId: null, tagIdList: [] }
    const idList = [...new Set((params.destinationIdList ?? []).map(String))]
    // a capture of a tab of the cloud is kept in the cloud, whatever else is asked
    if (cloudTab.mode !== 'none' && !idList.includes(DESTINATION_ID_TAB_CLOUD)) idList.unshift(DESTINATION_ID_TAB_CLOUD)
    const destinationList = idList.map((id) => config.destinationList.find((one) => one.id === id))
    if (idList.length === 0) return { code: -1, message: 'Choose where the file is sent', jobList: [] }
    if (destinationList.some((one) => !one)) return { code: -3, message: 'A destination asked is no more: read the list again', jobList: [] }
    if (cloudTab.mode === 'attach' && !cloudTab.tabId) return { code: -1, message: 'Name the tab of the cloud the file is kept with', jobList: [] }
    // the cloud first: the tab it makes is known to what follows
    const resultList: CaptureJobResult[] = destinationList
      .map((destination) => ({
        destinationId: destination!.id, destinationName: destination!.name, state: 'pending' as const, message: '', linkUrl: '', captureId: ''
      }))
      .sort((one, other) => Number(other.destinationId === DESTINATION_ID_TAB_CLOUD) - Number(one.destinationId === DESTINATION_ID_TAB_CLOUD))
    const batchId = idMake()
    const made: CaptureJob[] = tabList.map((tab) => ({
      jobId: idMake(),
      batchId,
      timeStartMs: Date.now(),
      timeEndMs: 0,
      tab: { tabSourceId: tab.tabSourceId, url: String(tab.url ?? ''), title: String(tab.title ?? ''), favIconUrl: String(tab.favIconUrl ?? '') },
      destinationIdList: resultList.map((one) => one.destinationId),
      cloudTab: { mode: cloudTab.mode, tabId: String(cloudTab.tabId ?? ''), windowId: cloudTab.windowId ?? null, tagIdList: [...(cloudTab.tagIdList ?? [])] },
      isTabClosed: params.isTabClosed === true,
      state: 'queued',
      progressText: '',
      errorText: '',
      pageText: '',
      isPagePartly: false,
      capture: null,
      resultList: resultList.map((one) => ({ ...one })),
      cloudTabId: cloudTab.mode === 'attach' ? String(cloudTab.tabId) : '',
      cloudWindowId: '',
      isTabClosedDone: false
    }))
    this.jobList = [...this.jobList, ...made]
    // the oldest that ended go when the list is long
    while (this.jobList.length > jobCountMax) {
      const index = this.jobList.findIndex(isEnded)
      if (index < 0) break
      this.pageByJobId.delete(this.jobList[index].jobId)
      this.jobList.splice(index, 1)
    }
    this.changed()
    void this.run()
    return { code: 0, message: '', jobList: made }
  }

  retry(jobId: string) {
    const job = this.jobList.find((one) => one.jobId === jobId)
    if (!job) return { code: -3, message: 'The job is no more in the list' }
    if (job.state !== 'failed') return { code: -8, message: 'Only a job that failed is tried again' }
    for (const result of job.resultList) {
      if (result.state !== 'done') Object.assign(result, { state: 'pending', message: '' })
    }
    this.jobSet(job, { state: 'queued', errorText: '', progressText: '', timeEndMs: 0 })
    void this.run()
    return { code: 0, message: '' }
  }

  // jobs that ended taken from the list: those named, or all of them
  dismiss(jobIdList: string[] | null) {
    const idSet = jobIdList ? new Set(jobIdList) : null
    this.jobList = this.jobList.filter((job) => {
      const isGone = isEnded(job) && (!idSet || idSet.has(job.jobId))
      if (isGone) this.pageByJobId.delete(job.jobId)
      return !isGone
    })
    this.changed()
    return { code: 0, message: '' }
  }

  // answered once the jobs named have ended
  wait(jobIdList: string[]) {
    return new Promise<void>((resolve) => {
      this.waiterList.push({ jobIdList, resolve })
      this.changed()
    })
  }

  async run() {
    if (this.isRunning) return
    this.isRunning = true
    // the browser stops a background that seems idle: asking it something now and then keeps it
    const keepAliveId = setInterval(() => { void chrome.runtime.getPlatformInfo?.().catch(() => undefined) }, keepAliveMs)
    try {
      for (;;) {
        if (this.isStopped) break
        const job = this.jobList.find((one) => one.state === 'queued')
        if (!job) break
        await this.jobRun(job)
      }
    } finally {
      clearInterval(keepAliveId)
      this.isRunning = false
    }
  }

  pageHold(jobId: string, page: Blob) {
    this.pageByJobId.delete(jobId)
    this.pageByJobId.set(jobId, page)
    while (this.pageByJobId.size > pageHeldMax) {
      const oldest = this.pageByJobId.keys().next().value
      if (oldest === undefined) break
      this.pageByJobId.delete(oldest)
    }
  }

  // the page of a job captured, held whole while the engine reads it (PageWhole.ts)
  async pageCapture(job: CaptureJob, engine: CaptureEngine, config: CaptureConfig) {
    const onProgress = (text: string) => this.jobSet(job, { progressText: text })
    if (!config.engineOption.isWholeRead) return engine.capture(job.tab, config, onProgress)
    const whole = await pageWholeOpen(job.tab.tabSourceId, onProgress)
    try {
      if (whole.partCount > 0 || whole.missingText) {
        this.jobSet(job, { pageText: whole.missingText || `read to its end, ${whole.partCount} parts`, isPagePartly: whole.missingText !== '' })
      }
      // held whole, the page has scrolled past everything: an engine that tells it of another
      // window size now would only set its list going again
      return await engine.capture(job.tab, whole.partCount > 0 ? { ...config, engineOption: { ...config.engineOption, isLazyLoaded: false } } : config, onProgress)
    } finally {
      await whole.close()
    }
  }

  async jobRun(job: CaptureJob) {
    try {
      const config = await this.configGet()
      let page = this.pageByJobId.get(job.jobId) ?? null
      let capture: CaptureInfo | null = page ? job.capture : null
      if (!page || !capture) {
        this.jobSet(job, { state: 'capturing', progressText: 'Starting', errorText: '', pageText: '', isPagePartly: false, capture: null })
        const engine = engineGet(config.engineId)
        if (!engine) throw new Error(`The engine ${config.engineId} is not in this build: choose another in the options`)
        const content = await this.pageCapture(job, engine, config)
        page = content.page
        capture = {
          url: content.url,
          title: content.title,
          timeCaptureMs: Date.now(),
          zoneMin: zoneMinNow(),
          contentType: content.contentType,
          sizeByte: page.size,
          sha256: await sha256Hex(page),
          engine: content.engine
        }
        this.pageHold(job.jobId, page)
        this.jobSet(job, { capture })
      }
      this.jobSet(job, { state: 'sending', progressText: 'Sending' })
      let shared = this.sharedByBatch.get(job.batchId)
      if (!shared) {
        shared = {}
        this.sharedByBatch.set(job.batchId, shared)
      }
      for (const result of job.resultList) {
        if (result.state === 'done') continue
        const destination = config.destinationList.find((one) => one.id === result.destinationId)
        const kind = destination ? kindGet(destination.kind) : null
        if (!destination || !kind) {
          Object.assign(result, { state: 'failed', message: 'The destination is no more' })
          this.changed()
          continue
        }
        Object.assign(result, { state: 'sending', message: '' })
        this.changed()
        const answer = await kind.send(destination, {
          capture,
          page,
          tab: job.tab,
          cloudTab: job.cloudTab,
          cloudTabId: job.cloudTabId,
          cloudTabSet: (tabId, windowId) => this.jobSet(job, { cloudTabId: tabId, cloudWindowId: windowId }),
          shared,
          onProgress: (text) => this.jobSet(job, { progressText: text })
        }).catch((error) => ({ code: -1, message: errorText(error) }))
        Object.assign(result, {
          state: answer.code === 0 ? 'done' : 'failed',
          message: answer.message,
          linkUrl: ('linkUrl' in answer ? answer.linkUrl : '') ?? '',
          captureId: ('captureId' in answer ? answer.captureId : '') ?? ''
        })
        this.changed()
      }
      const failed = job.resultList.find((result) => result.state !== 'done')
      let isTabClosedDone = job.isTabClosedDone
      if (!failed && job.isTabClosed && !isTabClosedDone) {
        // closed only now: everything asked for the tab is where it should be
        try {
          await chrome.tabs.remove(job.tab.tabSourceId)
          isTabClosedDone = true
        } catch {
          // the tab was closed meanwhile
          isTabClosedDone = true
        }
      }
      if (!failed) this.pageByJobId.delete(job.jobId)
      this.jobSet(job, {
        state: failed ? 'failed' : 'done',
        errorText: failed ? `${failed.destinationName}: ${failed.message}` : '',
        progressText: '',
        timeEndMs: Date.now(),
        isTabClosedDone
      })
    } catch (error) {
      this.jobSet(job, { state: 'failed', errorText: errorText(error), progressText: '', timeEndMs: Date.now() })
    }
  }
}
