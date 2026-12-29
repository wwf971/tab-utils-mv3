// How the extension's page is shown: the popup of the toolbar button (fixed 620x580,
// doc/popup_size.md), or the same page opened in a browser tab of its own (?view=page), filling the
// window: there the Remote tab shows this browser's tabs beside the cloud's, as the Bookmarks tab
// shows both sides always.

// what ?view= names: null for the popup, 'page' for the page of its own, any other name for a page
// of a plugin (e.g. 'capture': a capture of the cloud read; doc/plugin.md)
export const viewName = new URLSearchParams(window.location.search).get('view')
export const isPageView = viewName === 'page'
export const isPluginView = viewName !== null && viewName !== 'page'

// the page opened in a tab of its own (the popup closes itself after)
export async function pageViewOpen() {
  await chrome.tabs.create({ url: chrome.runtime.getURL('popup/build/index.html?view=page') })
  window.close()
}

export function pageViewApply() {
  if (isPageView || isPluginView) {
    document.documentElement.classList.add('view-page')
    document.title = 'Tab Utils'
  }
  if (isPluginView) document.documentElement.classList.add('view-plugin')
}
