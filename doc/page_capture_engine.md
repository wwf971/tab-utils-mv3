# The capture engines

An engine turns the page of a browser tab into one file. [Page Capture](./page_capture.md) knows engines by one shape (`plugin/page-capture/background/engine/CaptureEngine.ts`) and has two:

| engine | where the capturing code is | choose it when |
| --- | --- | --- |
| **SingleFile engine (bundled)** | inside this extension: the library `single-file-core`, at one exact version | the default: nothing else to install |
| **SingleFile extension (installed)** | in the SingleFile extension the reader installed; this extension only asks it | SingleFile is installed anyway, or a package without the bundled engine is wanted |

Which one runs is the reader's choice in Options.

## How SingleFile is used

SingleFile is three things:

```text
single-file-core        the engine: a library that saves the document it runs in     (npm, AGPL-3.0-or-later)
SingleFile, SingleFile-MV3   the browser extensions: buttons, options, destinations, an editor, built on the engine
single-file-cli         a command line tool, built on the engine
```

This extension uses the **engine**, not the extension:

- `single-file-core` is a dependency of the plugin, at an exact version, named in **one** file: `plugin/page-capture/package.json`. Its lock file keeps the checksum.
- It is installed into `plugin/page-capture/node_modules/` and bundled by `plugin/page-capture/build.mjs`. Nothing of it is in this repository.
- Only the folder `plugin/page-capture/content/single-file-core/` imports it, and only one file calls it.

Why not the other ways:

| way | why not |
| --- | --- |
| a git submodule of the SingleFile extension | the extension is mostly what is not wanted here (its buttons, options and destinations), and a submodule still leaves the question of how to use it |
| a fork of the SingleFile extension with the wanted parts cut out | every update of SingleFile means doing the cutting again, by hand, in code that moves |
| a copy of the engine's files in this repository | the same as the dependency, without a version, a checksum or an update command |

The engine is a library with a small public surface that has been stable for years. Standing on that surface is what makes an update a version number.

## What this extension knows of the bundled engine

Three things, and no more:

1. **Its call.** `getPageData(options, { fetch, frameFetch })` runs in the page and answers the page as one HTML text. `fetch` and `frameFetch` are given by this extension: how a resource is read.
2. **Its three bundles.** The engine (for the top frame), its frame part (for every frame), its hooks (for the page's own world).
3. **Its messages to the background**, whose method starts with `singlefile.`. They are passed on as the SingleFile extension passes them.

```text
plugin/page-capture/content/single-file-core/      the ONLY place the engine is imported
  content-main.ts      the engine and the call; a port to the background for one capture
  content-frames.ts    the engine's frame part; answers a fetch asked of a frame
  content-hooks.ts     the engine's hooks, as they are
  browser-shim.ts      gives the engine `browser.runtime` where the browser has `chrome` alone
  content-protocol.ts  what this folder and the background part say to each other

plugin/page-capture/background/engine/EngineSingleFileCore.ts
                       gives a page the bundles, reads what a page may not, takes the file back,
                       passes the engine's messages on. Nothing of the engine is imported here
```

### What a page is given

A page is given the bundles when it is captured, and not before. A bundle leaves a mark in the page, so a second capture of the same page starts on what is there.

Given this late, the hooks do not know what a script of the page made earlier. In practice this is a font a script registered. The option *Hook every page as it loads* gives every page the hooks at its start instead (a registered content script, removed when the option or the plugin is turned off). It is off by default: with it, a script of the extension runs in every page.

### How a resource is read

```text
the engine needs a resource (a picture, a stylesheet, a font)
  -> read by the page, as the page reads it (its cookies, its cache)
  -> refused, because another site does not let a page's script read it?
       -> read by the background part, which the browser lets in (the permission for every site)
       -> its bytes go back to the page through the port of the capture, in parts
```

Most pictures and fonts of other sites take the second way. This is why the plugin asks for every site, not for the captured site alone.

### Frames and what loads late

A frame of another site cannot be read by the top frame. The engine's frame part runs in every frame and sends the frame's content itself. It goes through the background part (`singlefile.frameTree.*`), not through window messages: the page a frame sits in never sees the content of the frame.

To get what loads only when it is scrolled to, the engine tells the page that its window is as tall as the document. It does not scroll: a list that draws only the part on the screen is not made whole by it ([A page that draws only a part of itself](./page_capture.md#a-page-that-draws-only-a-part-of-itself)). Its timers for that are kept by the background part (`singlefile.lazyTimeout.*`), where a page cannot slow them.

### What the engine is told

The switches of Options map to the engine's own option names in one function (`singleFileOptionOf` of `shared/CaptureDefault.ts`). The rest are the values the SingleFile extension starts with: scripts, videos and audios left out, unused styles and fonts left out.

The rows under the switches take any option of the engine by its own name, so an option this extension does not know is still reachable without a change of code. A value reads as yes or no (`true`, `false`), as a number, or else as a text.

## The installed SingleFile extension

SingleFile has an external capture API: another extension asks it to capture a tab, and it answers the page.

```text
chrome.runtime.sendMessage(singleFileId, { method: 'capture-page', tabId, config, displayName: 'Tab Utils' })
  -> the page data, with its HTML in `content`
```

- The reader installs SingleFile. The first time Tab Utils asks, SingleFile opens its options page, where the reader allows Tab Utils once.
- SingleFile's own settings apply. Only the options that define the content of the page are taken from here.
- The id asked is the one SingleFile has in the store of the browser. Another install is named in Options.
- The whole page comes back in one message. A very large page (tens of MiB) may not come through; the bundled engine sends a page in parts.

Nothing of SingleFile is in this extension for this engine, and SingleFile updates itself.

## Updating the bundled engine

1. Set the new version of `single-file-core` in `plugin/page-capture/package.json` (an exact version, no range).
2. `cd plugin/page-capture && pnpm install --ignore-workspace`. The lock file takes the new checksum.
3. `pnpm test:capture` at the project root. It builds, loads the extension in a real browser, captures a page made to hold what a capture must get right (a picture and a stylesheet of another site, a frame of another site, a picture that loads on scroll, words a script wrote), and reads the file back.
4. Raise the manifest version and build.

When the test passes, nothing else is to do: this is the usual update.

When it fails, the engine changed something this extension stands on. There are three places to look, the same three as above:

| what changed | where it shows | where to adapt |
| --- | --- | --- |
| the call or its options | the capture fails, or the file lacks something | `content-main.ts`, `singleFileOptionOf` |
| the files of the engine | the build fails | `build.mjs`, the three `content-*.ts` |
| the messages to the background | frames are missing, or the wait for what loads late never ends | `EngineSingleFileCore.ts`; compare with `src/lib/single-file/` of the SingleFile-MV3 repository, which does the same job for SingleFile itself |

## License

`single-file-core` is licensed under the GNU Affero General Public License, version 3 or later. A package of this extension that holds the bundled engine holds AGPL code: whoever gives that package to others gives it under terms the AGPL allows, with the source. The bundles carry the engine's notice and say where its source is.

The backend of the tab cloud holds nothing of the engine.

A package without the bundled engine is made with `BUILD_CAPTURE_ENGINE_BUNDLED=false` ([Plugins](./plugin.md#building-and-packaging)). The plugin then captures through the installed SingleFile extension alone.

## Adding an engine

An engine is one file of `plugin/page-capture/background/engine/` that exports the shape of `CaptureEngine.ts` (its id, what it is, whether it can run here, `capture(tab, config, onProgress)` answering the page as one file), added to `engineList`. The file a capture is has a content type, so an engine may answer something else than HTML.
