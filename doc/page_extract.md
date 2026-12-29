# Page Extract

Page Extract is a plugin of the extension ([Plugins](./plugin.md)). It turns the page of a tab into its content: a chat of a chat site as Markdown or MDX.

What a recipe is, how a run is checked, the workbench and the assistant are said in [Page extraction](../extract/doc/README.md). This document says how the extension uses them.

The plugin is on from the start: it asks the browser for nothing. Its part stands in the tab **Extract** of the popup (*As Markdown*), which it shares with [Page Capture](./page_capture.md) (*As Single HTML*). Until the reader allowed Page Capture, the tab asks for it with one button, *Allow Extracting Pages…*: the browser then asks once.

The reader sees *single HTML files*, *extract tasks* and *results*. The code and the cloud call them captures, targets and extracts.

## What the reader does

```text
on any tab
  -> the popup, tab Extract: Extract as Markdown         (or the menu of the page, or its shortcut)
  -> a page of the extension opens beside the tab
       the tab is captured as one file                  (Page Capture, the engine of SingleFile)
       the capture is kept in the tab cloud
       the recipes of its extract task are run on it    (the proven ones first, until one passes)
       what was found is shown: the check, the messages, the chat as a file;
       the page as it was seen; its HTML to copy or download
  -> Keep the result, Download, Copy
  -> when no recipe passes: the assistant, in the same page
```

Nothing is downloaded or uploaded by hand. The popup may close: the work is the page's.

Another tab is extracted from that page (*Single HTML*, *Extract a tab…*): the open tabs are listed, one is chosen, its button captures it.

A kind of page the workbench knows from the start (ChatGPT) has a **starter recipe**: on the first page of such a site one press adds its extract task and recipe to the cloud and runs it.

## The parts

```text
plugin/page-extract/
  background/index.ts     registers the plugin; opens its page; asks the tab cloud for that page
  popup/                  the tab Extract of the popup: the tab the reader came from, one press
  page/                   the doc page of react-doc the plugin shows: the workbench, and nothing else
  page-space.mjs          made the object of that page (once; what it wrote is in git)
  build.mjs               build/background.js, and build/page/ (the page built with react-doc)
  test-browser/           the plugin in a real browser

extract/                  the workbench, its assistant, and the code that reads a page (a react-doc package)
```

**The page is the same workbench the web shows.** `page/` is a doc page naming the package `tab-utils-extract`; `build.mjs` builds it into static files with react-doc, and the extension opens them as its own page (`plugin/page-extract/build/page/index.html?portal=extract`). So the workbench and the assistant are written once.

**The portal tells where it runs.** In a page of an extension it takes its host from `extract/comp-mdx/host/extension-host.js` in place of a doc page's service layer:

| what | in the extension |
| --- | --- |
| the tab cloud | asked through the background part (`cloudApi`), with the sign-in the popup made. The page keeps no session |
| a tab captured | asked of the plugin Page Capture (`captureStart` to the tab cloud, `jobWait`) |
| the open tabs | `chrome.tabs` |
| the assistant | asks a model from the page, with a key of the reader's own; its conversations are kept in the browser |

The conversation service of the web is not used in the extension: its code is loaded from the site, which a page of an extension may not do.

## What it needs

- **Page Capture on.** It captures the page. The tab Extract asks the reader to allow it while it is off.
- **The tab cloud signed in** (Common tab). Captures, recipes and results are kept there. The page says so, with a button that opens the popup.
- **No permission of its own.** The page is read from its capture, with what Page Capture was granted.

## The calls

An extension page asks the background part through the plugin host (`{ action: 'pluginCall', pluginId: 'page-extract', method, params }`):

| method | answer |
| --- | --- |
| `cloudState` | `{ isReady, reason, userName, endpointUrl, message }`; `reason`: `signedOut`, `down` |
| `cloudApi` `{ api, params }` | what the api of the tab cloud answers |
| `pageOpen` `{ tabId? }` or `{ at? }` | the page opened in a browser tab: on that tab (the place `tab:{id}`), or at a place of the workbench |

The cloud of the account is found once and kept while the sign-in stays the same; a sign-out or another address in the popup is followed.

## Building

```sh
pnpm plugin:install     # once: the build tools of the plugins, and what the tests of extract/ need
pnpm build:plugin       # plugin/*/build/
```

The page is built with react-doc, which this repository does not hold. It is found by `REACT_DOC_DIR`, else by `tab_utils.react_doc_dir` of `backend_aws/config.0.yaml`. Without it the background part alone is built, and *Extract This Page* says the build holds no page.

`BUILD_EXTRACT_PAGE=false` keeps the page of the build before (building it takes a minute or two).

The page is about 40 MB of static files (11 MB in the archive): react-doc brings the grammars of every language its code blocks color, and they are loaded only when used.

## Tests

```sh
pnpm test:extract       # builds the test package, then drives a real browser against the tab cloud of this machine
```

`plugin/page-extract/test-browser/extract.test.cjs`: the tab Extract there from the start, gone while the plugin is off; Page Capture turned on from the tab Extract; one press on a tab showing a made-up chat page; the page captured by the extension, its recipes run, the passing one shown; kept, proven; the assistant there; another tab extracted from the workbench.

`plugin/page-extract/test-browser/remove.test.cjs`: each kind of thing removed by its bin, by ticks, from its own page, whole; what goes with an extract task.

The host and the flow of a tab are tested without a browser in `extract/comp-mdx/host/extension-host.test.js`.

## Not built

- The workbench beside the page it reads (a side panel of the browser): it opens in a tab of its own.
- Extraction with no page opened (a capture extracted in the background as it is made).
- Firefox was not run.
