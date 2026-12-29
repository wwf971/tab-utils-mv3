<!-- The package tab-utils: the web console of the browser extension Tab Utils. One frontend object (a cloud) with one portal (Console) showing what an account keeps at the tab cloud (../../backend_aws/backend/tab_cloud.py): windows of tabs and their trash, tags, bookmark trees, snapshots, and a search over them. The stores, the one api module, the scripts making its pages, the product. -->

# tab-utils: the web console

The browser extension **Tab Utils** keeps things for an account away from the browser, at its **tab cloud**: windows of tabs sent from a browser (and brought back), tags on those tabs, bookmark trees, and snapshots of the whole browser kept as backups. This package is the web page that shows all of it: **one frontend object, a cloud, with one portal, Console**.

The extension's own page (opened as a full tab) shows the browser and the cloud side by side; this console shows the cloud alone, from any browser.

<!--renderComp=DiagramText-->
```text
 the object Cloud (type tab-utils.cloud): keeps nothing itself
   │
   └─ portal Console: everything the cloud of the account signed in keeps
            │
            ▼
   tab-utils-api.js: every api of the service template tab-utils,
   asked through the service layer of the page (the backend service
   subsystem its .doc-page/service.yaml names)
```

- **The page keeps nothing of a cloud.** Every account that opens the page has a cloud of its own at the service (the one instance of the template `tab-utils`, made the first time it is asked for); the object only says which portal there is.
- **Material UI**, from react-comp-misc's kit: the desk (bar, places at the left as a file tree, the place shown), its tables (`DeskTable`, `DataTable`), the trees of bookmarks (`TreeView`), the menus (`PointMenu`), the dialogs (`FormDialog`, `DetailDialog`), the marks of a search (`MarkedText`), the pages of a search (`PagerBar`), View / Edit (`PageModeSwitch` with `editModeListOf`).

## The console

<!--renderComp=DiagramText-->
```text
┌ [switcher] │ Tab Utils  [⌕ Search]  [View | Edit]          [↻] [account] ┐
├ places ─────────┬ the place shown ────────────────────────────────────────┤
│ Overview        │ Windows › Research      (stays while the place scrolls) │
│ ▾ Windows     2 │ Research                   [Rename…] [Put in the trash] │
│     Research  4 │ 4 tabs, 1 group · kept since 2026-12-16 09:00 +09       │
│     Shopping  2 │ ┌ Title ──────────┬ Address ───────┬ Group ┬ Added ───┐ │
│ ▾ Tags        1 │ │ Python 3 docs   │ https://docs.… │ Python│ 09:00 +09│ │
│     Read later  │ └─────────────────┴────────────────┴───────┴──────────┘ │
│ ▾ Bookmarks   2 │                                                         │
│     Laptop    7 │                                                         │
│ Snapshots     1 │                                                         │
│ Trash         1 │                                                         │
└─────────────────┴─────────────────────────────────────────────────────────┘
```

**The left is the same things the places list**, each once and in the same order: the windows and the bookmark trees in the order you gave them, the tags by name. A click enters a place; the place is the address of the portal (`?portal=frontend:{cloud}/console&at=windows/{id}`), so Back and Forward walk it and a place can be linked to.

**A click does what a thing is for.** A tab or a bookmark clicked opens its address in a new tab of the browser (an address a page may not open, like `chrome://settings`, is copied instead, and said so); a window or a tag clicked shows its tabs; a snapshot clicked shows what it holds. What else can be done is in the thing's menu: a right click on it, or its ⋯.

**Nothing changes while View is chosen.** The bar's **View | Edit** is the portal's own edit mode: with View, no button, drag, typed name or menu entry that would change something is there, and the menus hold only what reads (open, copy the address, look inside). With Edit, everything below can be changed. One thing is offered in both: turning search on (it changes none of your tabs or bookmarks).

**Every time shown carries its zone** (`2026-12-16 09:00 +09`): a snapshot's in the zone it was taken in (the zone the extension sent with it), everything else in this browser's.

### Overview

What the cloud holds, as cards (a click opens the place): windows and their tabs, tags, bookmark trees and what they hold, snapshots and their size, what is in the trash. Under them, whether **search** is on; when it is not, why, and the way to turn it on.

### Windows

- **Windows**: every window kept, in your order (how many tabs, its groups, since when it is kept). With Edit, drag a row to put windows in your order, or drag them in the left.
- **A window**: its tabs in their order (title, address, tags, group, when it was added). With Edit: drag tabs into order; drag one onto another window at the left to move it there (it leaves its group behind), or onto Trash; rename the window; and from a tab's menu: edit its title, address and note, its tags, move it to another window, put it in the trash.

The order is the cloud's (a rank kept on each thing): the console sends where a thing goes as its index among the others, and the cloud gives it a rank between its new neighbours. A moved row is shown where it goes at once, then the cloud is read again.

