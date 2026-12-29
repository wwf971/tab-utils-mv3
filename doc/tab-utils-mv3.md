# Tab Utils

Tab Utils is a Chrome and Firefox extension for tab behavior, tab counts, snapshots, and browser recovery.

## Core concepts

- Live browser state is the background's current window, tab, focus, selection, and group model.
- A snapshot is one durable checkpoint created from the current browser-state maintained by this extention.
- An event is one ordered change kept after a snapshot for last-moment recovery.
- A saved tab is a durable user record with its own stable identity. It is not a live tab object or a snapshot.
- A capture is one page as it was at one time, kept as one HTML file. It is not a snapshot: a snapshot is of all windows and tabs, and holds no page.
- A plugin is an optional part of the extension that the reader turns on or off.
- A browser run is one browser lifetime. Browser-provided window, tab, and group IDs are meaningful only inside that run.

The browser itself is the ultimate truth for what is open now. The background context is the single extension-facing source of truth for live state and durable recovery data.

```text
browser tab and window events
  -> one background dispatcher
      -> update live browser state
      -> store reduced recovery events
      -> run tab utilities
  -> background change notice
  -> open frontend panels re-fetch needed data
  -> MobX store updates rendered panels
```

Frontend panels do not listen to browser tab and window events directly. The background context owns event capture and can be started when no frontend panel is open. Keeping capture there avoids duplicated listeners and different behavior between popup, settings, and extension windows.

A background module and its listeners must be registered once. Chrome packages declare only `background.js` as a service worker, which imports the snapshot modules. Firefox packages declare only the ordered background script list. The build removes the other browser's background declaration. Duplicate background contexts would have independent storage queues and could overwrite events recorded during the same burst.


A temporary load in `about:debugging` is not a permanent install. Release Firefox keeps only a Mozilla-signed `.xpi`. For gecko id, required manifest fields, icon rules, and the unlisted signing steps, refer to [Publishing a permanent Firefox add-on](./publish_firefox.md).

A background change notice is an invalidation signal, not the changed data itself. Each open panel debounces notices and re-fetches from the background. This keeps the background as the source of truth and combines event bursts into fewer reads.

Manual refresh is always available. It performs the same full re-fetch and is useful after a frontend was opened late, suspended, or temporarily disconnected.

## Normal workflows

### Current browser data

```text
background starts
  -> register browser listeners
  -> scan current windows and tabs
  -> apply buffered changes
  -> publish live browser state
  -> keep it updated from events
  -> occasionally reconcile with a new scan
```

Search and save utilities read this maintained state. They do not each scan the browser or maintain another event model.

For tracker lifecycle, event sharing, selected tabs, and APIs, refer to `./browser_state.md`.

For result selection, the nearby-tabs context view, and the bring-tabs operation of the popup search panel, refer to `./tab_ops.md`.

For the common window, tab, and group format, refer to `./browser_state_data.md`.

### Duplicate tabs

```text
live browser state
  -> key rules map each tab URL to a comparison key
  -> tabs with the same key form a duplicate group, one tab kept
  -> the Duplicates tab shows every group and closes extra tabs
```

Key rules are data (a URL pattern and a key template), not code, because Manifest V3 forbids running user-written JavaScript. Built-in rules can be edited or deleted and always restored. For rules, the kept tab, the actions and their safety, refer to [Duplicate tabs](./tab_duplicate.md).

### The tab cloud

Windows of tabs (with a trash), tags, bookmark trees, snapshots and captures of pages kept away from the browser, for the account signed in at the deployment's user pool. It is a backend service of the remote backend of react-doc, built in `backend_aws/` and drawn by the console of the product Tab Utils (`package/`). Refer to [The tab cloud](./tab-cloud.md), [What the cloud keeps](./tab-cloud-data.md), [The backend on AWS](./tab-cloud-backend.md).

The Bookmarks tab puts this browser's bookmarks and the cloud's side by side: [Bookmarks](./bookmark.md). **Open in a Tab** shows the popup as a page of its own, the whole window ([Extension popup size](./popup_size.md#the-page-in-a-tab-of-its-own)).

### Plugins

```text
the Plugins group of the Common tab
  -> a plugin turned on: the browser is asked for what the plugin needs
      -> its background part is started, its tab appears in the popup
  -> turned off: it does nothing, and the browser takes back what it had granted
```

A plugin keeps its code, its dependencies and its build in `plugin/{id}/`. The background and the popup know it by a shape alone. Refer to [Plugins](./plugin.md).

### Page capture

```text
a tab of the browser
  -> an engine turns its page into one HTML file        (the engine of SingleFile)
  -> a capture: address, title, time with zone, the file
  -> each destination asked: a download, the tab cloud, an endpoint of the reader's own
```

Page Capture is a plugin. The reader extracts a page *as Single HTML*; the code calls the file a capture. A capture kept in the cloud stands on its own and may be a capture of one tab of the cloud; a tab has any number of them, and they stay when the tab is removed. Uploading a tab with the option *Also extract each page as a single HTML file* makes the tab of the cloud, captures the page as a capture of it, and closes the browser tab. Refer to [Page Capture](./page_capture.md); for how SingleFile is used and updated, [The capture engines](./page_capture_engine.md).

### Page extraction

Page Extract is a plugin. On a tab, *Extract as Markdown* opens a page of the extension beside it: the tab is captured as one file (Page Capture), the recipes of its extract task are run on the capture, and what was found is shown as Markdown or MDX, kept, downloaded. A recipe is data that says where the content of a kind of page stands (for a chat: its messages); it is kept under an extract task in the tab cloud, a draft until a run of it passes its check on a capture. When no recipe fits a page, an assistant in the same page reads the page in parts and writes one, asking a language model with a key of the reader's own. Refer to [Page Extract](./page_extract.md); for recipes, the check, the workbench and the assistant, [Page extraction](../extract/doc/README.md).

### Recovery

A snapshot is a complete checkpoint of windows and tabs. Events record later changes. Recovery can either restore one selected snapshot directly, or replay events after the newest snapshot and restore the calculated state after user confirmation.

For snapshot formats and event storage, refer to `./snapshot.md`.

For recovery modes, replay rules, tab ordering, restoration batching, and Firefox details, refer to `./snapshot_recover.md`.

For the Firefox freeze investigation and the designs that keep background load bounded, refer to [Firefox freeze and crash notes](./update-20260729-tab-utils-firefox-crash.md).

### Firefox Deployment

The manifest `version` must be raised for every Firefox deployment. Firefox caches the parsed manifest keyed by extension ID and version, so installing a new package with an unchanged version keeps the old cached background script list; a script file newly added to that list is then never loaded, and every function it defines is missing at runtime.

If on Firefox the browser gets stuck after a while, consider turning off the tab number display feature. The possible cause: when both the current-window count and the total count are enabled, a background timer keeps running to switch the badge on the extension icon between the two numbers, and each switch re-queries windows and tabs. The timer runs only while both counts are enabled; displaying a single count updates the badge from browser events without any timer.

Only signed extension can be loaded permanently on firefox. Refer to `./publish_firefox.md`.