// The bundle every frame of a page is given before a capture: the engine's frame part, which
// sends the content of a frame the top frame cannot read (another site's, a sandboxed one), and
// the answer to a fetch the engine asks a frame to make (a resource read with the frame's own
// cookies and cache).

import './browser-shim'
import * as frameTree from 'single-file-core/single-file-frames.js'
import { FLAG_FRAMES, MESSAGE_FRAME_FETCH, bytesToBase64 } from './content-protocol'

const scope = globalThis as unknown as Record<string, unknown> & { chrome: typeof chrome }

if (!scope[FLAG_FRAMES]) {
  scope[FLAG_FRAMES] = true
  // as the SingleFile extension leaves it: the frame part reachable from the frames of the same site
  if (!scope.singlefile) scope.singlefile = frameTree

  scope.chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.method !== MESSAGE_FRAME_FETCH) return undefined
    // the engine names a frame by the id it gave it (globalThis.frameId): the others stay silent
    if (!scope.frameId || scope.frameId !== message.frameId) return undefined
    fetch(message.url, { cache: message.cache || 'force-cache', headers: message.headers, referrerPolicy: 'strict-origin-when-cross-origin' })
      .then(async (response) => {
        sendResponse({
          status: response.status,
          url: response.url,
          headerList: [...response.headers],
          base64: bytesToBase64(new Uint8Array(await response.arrayBuffer()))
        })
      })
      .catch((error) => sendResponse({ error: error instanceof Error ? error.message : String(error) }))
    return true
  })
}
