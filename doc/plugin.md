# Plugins

A plugin is an optional part of the extension that the reader turns on or off. While it is off it does nothing, asks the browser for nothing, and adds nothing to the popup. There are two: [Page Capture](./page_capture.md) and [Page Extract](./page_extract.md).

A feature becomes a plugin when it needs something the rest of the extension does not: a permission the browser warns about, code of another project, or work that not every reader wants. A small switch of an existing feature stays a setting.

## Principles

- **Off means absent.** A plugin that is off has no tab in the popup, no menu entry, no script in any page, and the browser grants the extension nothing for it.
- **A plugin asks for its own permissions.** What it needs is an optional permission of the manifest. The browser is asked when the plugin is turned on, and what was granted is given back when it is turned off.
- **A plugin that asks for nothing may be on from the start** (`isEnabledDefault: true` in its descriptor), so that nobody has to find its switch first. Page Extract is; Page Capture is off until the reader turns it on, because the browser must ask first. The reader's own choice, once made, is kept.
- **The extension knows a plugin by a shape, not by its content.** The background and the popup each offer a few places a plugin can stand in. Nothing outside a plugin's folder names what the plugin does.
- **A plugin keeps to its folder.** Its code, its dependencies and its build are in `plugin/{id}/`. The dependencies of a plugin are never the dependencies of the extension.

## What a plugin is made of

```text
plugin/{id}/
  background/   the background part: registered at the plugin host, started while the plugin is on
  popup/        the popup part: one module the popup loads only while the plugin is on
  shared/       types and names both parts use
  build.mjs     writes build/ (git-ignored): the background part as one script, and what else it needs
  package.json  its own dependencies, installed in this folder alone
```

```text
background.js
  -> background/plugin-host.js              the plugin host
  -> plugin/{id}/build/background.js        registers itself: TabUtilsPlugin.register({ ... })

popup
  -> popup/src/plugin/PluginStore.ts        asks the host which plugins there are, and which are on
  -> popup/src/plugin/pluginPopupList.ts    names the popup module of each plugin
  -> plugin/{id}/popup/index.tsx            loaded when its plugin is on
```

A background script cannot be loaded later, so the background part of every plugin of the build is loaded with the background. It only registers itself. The host starts it when the plugin is on.

## Turning a plugin on and off

The **Plugins** group of the Common tab lists the plugins of the build. Each is a switch of two states, Off and On, with what the plugin is and what the browser will be asked for. Beside the name of a plugin that is on stands the way to the tab it adds.

```text
the reader presses On
  -> the popup asks the browser for the plugin's permissions   (from the click: the browser asks the reader only then)
  -> the popup tells the host                                  { action: 'pluginEnableSet', pluginId, isEnabled: true }
  -> the host starts the plugin, makes its menu entries, keeps "on" in storage.local
  -> the popup reads the plugins again and loads the plugin's popup part

the reader presses Off
  -> the host stops the plugin, removes its menu entries, keeps "off"
  -> the host gives the permissions back, but those another plugin that is on needs
```

A plugin runs while two things hold: it is turned on, and the browser grants what it needs. If the reader takes a permission away in the browser's own settings, the plugin stops, and the list says it must be turned on again.

Whether a plugin is on is kept in `storage.local`, not in the synced settings: a permission is granted in one browser, so the choice is of that browser.

## The background part

A plugin registers one descriptor when its script is loaded (`background/plugin-host.js` says every field):

```js
TabUtilsPlugin.register({
  id, name, says,                          // what the Plugins list shows
  permission: { permissions, origins },    // optional permissions of the manifest
  menuList: [{ id, title, contexts }],     // entries of the browser's menus, there while it is on
  commandList: ['page_capture'],           // commands of the manifest it answers while it is on
  start(host), stop(),
  onMessage(method, params, sender),       // a call of an extension page
  onMenu(menuId, info, tab), onCommand(command, tab)
})
```

The host hands a started plugin `host.dataGet()` and `host.dataSet(value)` (its own data in `storage.local`, one key per plugin) and `host.notify(what, data)`.

An extension page reaches a plugin through the host:

| message | answer |
| --- | --- |
| `{ action: 'pluginList' }` | the plugins of the build, each with whether it is on, granted, started |
| `{ action: 'pluginEnableSet', pluginId, isEnabled }` | the plugin as it is now |
| `{ action: 'pluginCall', pluginId, method, params }` | what the plugin answers |

