import { makeAutoObservable, runInAction } from 'mobx'
import type { SnapshotListItem } from '@wwf971/tab-manage-frontend-common'
import { API } from '../remote/RemoteApi'
import { SIGN_IN_FIRST } from '../remote/signInText'
import type { RemoteStore } from '../remote/RemoteStore'

// MobX store of the snapshots this browser keeps in the cloud: a remote backup of the snapshots it
// takes (doc/snapshot.md#a-copy-in-the-cloud). A snapshot goes up as the gzip of its json, to a
// signed address of the cloud's bucket, and is kept once it is there; one comes back down into
// this browser as a snapshot of its own (pinned, so the cleaning keeps it), and is then restored
// as any other from the Restore tab.

interface CloudSnapshot {
  snapshotId: string
  label: string
  deviceName: string
  browser: string
  timeTakeMs: number
  zoneMin: number
  windowCount: number
  tabCount: number
  sizeByte: number
  sizeStoredByte: number
  isPinned: boolean
  snapshotIdLocal: string
}

interface LocalSnapshot {
  snapshotId: string
  snapshotGenerateAtMs?: number
  windows?: Array<{ tabs?: unknown[] }>
  metadata?: { windowCountTotal?: number, tabCountTotal?: number }
}

// a time in the zone it was taken in: 2026-12-16 09:30 +09
export function timeZoneTextOf(timeMs: number, zoneMin: number) {
  if (!timeMs) return ''
  const shifted = new Date(timeMs + zoneMin * 60000)
  const pad = (value: number) => String(value).padStart(2, '0')
  const sign = zoneMin >= 0 ? '+' : '-'
  const zone = `${sign}${pad(Math.floor(Math.abs(zoneMin) / 60))}${Math.abs(zoneMin) % 60 ? `:${pad(Math.abs(zoneMin) % 60)}` : ''}`
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())} ${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())} ${zone}`
}

function browserName() {
  const agent = navigator.userAgent
  if (agent.includes('Firefox/')) return 'Firefox'
  if (agent.includes('Edg/')) return 'Edge'
  if (agent.includes('Chrome/')) return 'Chrome'
  return ''
}

async function gzipOf(text: string) {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

async function gunzipOf(data: ArrayBuffer) {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).text()
}

export class SnapshotCloudStore {
  remote: RemoteStore
  // what to do after a snapshot came down: the local list read again
  onLocalChange: () => void

  snapshotList: CloudSnapshot[] = []
  snapshotIdsSelected: string[] = []
  keepCountMax = 0
  byteTotal = 0
  isLoading = false
  readAt = 0
  action: string | null = null
  progressText = ''
  messageStatus: 'idle' | 'loading' | 'success' | 'error' = 'idle'
  messageText = ''

  constructor(remote: RemoteStore, onLocalChange: () => void) {
    this.remote = remote
    this.onLocalChange = onLocalChange
    makeAutoObservable(this, { remote: false, onLocalChange: false }, { autoBind: true })
  }

  get isBusy() {
    return this.action !== null || this.isLoading
  }

  // the cloud snapshots as the shared snapshot list draws them
  get listItems(): SnapshotListItem[] {
    return this.snapshotList.map((one) => ({
      snapshotId: one.snapshotId,
      snapshotGenerateAtText: [timeZoneTextOf(one.timeTakeMs, one.zoneMin), one.deviceName || one.browser, one.label].filter(Boolean).join(' · '),
      windowCountTotal: one.windowCount,
      tabCountTotal: one.tabCount,
      snapshotSizeByte: one.sizeByte || one.sizeStoredByte,
      isPinned: one.isPinned
    }))
  }

  get isEverySelectedPinned() {
    const selected = this.snapshotList.filter((one) => this.snapshotIdsSelected.includes(one.snapshotId))
    return selected.length > 0 && selected.every((one) => one.isPinned)
  }

  setMessage(status: 'idle' | 'loading' | 'success' | 'error', text: string) {
    this.messageStatus = status
    this.messageText = text
  }

  setSelected(snapshotIds: string[]) {
    this.snapshotIdsSelected = snapshotIds
  }

  async load() {
    if (!this.remote.isLoggedIn) {
      this.setMessage('error', SIGN_IN_FIRST)
      return false
    }
    this.isLoading = true
    const result = await this.remote.api<{ snapshotList: CloudSnapshot[], keepCountMax: number, byteTotal: number }>(API.snapshotList, { limit: 2000 })
    return runInAction(() => {
      this.isLoading = false
      if (result.code !== 0 || !result.data) {
        this.setMessage('error', result.message ?? 'The snapshots of the cloud were not read')
        return false
      }
      this.snapshotList = result.data.snapshotList
      this.keepCountMax = result.data.keepCountMax
      this.byteTotal = result.data.byteTotal
      this.snapshotIdsSelected = this.snapshotIdsSelected.filter((id) => this.snapshotList.some((one) => one.snapshotId === id))
      this.readAt = Date.now()
      if (this.messageStatus !== 'success') this.setMessage('idle', `${this.snapshotList.length} snapshot(s) in the cloud (it keeps ${this.keepCountMax} at most; the oldest not pinned go first)`)
      return true
    })
  }

  async run(actionName: string, loadingText: string, work: () => Promise<{ code: number, message?: string }>, successText: () => string) {
    if (this.action) return false
    this.action = actionName
    this.setMessage('loading', loadingText)
    let result: { code: number, message?: string }
    try {
      result = await work()
    } catch (error) {
      result = { code: -1, message: error instanceof Error ? error.message : String(error) }
    }
    const isOk = runInAction(() => {
      this.action = null
      this.progressText = ''
      if (result.code !== 0) {
        this.setMessage('error', result.message ?? `${actionName} failed`)
        return false
      }
      this.setMessage('success', successText())
      return true
    })
    await this.load()
    return isOk
  }

  // snapshots of this browser put in the cloud, one after another
  async upload(localSnapshotIdList: string[]) {
    let count = 0
    return this.run('upload', 'Putting the snapshots in the cloud...', async () => {
      for (const localId of localSnapshotIdList) {
        runInAction(() => { this.progressText = `${count + 1} of ${localSnapshotIdList.length}` })
        const got = await chrome.runtime.sendMessage({ action: 'snapshotGet', snapshotId: localId }) as { success: boolean, snapshot?: LocalSnapshot, error?: string }
        const snapshot = got?.snapshot
        if (!got?.success || !snapshot) return { code: -3, message: `The snapshot ${localId} was not read: ${got?.error ?? ''}` }
        const text = JSON.stringify(snapshot)
        const data = await gzipOf(text)
        const windowCount = snapshot.metadata?.windowCountTotal ?? snapshot.windows?.length ?? 0
        const tabCount = snapshot.metadata?.tabCountTotal ?? (snapshot.windows ?? []).reduce((sum, window) => sum + (window.tabs?.length ?? 0), 0)
        const started = await this.remote.api<{ snapshot: CloudSnapshot, upload: { url: string, method: string, headerMap: Record<string, string> } }>(API.snapshotUploadStart, {
          sizeStoredByte: data.byteLength, sizeByte: new TextEncoder().encode(text).byteLength, timeTakeMs: snapshot.snapshotGenerateAtMs ?? 0,
          zoneMin: -new Date().getTimezoneOffset(), browser: browserName(), windowCount, tabCount, snapshotIdLocal: snapshot.snapshotId
        })
        if (started.code !== 0 || !started.data) return started
        const put = await fetch(started.data.upload.url, { method: 'PUT', headers: started.data.upload.headerMap, body: data })
        if (!put.ok) return { code: -1, message: `The bytes of the snapshot were not taken (http ${put.status})` }
        const ended = await this.remote.api(API.snapshotUploadEnd, { snapshotId: started.data.snapshot.snapshotId })
        if (ended.code !== 0) return ended
        count += 1
      }
      return { code: 0 }
    }, () => `${count} snapshot(s) put in the cloud`)
  }

  // a snapshot of the cloud brought into this browser, as a snapshot of its own (pinned)
  async download(snapshotIdList: string[]) {
    let count = 0
    return this.run('download', 'Bringing the snapshots into this browser...', async () => {
      for (const snapshotId of snapshotIdList) {
        const got = await this.remote.api<{ url: string }>(API.snapshotGet, { snapshotId })
        if (got.code !== 0 || !got.data) return got
        const read = await fetch(got.data.url)
        if (!read.ok) return { code: -1, message: `The snapshot was not read (http ${read.status})` }
        const snapshot = JSON.parse(await gunzipOf(await read.arrayBuffer()))
        const imported = await chrome.runtime.sendMessage({ action: 'snapshotImport', snapshot }) as { success: boolean, error?: string }
        if (!imported?.success) return { code: -1, message: imported?.error ?? 'This browser did not keep it' }
        count += 1
      }
      this.onLocalChange()
      return { code: 0 }
    }, () => `${count} snapshot(s) brought into this browser (pinned): restore one from the Restore tab`)
  }

  async pinToggle() {
    const isPinned = !this.isEverySelectedPinned
    const idList = [...this.snapshotIdsSelected]
    return this.run('pin', isPinned ? 'Pinning...' : 'Unpinning...', async () => {
      for (const snapshotId of idList) {
        const result = await this.remote.api(API.snapshotSet, { snapshotId, isPinned })
        if (result.code !== 0) return result
      }
      return { code: 0 }
    }, () => `${idList.length} snapshot(s) ${isPinned ? 'pinned: never removed to make room' : 'unpinned'}`)
  }

  async remove() {
    const idList = [...this.snapshotIdsSelected]
    return this.run('remove', 'Removing...', () => this.remote.api(API.snapshotRemove, { snapshotIdList: idList }), () => `${idList.length} snapshot(s) removed from the cloud`)
  }
}
