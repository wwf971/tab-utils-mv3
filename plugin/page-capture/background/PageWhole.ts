// The step before an engine: a page that draws only the part of its list on the screen (a long
// chat) is read to its end and held whole while the engine captures it. The work is done in the
// page (../content/page-whole/content-whole.ts, where the why is written); this part gives the
// page the script, passes on how far it is, and shows the tab when the page asks for it (a page
// draws nothing while its tab is not the one shown).
//
// It never fails a capture: what could not be made whole is captured as it is, and that is said.

import { FLAG_WHOLE, PORT_WHOLE, WHOLE_READY_NONE, type WholeReady } from '../content/page-whole/whole-protocol'
import { pageClosedWhy } from './engine/CaptureEngine'
import { errorText } from './pageBytes'
import { tabReady } from './tabReady'

const fileWhole = 'plugin/page-capture/build/page-whole/content-whole.js'
// the page itself ends its reading after three minutes: this is for one that no longer answers
const timeoutMs = 5 * 60 * 1000

export interface PageWholeHeld extends WholeReady {
  // gives the page back as it was, and the window the tab it showed
  close: () => Promise<void>
}

async function scriptGive(tabId: number) {
  const probed = await chrome.scripting.executeScript({
    target: { tabId },
    func: (flagName: string) => Boolean((globalThis as unknown as Record<string, unknown>)[flagName]),
    args: [FLAG_WHOLE]
  })
  if (probed[0]?.result === true) return
  await chrome.scripting.executeScript({ target: { tabId }, files: [fileWhole] })
}

export async function pageWholeOpen(tabId: number, onProgress: (text: string) => void): Promise<PageWholeHeld> {
  let port: chrome.runtime.Port | null = null
  let tabIdShown: number | null = null
  const close = async () => {
    port?.disconnect()
    port = null
    if (tabIdShown === null) return
    // the reader may have gone to another tab meanwhile: then nothing is changed under them
    const tab = await chrome.tabs.get(tabId).catch(() => null)
    if (tab?.active) await chrome.tabs.update(tabIdShown, { active: true }).catch(() => undefined)
    tabIdShown = null
  }
  try {
    const tab = await tabReady(tabId)
    // the engine says why
    if (pageClosedWhy(tab.url ?? '')) return { ...WHOLE_READY_NONE, close }
    await scriptGive(tabId)
    const ready = await new Promise<WholeReady>((resolve, reject) => {
      const timeoutId = setTimeout(() => reject(new Error('it did not answer')), timeoutMs)
      const opened = chrome.tabs.connect(tabId, { name: PORT_WHOLE, frameId: 0 })
      port = opened
      opened.onDisconnect.addListener(() => {
        clearTimeout(timeoutId)
        reject(new Error(chrome.runtime.lastError?.message ?? 'the page was left'))
      })
      opened.onMessage.addListener((message) => {
        if (message?.type === 'progress') onProgress(String(message.text ?? ''))
        if (message?.type === 'hidden') void tabShow()
        if (message?.type === 'ready') {
          clearTimeout(timeoutId)
          resolve({ isMade: message.isMade === true, partCount: Number(message.partCount) || 0, missingText: String(message.missingText ?? '') })
        }
      })
      opened.postMessage({ type: 'open' })
    })
    return { ...ready, close }
  } catch (error) {
    await close()
    return { ...WHOLE_READY_NONE, missingText: `The page could not be read to its end (${errorText(error)}): what was on the screen is in the file`, close }
  }

  async function tabShow() {
    const tab = await chrome.tabs.get(tabId).catch(() => null)
    if (!tab || tab.active) return
    const shown = (await chrome.tabs.query({ active: true, windowId: tab.windowId }).catch(() => []))[0]
    tabIdShown = shown?.id ?? null
    await chrome.tabs.update(tabId, { active: true }).catch(() => undefined)
  }
}
