# Tab Utils Chrome Extension

A manifest v3 browser extension that integrates several useful tab management utilities that make browsing experience smoother.

Every feature can be turned off either in popup settings panel or by not assigning a hotkey for it.

For the system design and documentation index, see [Tab Utils](./doc/tab-utils-mv3.md).

## Features

- **open new tab next to current tab**.
  - similar to a previous chrome extension has implemented this function which became unavailable since chrome enforced migration from manifest v2 to v3.
  - ![](./asset/open-tabs-next-to-current.png)

- **duplicate current tab**: 
  - similar to [Duplicate Tab Shortcut](https://chromewebstore.google.com/detail/duplicate-tab-shortcut/klehggjefofgiajjfpoebdidnpjmljhb) extension.
  - support using a custom key to duplicate current tab.

- **display tab count**: Shows alternating current window / total tab count as a number on the extension icon (when pinned)
- **duplicate tabs**: Finds open tabs showing the same thing, with key rules that turn a URL into a comparison key (a YouTube or Bilibili link by its video id, an address without its `#part`), and closes the extra tabs of one group or of all groups. Built-in rules can always be restored. See [duplicate tabs](./doc/tab_duplicate.md).
- **live browser state**: Maintains one background model for tab search, selected-tab actions, and local or remote save features. See [live browser state](./doc/browser_state.md).
- **tab cloud**: windows of tabs (with a trash and tags), bookmark trees and snapshots kept in the cloud for the account signed in; the Remote tab, the cloud copy of snapshots, and a console on the web. See [the tab cloud](./doc/tab-cloud.md).
- **bookmarks**: this browser's bookmarks beside the bookmark trees of the cloud; one bookmark, a folder or everything copied or moved from one side to the other. See [bookmarks](./doc/bookmark.md).
- **a page of its own**: the popup opened in a tab, the whole window, this browser and the cloud side by side.
- **plugins**: optional parts turned on or off in the popup (Common, Plugins). A plugin that is off does nothing and asks the browser for nothing. See [plugins](./doc/plugin.md).
- **extract as single HTML** (the plugin page capture): saves a page as it is now into one HTML file with the engine of [SingleFile](https://github.com/gildas-lormeau/SingleFile): downloaded, kept in the tab cloud with a tab or on its own, or sent to an address of your own. A tab is put away in the cloud with its page in one step. See [page capture](./doc/page_capture.md).
- **extract as Markdown** (the plugin page extract): on a tab, one press turns its page into its content, a chat of a chat site as Markdown or MDX. The page is extracted as single HTML first, a recipe finds its content, and an assistant writes or mends a recipe when none fits (with a key of your own). See [page extract](./doc/page_extract.md) and [page extraction](./extract/doc/README.md).
- **Settings Popup**: Click extension icon to configure features
- **browser recovery**: Regularly saves windows and tabs. A selected snapshot can be restored directly, or later events can be replayed to calculate and restore the last known state. See [snapshot recovery](./doc/snapshot_recover.md).

## Test

Launch frontend test server by `pnpm run dev`, which serves a page presenting the ui design of popups/windows/tabs of this extension.

`pnpm test` runs the tests that need no browser. `pnpm test:capture`, `pnpm test:whole` and `pnpm test:capture-popup` drive a real browser through the Page Capture plugin ([page capture](./doc/page_capture.md#tests)); `pnpm test:extract` through the Page Extract plugin ([page extract](./doc/page_extract.md#tests)); `pnpm test:popup` through every tab of the popup ([popup size](./doc/popup_size.md#verification)).

## License of the capture engine

The Page Capture plugin bundles `single-file-core` (GNU AGPL, version 3 or later). A package that holds it holds AGPL code; a package without it is made with `BUILD_CAPTURE_ENGINE_BUNDLED=false`. See [the capture engines](./doc/page_capture_engine.md#license).

## Build

### Build popup pages and generate file for browser to import

```bash
pnpm install
pnpm plugin:install     # the dependencies of the plugins (the capture engine), in their own folders
pnpm build:chrome
pnpm build:firefox
```

`pnpm build:chrome` and `pnpm build:firefox` build the plugins (`plugin/*/build/`), the popup, then the package. A package without a plugin, or without the bundled capture engine: [plugins](./doc/plugin.md#building-and-packaging).

The Firefox build creates `tab-utils.xpi` at the project root. This file is packaged but not Mozilla-signed.

## Build and for Chrome
1. git clone this repo.
1. build the popup (see above)
2. Go to `chrome://extensions/` in chrome browser.
3. Enable "Developer mode"
4. Click "Load unpacked"
5. Select the `tab-utils-mv3` folder

## Installation for Firefox

### Temporary development installation

Open `about:debugging#/runtime/this-firefox`, select Load Temporary Add-on, and choose `tab-utils.xpi` or its manifest.

This installation is intentionally temporary. Firefox unloads it when the browser exits, so it must be loaded again after the next start.

### Permanent installation

Normal Firefox requires Mozilla to sign an extension before `about:addons` can install it permanently. Packaging a directory as an `.xpi` does not sign it.

For private use without a public Add-ons listing:

1. Submit the extension to Mozilla Add-ons for unlisted signing.
2. Download the signed `.xpi`.
3. Open `about:addons`.
4. Use Install Add-on From File and choose the signed `.xpi`.

The signed extension remains installed after Firefox restarts. Keep the Gecko extension ID in `manifest.json` unchanged across versions so updates use the same extension identity.

Firefox Developer Edition and Nightly can be configured to accept an unsigned `.xpi` by setting `xpinstall.signatures.required` to `false` in `about:config`. Normal Firefox enforces signing and should use the Mozilla-signed file.