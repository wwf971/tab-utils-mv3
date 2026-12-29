// What the content part of the bundled engine and its background part say to each other. The
// engine's own messages (their names start with "singlefile.") are not written here: the
// background part passes them on as the SingleFile extension does (EngineSingleFileCore.ts).

// a flag each bundle leaves in the world it runs in, so a page is given a bundle once
export const FLAG_FRAMES = '__tabUtilsPageCaptureFrames'
export const FLAG_MAIN = '__tabUtilsPageCaptureMain'
export const FLAG_HOOKS = '__tabUtilsPageCaptureHooks'

// background -> the top frame: capture now. answered { isStarted: true }
export const MESSAGE_START = 'pageCapture.start'
// content -> background -> every frame: fetch this from the frame the engine names
export const MESSAGE_FRAME_FETCH = 'pageCapture.frameFetch'
// the port the top frame opens for one capture: its name is this, then the key of the capture
export const PORT_PREFIX = 'page-capture:'

// what goes through the port
//   content -> background
//     { type: 'progress', text }
//     { type: 'fetch', requestId, url, headers }          a resource the page could not read itself
//     { type: 'content', chunk, isLast, title, url }      the page, in parts of text
//     { type: 'error', message }
//   background -> content
//     { type: 'fetchResponse', requestId, status, url, headerList, chunk, isLast, error }
//                                                         the bytes in parts of base64
export const CONTENT_CHUNK_CHAR = 4 * 1024 * 1024
// base64 text of 3 MiB of bytes
export const FETCH_CHUNK_BYTE = 3 * 1024 * 1024

export interface FetchResponseMessage {
  type: 'fetchResponse'
  requestId: number
  status: number
  url: string
  headerList: Array<[string, string]>
  chunk: string
  isLast: boolean
  error: string
}

export function base64ToBytes(base64: string) {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

export function bytesToBase64(bytes: Uint8Array) {
  let binary = ''
  const step = 0x8000
  for (let index = 0; index < bytes.length; index += step) {
    binary += String.fromCharCode(...bytes.subarray(index, index + step))
  }
  return btoa(binary)
}
