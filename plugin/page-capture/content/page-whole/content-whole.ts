// Makes a page whole before it is captured: START READING HERE for "the file holds only a part of
// the page". Given to the top frame of a page by ../../background/PageWhole.ts, right before the
// engine reads it; it knows no engine, and works with each of them.
//
// Chat sites and long feeds draw only the part of a list that is on the screen: what is scrolled
// away is taken out of the page, and the engine saves what is there. (The option of SingleFile for
// what loads late does not help: it tells the page its window is as tall as the document, and never
// scrolls a box inside it.) So the box is really scrolled from its start to its end, each part is
// copied while it is there (list-reader.ts), and the whole list stands in the page while the
// engine reads. Then the page is given back as it was.
//
// A page that is all there is left alone: it is not even scrolled (scroll-box.ts).

import { ListReader } from './list-reader'
import { boxPartlyDrawnFind } from './scroll-box'
import { FLAG_WHOLE, PORT_WHOLE, WHOLE_READY_NONE, type WholeReady } from './whole-protocol'

const shownWaitMs = 4000

const scope = globalThis as unknown as Record<string, unknown> & { chrome: typeof chrome }

async function shownWait(isGone: () => boolean) {
  const timeEnd = Date.now() + shownWaitMs
  while (document.visibilityState !== 'visible' && Date.now() < timeEnd && !isGone()) {
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  return document.visibilityState === 'visible'
}

function portServe(port: chrome.runtime.Port) {
  let reader: ListReader | null = null
  let isGone = false
  let isOpened = false
  const post = (message: Record<string, unknown>) => {
    if (isGone) return
    try {
      port.postMessage(message)
    } catch {
      isGone = true
    }
  }
  const open = async (): Promise<WholeReady> => {
    const box = boxPartlyDrawnFind()
    if (!box) return WHOLE_READY_NONE
    if (document.visibilityState !== 'visible') {
      post({ type: 'hidden' })
      if (!await shownWait(() => isGone)) {
        return { ...WHOLE_READY_NONE, missingText: 'This page draws only what is on the screen, and its tab could not be shown: only that part is in the file' }
      }
    }
    reader = new ListReader(box, (text) => post({ type: 'progress', text }), () => isGone)
    const isList = await reader.read()
    if (isList && !isGone) await reader.hold()
    // the page was closed to us meanwhile: given back here, the end of the port came too early for it
    if (isGone) await reader.close()
    isOpened = true
    return { isMade: true, partCount: isList ? reader.order.length : 0, missingText: reader.missingText }
  }
  port.onDisconnect.addListener(() => {
    isGone = true
    if (isOpened) void reader?.close()
  })
  port.onMessage.addListener((message) => {
    if (message?.type !== 'open') return
    open().then(
      (ready) => post({ type: 'ready', ...ready }),
      (error) => {
        void reader?.close()
        post({ type: 'ready', ...WHOLE_READY_NONE, missingText: `The page could not be read to its end: ${error instanceof Error ? error.message : String(error)}` })
      }
    )
  })
}

if (!scope[FLAG_WHOLE]) {
  scope[FLAG_WHOLE] = true
  scope.chrome.runtime.onConnect.addListener((port) => {
    if (port.name === PORT_WHOLE) portServe(port)
  })
}
