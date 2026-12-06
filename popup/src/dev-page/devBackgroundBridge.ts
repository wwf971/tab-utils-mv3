// Sends the Duplicates tab's messages to the real background module
// (background/tab-duplicate.js, imported by main.tsx before this file), the
// way the extension's background answers them. Other messages go to the mock.

type Message = { action?: unknown }
type SendMessage = (message: Message, callback?: (response: unknown) => void) => Promise<unknown>

const globalRecord = globalThis as unknown as {
  chrome: { runtime: { sendMessage: SendMessage } }
  TabSnapshot: { runTabDuplicateCommand: (message: Message) => Promise<unknown> }
}
const sendMessageMock = globalRecord.chrome.runtime.sendMessage.bind(globalRecord.chrome.runtime)

globalRecord.chrome.runtime.sendMessage = (message, callback) => {
  if (!String(message?.action ?? '').startsWith('tabDuplicate')) {
    return sendMessageMock(message, callback)
  }
  const response = globalRecord.TabSnapshot.runTabDuplicateCommand(message).catch((error) => ({
    success: false,
    error: error instanceof Error ? error.message : String(error)
  }))
  void response.then((value) => callback?.(value))
  return response
}
