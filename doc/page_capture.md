# Page Capture: a page as a single HTML file

This plugin saves a page as it is now into one HTML file, with its pictures, styles, fonts and frames inside. The file is downloaded, kept in the tab cloud, or sent to an address of the reader's own. It is a [plugin](./plugin.md): off until the reader allows it.

**What the reader sees and what the code says.** The reader extracts a page *as Single HTML*, and has *single HTML files*. The code, the apis and this document call such a file a **capture**, and the plugin `page-capture`. No text of the extension says *capture* for it.

The capturing itself is done by the engine of [SingleFile](https://github.com/gildas-lormeau/SingleFile). How that engine is used, and how it is updated: [The capture engines](./page_capture_engine.md).

## Core concepts

- A **capture** is a page as it was at one time: its address, its title, when it was captured (with the zone, like `2026-12-24 23:30 +09`), and the page itself as one file. Nothing else is needed to read it.
- An **engine** turns the page of a browser tab into that file.
- A **destination** is where a capture is sent once it is made.
- A **job** is everything asked for one tab: its page captured, the capture sent to each destination asked, and the tab closed when that was asked and all of it is done.

The word *snapshot* is not used here: in this extension a snapshot is a checkpoint of all windows and tabs ([Snapshots](./snapshot.md)). A capture is of one page.

The three pieces know nothing of each other. A job hands the tab to the engine the reader chose, and the capture to every destination asked:

```text
a tab of the browser
  -> the page made whole  (a long list the page draws only a part of: read to its end first)
  -> an engine            (the bundled SingleFile engine | the installed SingleFile extension)
  -> a capture            url, title, time with zone, the page as one file, its size and sha-256
  -> each destination     (Download | Tab cloud | an endpoint of the reader's own, any number)
```

A new engine or a new kind of destination is one file added to a list. Nothing else changes.

## Where things run

```text
the popup (Extract tab)                        shows, asks, never captures
  | a call: { action: 'pluginCall', pluginId: 'page-capture', method, params }
  v
the background part                            plugin/page-capture/background/
  CaptureJobRunner       the jobs, one after another
  PageWhole              asks the page to hold itself whole while the engine reads it
  engine/                gives the page the engine, takes the file back
  destination/           sends the capture
  | the engine's bundles, given to a page only when it is captured
  v
the page                                       plugin/page-capture/content/
  page-whole/            makes a page whole; knows no engine
  single-file-core/      the bundled engine
```

Jobs run in the background, so a capture goes on when the popup is closed. This matters: a page takes seconds to capture, and several tabs take minutes. The popup is told of every change by a notice and reads the job list again.

The tab cloud is asked from two places, each for what it does:

- the background part **sends** a capture there (`popup/src/remote/CloudSession.ts`: the cloud as a context without a page asks it);
- the popup **manages** the captures kept there (the Remote store of the popup).

Both use the sign-in the reader made on the Common tab. It is kept once, in extension storage (`RemoteSessionStorage.ts`).

## A page that draws only a part of itself

Chat sites and long feeds keep only the part of a long list that is on the screen in the page. What is scrolled away is taken out of it, and empty room is kept in its place. An engine saves what is in the page, so the file holds a fraction: of a ChatGPT chat of 80 turns, 3.

**No option of SingleFile helps.** Its *deferred content* step tells the page that the window is as tall as the document, and sends it a scroll event. It never scrolls. A list that follows a box of its own inside the page (ChatGPT's does) reads the height and the scroll place of that box, which stay as they are. Every option of the engine that sounds like it could help was tried on such a page: the file was the same.

So the plugin has a step of its own **before the engine**, the same for each engine (`content/page-whole/`, started by `background/PageWhole.ts`):

```text
is all of the page there?            the box that scrolls is looked at, nothing is scrolled:
  |                                  a long stretch of it that holds nothing means no
  | yes -> the page is left alone
  v no
scrolled from its start to its end   as a reader would, 3/4 of the screen at a time; older parts a
  |                                  site gives only near the start are waited for
  |                                  each part is copied while it is there, once it stays the same
  v
the whole list stands in the page    a list made of the copies, beside the page's own list, which is
  |                                  hidden and left out of the file
  v
the engine captures the page
  v
the page is given back as it was     the copies taken out, the reader where they were
```

- **Nothing of a site is named.** The list is the element that loses the most when the box goes from its start to its end. A part is known by an attribute that names it (`data-turn-key`, `data-index`, `aria-posinset`), else by the element itself.
- **A copy holds what a copy of the markup lacks**: shadow roots (the closed ones too: ChatGPT draws answers in them), the sheets a script gave them, canvases, typed text, pictures that live only in the page.
- **The tab is shown while it is read.** A page draws nothing while its tab is not the one shown. The tab shown before is shown again after, unless the reader went elsewhere.
- **What may be missing is said.** The job says how many parts were read. It says *Not whole* when a part was not drawn in time, or when the list went on after three minutes (a feed without an end): what was read until then is in the file.
- It never fails a capture. A page that cannot be made whole is captured as it is, and that is said.

It takes about a fifth of a second for each step: a chat of 60,000 pixels, some twenty seconds. The option *Read long lists to their end* turns it off.

## A capture and the tabs of the cloud

A capture of the cloud stands on its own. It **may** be a capture of one tab of the cloud:

```text
a tab of the cloud  1 ---- 0..n  captures       a tab has any number of captures
a capture           0..1 --- 1   tab            a capture is of one tab, or of none
```

- The link is kept on the capture (`tabId`). A tab row holds nothing about captures.
- A tab removed for good leaves its captures. They are then captures of no tab, each still the page with its address, its title and its time.
- A capture is given to another tab, or taken from its tab, when the reader asks.
- A capture is removed only when the reader asks. Nothing is removed to make room: when the cloud is full, a new capture is refused.

The rows and the apis: [What the cloud keeps](./tab-cloud-data.md#captures).

## Destinations

| destination | what it does | configured by |
| --- | --- | --- |
| Download | the page as a file of the browser's download folder | the name of the file (a template), a folder inside the download folder, whether to ask where each time |
| Tab cloud | a capture of the cloud, of a tab of it or on its own | the account on the Common tab |
| an endpoint | one http request carrying the page, to an address of the reader's own | everything below |

Download and Tab cloud are built in. Endpoints are added by the reader, any number of them. A capture goes to every destination checked when it is made. The ones marked **by default** are what a capture started from the page menu or the shortcut goes to.

### An endpoint

An endpoint is configuration, not code:

| setting | meaning |
| --- | --- |
| address, method | where the request goes (POST or PUT). The address may hold words of the capture |
| sent as | **a file of a form**: a form with the fields, then the page as a file under the file field. **The body**: the page is the body. **A text in JSON**: a mapping of the fields, the page as a text under the page key |
| fields | a row each: the name of a field and its value. Values may hold words |
| headers | a row each, e.g. `Authorization` with `Bearer ...` |
| gzip | the page is sent as its gzip (in JSON: as base64 of it) |
| done when | a path into the JSON the endpoint answers that must hold a true value, e.g. `is_success`. Empty: any 2xx answer is a success |
| page is at | where the page is seen afterwards. It may hold words, and `{response.path}` for a value of the JSON answered. Shown as a link on the job |

The words, filled from the capture:

| word | value | word | value |
| --- | --- | --- | --- |
| `{url}` | the address of the page | `{host}` | its host |
| `{title}` | its title | `{fileName}` | the name of its file |
| `{time}` | `2026-12-24T23:30:05+09:00` | `{timeMs}` | `1798122605000` |
| `{date}` `{clock}` | `2026-12-24` `23.30.05` | `{zone}` | `+09` |
| `{zoneMin}` `{zoneHour}` | `540` `9` | `{sizeByte}` `{sha256}` | of the page |
| `{engine}` | what captured it | `{tabId}` | the tab of the cloud it is of |

A word that is not known stays as it is written. In an address a value is written as an address takes it.

Example, a file service that takes a form and answers the id of the file:

```text
address       https://files.example.com/file/upload_file
sent as       a file of a form, file field "file_bytes"
fields        file_name    {fileName}
              time_zone    {zoneHour}
              url          {url}
              title        {title}
done when     is_success
page is at    https://files.example.com/file/{response.data.file_id}
```

**Try** in the endpoint dialog sends a test page of a few lines to the endpoint as it is typed, without saving it, and shows what the endpoint answered.

What is typed into the headers (a token) is kept in extension storage of this browser as it is typed, like the sign-in of the tab cloud.

Fields, headers and the engine's own options are edited by rows, a cell at a time (the popup's key/value editor), never typed as source: a row that cannot be kept is refused with the reason, and the list stays as it was.

## Jobs

```text
waiting -> capturing -> sending -> done
                                -> failed     what failed is said; the tab is never closed then
```

- Jobs run one after another. A capture is heavy for the page and for the browser.
- A tab is closed only when everything asked for it is done.
- A job that failed is tried again as it is. What was already sent is not sent twice, and the page captured is held a while so it is not captured twice either.
- The list (without the pages) is kept for the browser session. A job caught in the middle when the browser stopped the background is said to have been interrupted.
- Jobs started together that make tabs of the cloud go into the same new window of the cloud.

## In the popup

Its parts stand in the **Extract** tab, which it shares with [Page Extract](./page_extract.md) (as Markdown):

| mode | what it is for |
| --- | --- |
| Extract | the tab the reader came from, or the tabs selected in the Search tab; *As Single HTML*: the destinations, for the Tab cloud whether the file is kept on its own or with a tab chosen, the button; under the part of Page Extract, the jobs of this browser session |
| Single HTML Files | the captures the cloud keeps: read, downloaded, given to a tab, taken from its tab, removed: by the buttons over the table, or by a right click on a row (which also opens the original page and copies its address). A text shows the ones whose title or address holds it |
| Destinations | the destinations, the endpoints added, changed, tried, removed |
| Options | the engine, whether long lists are read to their end, what the engine is told; how a downloaded capture is named |

Elsewhere:

- **The upload panel** (Search tab) has the option *Also extract each page as a single HTML file*. With it, each tab asked to be uploaded becomes a job: a tab of the cloud is made for it, its page is captured as a capture of that tab, and the browser tab is closed once both are done (when closing was asked). This is the usual way to put a tab away with a copy of its page.
- **The Remote tab** says *HTML* on a tab that has captures (*HTML ×2*), and its menu leads to them.
- **A capture is read** in a page of its own (`popup/build/index.html?view=capture&captureId=...`): what it is at the top, the page below. The page is shown in a frame that runs nothing of it and gives it no way to the extension, whatever it holds.
- **The menu of a page** (*Extract as Single HTML*) and the command `page_capture` (no key by default: `chrome://extensions/shortcuts`) capture the current page and send it to the default destinations.

## What the browser is asked for

Turning the plugin on asks for three things, given back when it is turned off:

| asked | for |
| --- | --- |
| run a script in a page (`scripting`) | a page is given the engine when it is captured |
| every site (`<all_urls>`) | the page captured may be of any site, and so may be what it shows: a picture of another site is read by the background part when the page's own script is refused it |
| downloads | the file saved |

No page is touched until it is captured. The option *Hook every page as it loads* changes that on purpose: see [The capture engines](./page_capture_engine.md#what-a-page-is-given).

In Firefox the plugin also declares that it may send the content of pages away (`websiteContent`, an optional data permission), asked with the others.

## Tests

```sh
pnpm test                  # the parts that need no browser: the words, the config, the request of an endpoint, the plugin host
pnpm test:capture          # a real browser: a page of two sites captured by the bundled engine and read back
pnpm test:whole            # a real browser: pages that draw a part of a long list, captured whole
pnpm test:capture-popup    # a real browser and the tab cloud of this machine: the flows of the popup
cd backend_aws && python3 test.py capture     # the captures of the cloud
```

The browser tests are in `plugin/page-capture/test-browser/`. They load `.extension-build/chrome-test`, a package with the permissions granted from the start. They need `playwright` where they run; the popup test also needs what `backend_aws` needs.

## Known limits

- A resource that a site serves only to its own pages (it checks where the request comes from) can be missing from a capture, when the page's own script was refused it too.
- A capture is one job at a time, in the order asked.
- A long list is made whole when it is in the page itself: not one inside a frame, or inside a shadow root. One list of a page is, the largest that draws a part of itself.
- A list that uses the same elements again for other parts, and names them by nothing, may be read in the wrong order.
- A window that is minimized or wholly covered counts as not shown: its long lists are not read, and that is said.
- Firefox: the code follows what Firefox 128 and later offer, but the plugin has been run in Chromium only.