Every answer is `{ code, message, data }`, code 0 for done. Code -4 with `data.reason` `pluginOff` or `permission` says the plugin is not running.

A change is told to the open pages as a notice, `{ action: 'pluginChanged', pluginId, what }`. As with the other notices of the background, it carries no data: the page reads again what it shows.

Listeners a plugin needs for its own work (messages of its content scripts, ports) are registered by the plugin when its script is loaded. They receive nothing while the plugin is off, because nothing of the plugin is in any page then.

## The popup part

The popup part of a plugin is one module that exports `pluginPopup` (`popup/src/plugin/PluginPopup.ts` says the shape). It makes the plugin's own store and may stand in these places:

| place | what the plugin gives |
| --- | --- |
| a tab of the popup | parts of it, each in a mode of the tab |
| a page of its own | a component for `popup/build/index.html?view={name}`, opened in a browser tab |
| the upload panel (Search tab) | an option; when it is checked, the tabs asked to be uploaded are handed to the plugin |
| the menu of a tab of the cloud (Remote tab) | entries |
| the row of a tab of the cloud | words shown on it |

<a id="a-tab-of-the-popup"></a>**Plugins may share a tab.** A plugin names the tab its parts stand in (`tabId`, `name`), and gives each part a mode and an order. Plugins that name the same tab are in one tab: its modes are those of all of them, in the order of their first parts, and the parts of a mode stand under one another. Neither plugin knows the other for it, and the tab lasts while one of them is on. A row of modes is drawn when there are two or more.

```text
the tab Extract
  mode Extract             10  page-capture   the page chosen; as Single HTML
                           20  page-extract   as Markdown
                           30  page-capture   what was extracted in this session
  mode Single HTML Files   40  page-capture
  mode Destinations        50  page-capture
  mode Options             60  page-capture
```

A part is told whether it stands first in its mode (`isFirst`): Page Extract shows the page itself only then.

The popup hands the plugin a host: the popup's stores (the tab cloud, the open tabs), a way to call the plugin's background part, and a way to show its own tab in a mode.

A plugin whose work needs a page larger than the popup may bring a page of its own, built into its `build/` and opened by its background part (Page Extract: the workbench). It asks its background part by the same messages.

A plugin may use what another plugin does by calling it through the host from its page (Page Extract asks Page Capture for the capture of a tab). It then says, where the reader is, that the other one must be on.

A new place is added to `PluginPopup.ts` when a plugin needs one. It is named by what the popup offers there, never by the plugin that asked for it.

## Building and packaging

```sh
pnpm plugin:install     # the dependencies of the plugins, each in its own folder (once, and after a version change)
pnpm build:plugin       # plugin/*/build/
pnpm build              # the plugins, the popup, the Chrome and Firefox packages
```

A plugin's dependencies are installed in its own folder with its own lock file. They are not part of the workspace the popup is installed in.

The packaging script (`scripts/package-extension.mjs`) puts `plugin/{id}/build/` of every built plugin into the package. Its switches:

| switch | effect |
| --- | --- |
| `BUILD_PLUGIN_EXCLUDE=page-capture` | a package without the plugins named: their files and their background script are left out |
| `BUILD_PLUGIN_PERMISSION_REQUIRED=true` | what the plugins need is granted with the extension, with no question when one is turned on. For a browser driven by a test, which cannot answer the question |
| `BUILD_VARIANT=name` | a package beside the usual one (`.extension-build/{browser}-{name}`), with no archive written |

## Adding a plugin

1. Make `plugin/{id}/` with a background part that calls `TabUtilsPlugin.register`, and a build that writes `plugin/{id}/build/background.js`.
2. Name that script in two places: the background script list of `manifest.json` (Firefox) and the plugin list at the top of `background.js` (Chrome). Raise the manifest version: Firefox keeps the script list of a version it has seen.
3. Name what it needs of the browser under `optional_permissions` and `optional_host_permissions` of the manifest, and in the plugin's descriptor.
4. When it has a popup part, add one line to `popup/src/plugin/pluginPopupList.ts`.

The host is tested by `test/plugin-host.test.mjs`.
