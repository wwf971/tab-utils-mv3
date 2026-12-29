// A tab that sleeps (discarded) or is still loading has no page to read yet: waited for.
const tabLoadTimeoutMs = 60 * 1000

export async function tabReady(tabId: number) {
  let tab = await chrome.tabs.get(tabId)
  if (tab.discarded) {
    await chrome.tabs.reload(tabId)
    tab = await chrome.tabs.get(tabId)
  }
  const timeEnd = Date.now() + tabLoadTimeoutMs
  while (tab.status !== 'complete' && Date.now() < timeEnd) {
    await new Promise((resolve) => setTimeout(resolve, 300))
    tab = await chrome.tabs.get(tabId)
  }
  return tab
}
