# Bookmarks

The Bookmarks tab shows **this browser's bookmarks** beside the **bookmark trees of the cloud** ([The tab cloud](./tab-cloud.md)), and moves things from one to the other.

```text
[Copy to Cloud →] [Move to Cloud →] [← Copy to Browser] [← Move to Browser]
[search words                   ×]  [This browser | Both | Cloud]
what was done, or what to do next
This browser                          Cloud  [tree ▾] [New Tree]
[New Folder] [Rename] [Remove] [⟳]    [New Folder] [Rename] [Remove] [⟳]
 ▾ This browser's bookmarks             ▾ Laptop bookmarks          (the tree itself)
   ▾ Bookmarks bar                        ▸ Bookmarks bar
     ▸ Dev links                          ▸ Other bookmarks
       News
```

## From one side to the other

Select what goes on one side, and the folder it goes into on the other, then copy or move. What goes is one bookmark, one folder with everything in it, or the whole of this browser's bookmarks (its top line). A dialog says what goes where, and how many things, before anything is done.

- **Into the cloud**: the folder selected in the cloud tree, the folder of the bookmark selected there, or (nothing selected) the top of the tree. A whole browser goes as its top folders (the bookmarks bar, other bookmarks, ...). Things go in parts of 500, each part naming the folders an earlier part made, so a large tree goes whole.
- **Into this browser**: a folder of this browser must be selected (a browser makes things only inside its own folders). Separators are left out where the browser cannot make them.
- **Move** is a copy, then the source removed once all of it arrived. A copy stopped half way leaves the half that arrived, and the source as it was: nothing is lost. Moving a whole browser empties its top folders; the folders themselves stay.

## Searching

The search line finds bookmarks by any part of their title or address, and folders by their title, whatever the case or width (as the cloud's index reads them: `ＰＹＴＨＯＮ` is found by `python`). Where it looks is chosen beside it: **This browser**, **Both**, or **Cloud**; the choice is kept.

- A side searched shows what it found and the folders above it, those folders open; what was found is marked. Its line under the tools says how many were found. A side not searched shows its whole tree.
- The cloud side searches the tree it shows. Its other trees are asked of the cloud's index: those holding something found are named under the line ("Also found in Work · 3"), and a click shows that tree, searched. While search is off in the cloud (the account has no index yet), only the tree shown is searched, and the line says so.
- What is found is selected, copied and moved as any other thing. Esc or the cross clears the search.

## Inside one side

- A folder is made in the folder selected (or the folder of the bookmark selected). A name left empty is "New folder".
- Rename changes a title, and the address of a bookmark. The top line of a cloud tree is the tree: Rename and Remove act on the tree. A browser's top folders are its own: they are neither renamed nor removed.
- Remove takes a folder with what it holds, after a confirm. Bookmarks have no trash, in the cloud as in a browser.
- In the cloud tree, things are dragged into another place.
- A double click opens a bookmark in a new tab.

## Code

`popup/src/bookmark/`: `BookmarkStore.ts` (both sides read as flat maps the kit's `TreeView` draws; the transfers), `BookmarkPanel.tsx` (the two sides, the dialogs). The cloud is asked through `RemoteStore.api()` (apis `treeList`, `nodeList`, `nodeImport`, `nodeMove`, `nodeRemove`, ...: [What the cloud keeps](./tab-cloud-data.md#the-apis)). The browser's side needs the permission `bookmarks`.