### Trash

Windows put in the trash (each with the tabs it took) and tabs put there alone, the latest first. **Restore** puts a window back with its tabs, a tab back into its window. **Remove for good…** (and **Empty the trash…**) asks first: what is removed cannot come back.

### Tags

The tags by name, how many tabs carry each, when each was made. **New tag…** names one (its grey default name is used when none is typed) and gives it a color; a tag's menu renames, recolors or removes it (it is taken off its tabs; the tabs stay). A tag clicked shows the tabs carrying it, from every window.

### Bookmarks

- **Bookmarks**: every tree at once, as one tree of rows, each bookmark tree a folder at its top. With Edit, **drag a folder or a bookmark into another folder, of the same tree or of another one**, and the trees among themselves.
- **A tree**: that tree alone, with **New folder…**, **New bookmark…**, **Rename…**, **Remove…** (a tree is removed with everything it holds; the console waits while the service does it).

A bookmark clicked opens its address. With Edit, a name is typed in its row (F2, or Rename in its menu), the menu of a folder makes a folder or a bookmark in it, and a right click on the empty room under the rows makes one at the top. Bookmarks have no trash, as a browser has none: removing asks first.

### Snapshots

The backups of the whole browser the extension sent, the latest first: when each was taken (in its own zone), its label, the device and browser it came from, how many windows and tabs, its size. A click shows **what it holds** (its windows and tabs, read only; a tab clicked opens its address). **Download** saves the file the extension sent (the gzip of its json). With Edit: relabel, **pin** (a pinned snapshot is never removed to make room for newer ones), remove.

### Search

Type in the bar: everything but snapshots is found **by any part of its title or address**, char by char (`hon do` finds *Python documentation*, `hub` finds *GitHub*), grouped by kind, the parts that matched marked. **Look among** narrows the kinds; **Also what is in the trash** adds it. A tab or a bookmark found opens by a click; a window, a tag, a tree or a folder is gone to.

Search needs a **search index of the account** (an instance of the service `text-index`). Without one the cloud keeps everything and search says so: **Turn on search** makes the index for the account and fills it with what the cloud keeps (the cloud's `indexSync`), then searches again. When the index is there but does not answer (its engine away), search says so plainly; nothing else is affected. With Edit, the Overview offers **Make the index again** (after the index was lost, or away for long).

## How it is made

| file | what |
| --- | --- |
| `comp-mdx/console/tab-utils-api.js` | **the one place the names of the apis are written**; how the account's cloud is asked (`transportAccountBuild`), its jobs read until done, its index space seen and made |
| `comp-mdx/console/console-format.js` | pure: the place and its address, the rows at the left, the bookmark trees as rows and where a dragged row goes, times with their zone, the columns fitting a table, refusals in plain words |
| `comp-mdx/console/ConsoleStore.js` | the state: what was read, the place, edit mode, the search, a write (refused while View is chosen; the cloud read again after it), the dialog, a drag |
| `comp-mdx/console/ConsoleView.jsx` | the desk: the bar, the places at the left, the overview, the frame of the places |
| `ConsoleWindows.jsx`, `ConsoleBookmarks.jsx`, `ConsoleSnapshots.jsx`, `ConsoleSearch.jsx` | the places |
| `console-menu.js`, `ConsoleDialog.jsx`, `console-parts.jsx` | the menu of each thing (the same wherever it is shown), every form, what the places draw alike |
| `comp-mdx/portal/` | the portal: who is asked, whether the account is served, the portal's Edit |

Tests: `node --test comp-mdx/console/*.test.js` (the api module with a made-up service layer, and the pure module).

## Running it

- **On this machine**: `launch-dev tab-utils-local` (the backend service subsystem in memory with the template registered and an index space, seeded with two windows, a trashed tab, a tag, two bookmark trees and a snapshot; nobody signs in), then `launch-dev tab-utils` (this package as a doc page, port 45262) and open its portal Console (the switcher at the top left). The page names the local backend in `.doc-page/service.yaml`.
- **Against the deployment**: `launch-dev aws-tab-utils` (port 45263): the page the product is made of, with the addresses of the backends read from aws_oa, served while it runs (`script-page/site-dev.mjs`).

<a id="the-product"></a>

## The product

`../../backend_aws/product.yaml` says what the product **Tab Utils** is: the page (`script-page/product-page.mjs` makes it, `tab-utils-page.mjs` is the page), the role an account needs (`product-tab-utils`), the portal it opens (`console` of the object whose id `backend_aws/page-id.yaml` keeps), and its one way in, to sign in. It names no sign-up policy yet: nobody registers there; an account is given the role by whoever runs the deployment. It is made by the deployment service's one tool: `launch-dev product tab-utils make` (then `upgrade` for a new page).
