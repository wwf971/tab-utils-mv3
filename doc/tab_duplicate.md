# Duplicate tabs

The Duplicates tab of the popup finds open tabs that show the same thing, and closes the extra ones.

## Match modes

What makes two tabs duplicates is chosen by the **match mode** (`Same` in the popup):

| Mode | Two tabs are duplicates when | Key |
| --- | --- | --- |
| `url-title` (default) | the URL and the title are both exactly the same | `url-title\n{url}\n{title}` |
| `url` | the URL is exactly the same, the `#part` included | `url\n{url}` |
| `title` | the title is exactly the same; a tab without a title is left out | `title\n{title}` |
| `rules` | the key rules give the same key ([Key rules](#key-rules)) | from the rule |

`url-title` is the default because it is the safest for closing every duplicate in one click: two tabs with the same URL can show different pages (a reloaded feed, a page changed by the script), and two tabs with the same title can be different addresses. A URL has no line break, so the parts of a key cannot run into each other. The simple modes use no rule, not even the skip rule for browser pages.

The mode is a popup setting, `duplicate_match_mode` in `storage.sync`, persisted by the background `updateSettings` action. Changing it clears the kept tabs the user chose and the selection: the keys of another mode name other groups.

## Core model

```text
tab URL and title
  -> the key of the match mode
      -> rules mode: key rules, tried from the top;
         first matching rule: a key, or "skip the tab"
  -> tabs with the same key form one duplicate group
      -> one kept tab, the others are extra tabs
  -> close actions close extra tabs, or tabs the user selected
```

- A **key rule** (rules mode) maps a URL to a comparison key. Two YouTube links with different parameters (`watch?v=ID&t=42s`, `youtu.be/ID`) both get the key `youtube:ID`.
- A **duplicate group** is two or more tabs with the same key.
- The **kept tab** of a group stays open when its group is cleaned. The other tabs of the group are its **extra tabs**, except pinned tabs while pinned tabs are protected.

In the rules mode a **key rule** maps a URL to the key; the rest of this section and [Key rules](#key-rules) are about that mode.

Detection and closing run in the background (`background/tab-duplicate.js`) over the live browser state ([Live browser state](./browser_state.md)). The popup sends the user's intent and renders the answer; it never computes keys or decides which tabs to close.

## Key rules

A rule has a name, an on/off switch, a URL pattern, an action, and a key template:

```json
{
  "ruleId": "k3v9q0x2",
  "builtinId": "bilibili-video",
  "name": "Bilibili video part",
  "isEnabled": true,
  "urlPattern": "^https?://(?:(?:www|m)\\.)?bilibili\\.com/video/(BV\\w+|av\\d+)",
  "ruleAction": "key",
  "keyTemplate": "bilibili:{1}:p{query.p|1}"
}
```

Rules are tried in their order. The first enabled rule that **decides** wins:

- the pattern does not match: the rule does not decide, the next rule is tried
- action `skip`: the tab is left out of detection; later rules are not tried
- action `key`: the template gives the key. A placeholder without a fallback that resolves empty makes the rule not decide, so `youtube:{query.v}` falls through for a YouTube page without `v`

A tab that no rule decides has no key and is never a duplicate. The last built-in rule (`^([^#]+)` → `{1}`, "same address, ignoring the #part") decides for every address, so rules placed below it never apply. A new rule is therefore inserted above the selected rule, or first.

### Key template

| Placeholder | Value |
| --- | --- |
| `{0}` `{1}` … | whole match, numbered capture group |
| `{name}` | named capture group `(?<name>…)` |
| `{href}` `{origin}` `{host}` `{path}` `{search}` `{hash}` | part of the parsed URL; `host` is the hostname, `path` the pathname |
| `{query.v}` | first value of the query parameter `v` |
| `{x\|text}` | `text` when `x` is empty |

`{{` and `}}` write literal braces. The names `href`, `origin`, `host`, `path`, `search` and `hash` are reserved: a named group cannot use them. Patterns are JavaScript regular expressions without flags (case-sensitive), tried on the whole URL string.

Validation happens on save and in the editor: the pattern must compile, every placeholder must exist (a group number not larger than the pattern's group count, a named group of the pattern, a URL part or `query.name`), and a `key` rule needs a non-empty template. An error names the field it belongs to.

### Why not JavaScript functions

A key rule acts like a function from URL to key, but it is data. Manifest V3 extension pages and the background forbid `eval` and `new Function` in Chrome and Firefox, and Firefox has no sandbox pages, so user-written JavaScript cannot run there. A rule is also safe to run in the background on every check: it cannot loop. `ruleAction` leaves room for another kind of rule later.

### Built-in rules

`background/tab-duplicate.js` ships these rules, in this default order: YouTube video, Bilibili video part (`p` parameter kept: parts are different videos), X (Twitter) post, Amazon product, arXiv paper (abstract, PDF and versions), Wikipedia article (desktop and mobile), browser and extension pages (`skip`, off by default), same address ignoring the `#part`.

A stored copy of a built-in rule carries its `builtinId`. It can be edited, switched off, moved or deleted like any rule:

- **Restore Built-in Rules** puts back every deleted built-in rule at its default place (before the next built-in rule of the default order that the list holds) and resets every changed one (definition or on/off) to its shipped definition, in its current place. Custom rules are kept.
- **Restore Original** in the editor puts the shipped definition of one built-in rule back into the form.

### Storage

The rule list is stored in `storage.local` under `tabDuplicateRulesV1`:

```json
{ "schemaVersion": 1, "rules": [], "builtinIdsSeen": [] }
```

The first read stores the default list, so rule IDs stay the same across background restarts. `builtinIdsSeen` lists the built-in rules the stored list has already been given: a built-in rule added by a later version is inserted once at its default place, while one the user deleted stays deleted. A stored rule that no longer compiles takes no part in detection; the editor shows its error.

Rule IDs are random strings of `0-9a-z`.

## The kept tab

The kept tab of a group is, in this order:

1. the tab the user chose (right-click, Keep this tab), for the rest of the popup session
2. the current tab: the active tab of the window the user was in before opening the popup
3. a pinned tab
4. a tab active in its window
5. the keep policy: the most recently used tab (`lastAccessedAtMs`), the leftmost or the rightmost (windows in their order, then tab order)

With **Keep pinned tabs open** (default on), a pinned tab is never an extra tab. A group of a pinned tab and the current tab therefore closes nothing. The keep policy and the pinned protection are options (`duplicate_keep_policy`, `duplicate_pinned_protected` in `storage.sync`, persisted by the background `updateSettings` action).

## Actions

- **Close Others** on a group header: close the extra tabs of that group.
- **Close Extras (n)**: close the extra tabs of every group, after a confirmation naming the count.
- **Keep only this tab** (right-click): make the tab the kept tab and close the rest of its group.
- **Close Selected (n)**, or the × of a row: close exactly those tabs, whatever their group. Closing every tab of a group is allowed.

Close Others, Close Extras and Keep only this tab are computed again in the background at the moment of the action, with the match mode and options of the shown check. A tab whose URL or title changed meanwhile is no longer in its group, and a kept tab closed meanwhile is replaced by the next by rank, so every group still keeps one tab.

## The panel

```text
Duplicates tab
  ├─ mode row: [Duplicate Groups | Key Rules | Options]      Same [URL and Title | URL | Title | Key Rules]
  ├─ Duplicate Groups
  │    ├─ control bar: [All Windows | This Window] Close Extras · Close Selected · Check Again
  │    ├─ message line: counts and check time (with zone), or the last outcome
  │    └─ groups: header (count, title and URL / URL / title / key and rule, Close Others)
  │         + tab rows (Keep, window)
  ├─ Key Rules
  │    ├─ control bar: New Rule · Edit · Move Up · Move Down · Delete · Restore Built-in Rules
  │    ├─ message line: rule count; "not in use now" outside the rules mode
  │    ├─ rule table: on, name (built-in mark), pattern, key
  │    └─ editor dialog: name, pattern, use a key / skip, key, test address, result
  └─ Options: tab kept in a group, keep pinned tabs open
```

The groups render through `TabGroupView` of `@wwf971/tab-manage-frontend-common`: one list of every group, a header row per group followed by its tab rows (the item appearance of `WindowTabView`), so all groups are visible at once. A tab row shows its marks as text badges (`TabItem` `badges`): Keep, "Pinned, stays", and the window when several windows are shown.

The check runs when the tab is shown, and again on every background change notice while it is shown (debounced), like the other panels. The editor tries every change at once through the background (`tabDuplicateRuleTest`): the key of the test address, and what the rule alone does to the open tabs. Until the user types a test address, it follows the first open tab the rule matches. A greyed-out button says why in its tooltip.

Dialogs use the shared classes of `popup/src/PopupDialog.css`; the confirmation of Close Extras, Delete and Restore Built-in Rules is one panel (`DuplicateConfirmPanel`).

## Background messages

All responses use `{ success, ... }`, or `{ success: false, error }`.

| Action | Request | Response |
| --- | --- | --- |
| `tabDuplicateRulesGet` | | `rules`, `rulesBuiltin` |
| `tabDuplicateRulesSave` | `rules` (the whole list) | `rules`, `rulesBuiltin` |
| `tabDuplicateRulesRestoreBuiltin` | `builtinIds` (absent: all) | `rules`, `rulesBuiltin`, `countAdded`, `countReset` |
| `tabDuplicateRuleTest` | `rule`, `url` | `result`: `errorField`, `errorText`, `urlResult`, `tabCountMatched`, `groupCount`, `tabCountExtra`, `urlSampleMatched` |
| `tabDuplicateFind` | `query` | `result`: `groups`, `tabCountChecked`, `tabCountSkipped`, `tabCountNoKey`, `tabCountExtra`, … |
| `tabDuplicateClose` | `query` plus `keys` (absent: all groups) | `result`: `tabSourceIds`, `groupCount` |

`query` holds `matchMode` (absent: `url-title`), `windowSourceId` (absent: all windows), `keepPolicy`, `isPinnedProtected`, `tabCurrentSourceId` and `tabSourceIdKeepByKey`. The result also carries the `matchMode` used. A group holds `key`, `ruleNames` (empty in the simple modes), `tabSourceIdKeep`, `tabSourceIdsExtra` and `tabs` (live tab objects with `windowSourceId`, `windowIndex`, `isWindowFocused`).

## Tests and the dev page

`test/tab-duplicate.test.mjs` runs the background module under Node: built-in keys, template placeholders and errors, groups and the kept tab, closing, storage and restore, and the editor test.

The dev page (`pnpm run dev`) runs the real `background/tab-duplicate.js` over the mocked browser: `dev-page/devBrowserMock.ts` installs the mock with tabs that contain duplicates, and `dev-page/devBackgroundBridge.ts` sends the `tabDuplicate*` messages to the module.
