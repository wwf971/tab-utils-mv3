# What the cloud keeps

The rows of the tab cloud, the rules they keep, and the apis of the template `tab-utils`. The code: `backend_aws/backend/` (`tab_cloud.py` is the logic, START READING THERE; `tab_cloud_service.py` declares the apis; `tab_cloud_row.py` the rows). The overview: [The tab cloud](./tab-cloud.md).

## The things

| thing | what it holds | its order |
| --- | --- | --- |
| window | a title, the groups of its tabs (`groupList`: title, color, folded), when it was made, changed, trashed | a rank among the windows |
| tab | its window, address, title, icon address, pinned, group, tags, a note, when made, changed, trashed | a rank among the tabs of its window |
| tag | a name (its own among the tags, whatever its case), a color | by name |
| bookmark tree | a name, its root folder, how many folders and bookmarks it holds | a rank among the trees |
| node of a tree | a folder, a bookmark (with its address) or a separator; its parent folder; when it was added | a rank among what its folder holds |
| snapshot | when and where it was taken (time, zone, device, browser), how many windows and tabs, its size, pinned, a label | by the time it was taken, the latest first |
| capture | a page as it was at one time: its address, its title, when it was captured (time, zone), the size and the sha-256 of the page, what captured it, a note; the tab of the cloud it is a capture of, or none | by the time it was captured, the latest first |

**Ids** are made by the cloud (random, 0-9 a-z); a snapshot's id holds the time it was kept. A time is kept in ms and shown with its zone.

