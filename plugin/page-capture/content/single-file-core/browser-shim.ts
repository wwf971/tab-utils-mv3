// The engine (single-file-core) talks to the background part through `browser.runtime` when the
// page it runs in has one: the content of a frame of another site then travels through the
// extension, not through window messages the page itself could read. Firefox gives content
// scripts `browser`; Chrome gives `chrome` alone, so the few calls the engine makes are given here
// in the shape it expects (a listener may answer with a promise).
//
// IMPORTED FIRST by every bundle that holds the engine: the engine reads `globalThis.browser` once,
// when its modules are evaluated.

interface RuntimeLike {
  sendMessage: (message: unknown) => Promise<unknown>
  onMessage: { addListener: (listener: (message: unknown, sender: unknown, sendResponse: (value: unknown) => void) => unknown) => void }
}

const scope = globalThis as unknown as { browser?: unknown, chrome?: { runtime?: RuntimeLike } }
const runtime = scope.chrome?.runtime

if (!scope.browser && runtime?.sendMessage) {
  scope.browser = {
    runtime: {
      sendMessage(message: unknown) {
        const sent = Promise.resolve().then(() => runtime.sendMessage(message))
        // a message nobody answers is not a failure of the page: the engine has its own way then
        sent.catch(() => undefined)
        return sent
      },
      onMessage: {
        addListener(listener: (message: unknown, sender: unknown) => unknown) {
          runtime.onMessage.addListener((message, sender, sendResponse) => {
            let result: unknown
            try {
              result = listener(message, sender)
            } catch {
              return undefined
            }
            if (result && typeof (result as Promise<unknown>).then === 'function') {
              (result as Promise<unknown>).then((value) => sendResponse(value), () => sendResponse(undefined))
              return true
            }
            return undefined
          })
        }
      }
    }
  }
}

export {}