**The order** is a rank kept on each thing (text ranks, the rule of react-comp-misc's `rank.js`): what is made is ranked where it is put, what is moved gets a rank between its new neighbours, nothing else is written.

**The trash** holds windows and tabs. A window trashed takes its tabs with it; each keeps its own state, so restoring the window brings back the tabs that were in it. A tab trashed alone stays in its window, out of sight. Restoring a tab of a window in the trash brings the window back too, unless the tab is restored into another window. Only what is in the trash is removed for good. Bookmarks have no trash, as a browser has none: a removed folder goes with what it holds.

**Captures**: see [Captures](#captures) below.

**Targets, recipes, extracts**: see [Page extraction](#page-extraction) below.

**Snapshots** are kept as the gzip of their json, the same json the extension keeps (`doc/snapshot.md#snapshot-data`). The cloud keeps a number of them (`snapshot_keep_count` of the config); when one more is kept, the oldest not pinned goes. An upload never ended is forgotten after six hours.

## The rows

One table, `pk` + `sk`:

```text
c#{cloud}        the cloud of one account (its id: the service id of its instance)
  cloud            when it was made, whose it is
  w#{window}       a window
  t#{tab}          a tab (its window is a field: moving it writes one row)
  g#{tag}          a tag
  b#{tree}         a bookmark tree: its name, rank, root folder, node count
  s#{snapshot}     a snapshot: what it is of; its bytes at snapshot/{cloud}/{snapshot}.json.gz in the bucket
  p#{capture}      a capture of a page: what it is, the tab it is of (tabId, '' for none); its bytes at
                   capture/{cloud}/{capture}.gz in the bucket
  x#{target}       a target of page extraction: its name, what it is, the addresses its pages have
  r#{recipe}       a recipe: its target, what it says (a json text), its version, the history of its state,
                   its latest runs
  e#{extract}      an extract: the capture and the recipe it names ('' for none), whether its check passed;
                   what it holds at extract/{cloud}/{extract}.json.gz in the bucket
n#{tree}         the nodes of one tree
  n#{node}         a folder, a bookmark or a separator: parent, rank, title, address
```

Every row that is searched carries `revision`, raised by each write of it: the version of its document in the index, so a late write never undoes a newer one.

## Captures

A capture is a page as it was at one time. It is made by the extension ([Page Capture](./page_capture.md)); the cloud keeps it and knows nothing of how it was made.

- **It stands on its own.** Its row holds the address, the title and the time of the page (`timeCaptureMs` and `zoneMin`, so the time is shown with its zone), and its bytes are the page as one file. Nothing else is needed to read it.
- **It may be a capture of one tab.** `tabId` names a tab of the cloud, or is empty. A tab has any number of captures; the tab's row holds nothing about them.
- **The tab does not keep it.** A tab removed for good (`remove`) leaves its captures: their `tabId` is emptied, and `remove` answers how many (`captureDetachedCount`). A tab in the trash keeps its captures, which say so (`tab.isTrashed`).
- **It is given to another tab, or to none**, by `captureAttach`.
- **It goes only when it is removed.** Nothing is removed to make room: a cloud that holds `captureCountMax` captures refuses the next one.

The bytes are the gzip of the page (`contentType` says what the page is: `text/html`). They go up and come down by signed addresses of the bucket, like snapshots: `captureUploadStart` answers an address to put them to, `captureUploadEnd` keeps the capture once they are there, `captureGet` answers an address to read them from. An upload never ended is forgotten after six hours.

A capture answered carries `tab`: `{ tabId, title, url, windowId, isTrashed }` of the tab it is of, or null.

## Page extraction

The content found on a captured page, and how it is found. What it is for and how a client uses it: [Page extraction](../extract/doc/README.md). The cloud keeps three things for it (`tab_cloud_extract.py`) and runs nothing: a recipe is data, read by the extraction code of a client.

- **A target** is a kind of page (the chats of one site): a name of its own among the targets, a description, the addresses its pages have (`urlPatternList`, texts with `*` that a client matches). Removed, it takes its recipes.
- **A recipe** is always under a target. It keeps what it says (`content`, a json object no larger than `recipeSizeMax`), a `version` raised by every change of `content`, the page it was written for, who wrote it (`by`: `assistant` or `person`) and when (with the zone).
- **Its state is a history** (`stateList`): `draft` or `proven`, each change with when, by whom, of which version, on which capture. A recipe starts as a draft.
- **Proven by a run alone.** A client tells a run (`recipeRunKeep`: the version run, the capture, whether its check passed); the recipe keeps its latest 20. `recipeStateSet` to `proven` is refused unless the latest run told is of the version the recipe has now and passed (`-8`: `notRun`, `runStale`, `runFailed`).
- **A proven recipe is not changed** (`recipeSet` with another `content`: `-8` `proven`). It is set back to draft first, or another recipe is made beside it.
- **An extract** is what was found on a capture: a json (`{ kind: chat, title, url, timeMs, messageList: [{ role, format, text, model, timeMs }] }`, no larger than `extractSizeMax`) kept as gzip in the bucket. It names the capture it is of and the recipe that found it, or none of either (an assistant or a person wrote it).
- **An extract stands on its own.** A capture, a recipe or a target removed leaves the extracts; they then answer `capture: null` or `recipe: null`.

## The index

One index per cloud, `tab_{cloud}`, at the index space of the account (the infra service `text-index`, its consumer contract `@aws_oa/_doc_page_index/index_contract.md`). A document per window, tab, tag, tree and node: `{ kind, containerId (the window of a tab, the tree of a node), isTrashed, title, url }`, of id `{kind}:{id}`.

The rows are the truth. After a write the documents of what changed are written or removed, not waited for; a write never fails because the index is away. `indexSync` makes the index again from the rows (after the index space was made, or was away for long). A search reads every hit back from the rows: what was removed since is left out, what is answered is the row as it is now.

## The apis

Every api is asked through the backend service subsystem: `POST /api/call { target: { templateName: "tab-utils" }, api, params }`, answered `{ code, message, data }`. The parameters and what each answers are declared in `tab_cloud_service.py` (and answered by `GET /template/openrpc?templateName=tab-utils`).

| group | apis |
| --- | --- |
| the cloud | `cloudGet`: what it holds, counted, and its limits |
| windows | `windowList`, `windowCreate` (with its tabs and their groups, at an index), `windowSet` (title), `windowMove` |
| tabs | `tabList` (of a window, or every window; of a tag; a page at a time), `tabCreate` (into a window at an index), `tabSet` (title, address, note), `tabTag` (tags given and taken), `tabMove` (into a window at an index) |
| the trash | `trash`, `trashList` (`isWindowTabIncluded`: the tabs of the windows in it), `restore` (`windowIdTo`), `remove` |
| tags | `tagList`, `tagCreate`, `tagSet`, `tagRemove` (taken from every tab) |
| trees | `treeList`, `treeCreate`, `treeSet`, `treeMove`, `treeRemove` (a job) |
| nodes | `nodeList` (a tree, or the subtree of a node, in the order a tree is read, a page at a time), `nodeCreate`, `nodeSet`, `nodeMove` (into a folder at an index; into another tree), `nodeRemove`, `nodeImport` (below) |
| snapshots | `snapshotList`, `snapshotUploadStart` (a signed address the gzip is put to), `snapshotUploadEnd` (kept once it is there), `snapshotGet` (a signed address it is read from), `snapshotContentGet` (its json, for one small enough), `snapshotSet` (label, pinned), `snapshotRemove` |
| captures | `captureList` (every capture, those of one tab, or those of no tab; a page at a time), `captureUploadStart` (the page's address, title, time and zone, the tab it is of; a signed address the gzip is put to), `captureUploadEnd` (kept once it is there), `captureGet` (a signed address it is read from), `captureSet` (title, note), `captureAttach` (given to a tab, or to none), `captureRemove` |
| targets | `targetList` (each with how many recipes it holds, and how many are proven), `targetCreate`, `targetSet`, `targetRemove` (with its recipes) |
| recipes | `recipeList` (of a target, or all; without what they say), `recipeGet` (with `content`), `recipeCreate` (a draft under a target), `recipeSet` (name, description, page, target; `content`: a version more), `recipeRunKeep` (a run told), `recipeStateSet` (`proven` \| `draft`), `recipeRemove` |
| extracts | `extractList` (all, or those of one capture; a page at a time), `extractKeep` (what was found, the capture and the recipe it is of), `extractGet` (with what it holds), `extractSet` (title, note), `extractRemove` |
| search | `search` (`query`, `kindList`, `isTrashIncluded`, `limit`, `offset`), `indexSync` (a job) |

**Importing bookmarks** (`nodeImport`): a part of a browser's bookmarks goes in parts of what one call takes (500). Each item is `{ key, kind, title, url?, timeAddMs? }` and says where it goes by one of: `parentKey` (an item before it in the same call), `parentId` (a folder made by an earlier part: at the end of what it holds), or neither (the folder `parentId` of the call, at `index`, in the order given). The answer names the id each key was given, which the next part uses.

**Codes**: `-1` a bad request, `-3` not found, `-4` not now (`infraUnavailable`: the account has no index space; search alone), `-8` refused with a reason (`windowTrashed`, `tabTrashed`, `notTrashed`, `nameTaken`, `notFolder`, `intoItself`, `root`, `notUploaded`), `-10` a limit (`data.limit` names it).

## Limits

What one cloud keeps and one call carries is in `backend_aws/config.yaml` (`limit`): windows, tabs (the trash counts), tags, trees, the nodes of a tree, what one call makes or moves (500), the size of a snapshot, how many snapshots are kept, how many captures are kept and the size of one, how many targets, recipes and extracts are kept and the size of a recipe and of an extract.
