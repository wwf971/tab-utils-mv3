# Extension popup size

The browser decides the popup window size from the rendered document. The manifest does not specify popup dimensions.

The sizing relationship is:

```text
html and body define the window size
  -> #root fills the document
      -> .popup-container fills #root
          -> .popup-header               the title, what the extension is doing, Open in a Tab
          -> .popup-config-panel         the tab row and the tab shown: never scrolls
              -> the content area        the one box that scrolls (configSubtabContent of the config panel)
                  -> a list              fills what is left of the height and scrolls itself; then nothing around it does
```

## Source of truth

`popup/src/index.css` is the source of truth for popup dimensions:

```css
:root {
  --popup-width: 620px;
  --popup-height: 580px;
}
```

Apply the same fixed width, minimum width, and maximum width to both `html` and `body`. A percentage document width lets intrinsic content influence the browser's preferred popup width, which can make the popup resize when switching views. Make `#root` and `.popup-container` fill the fixed document size with `width: 100%` and `height: 100%`.

Chrome and Firefox use the same popup CSS. Browser-specific manifest or JavaScript resizing logic is not needed.

## Important constraints

- Set popup dimensions on `html` and `body`, not only on a nested component.
- Keep the document width fixed. Wider tables and button groups must scroll or shrink inside the document instead of changing its intrinsic width.
- Do not use `100vh` or `100vw` to limit popup size. They refer to the popup's current viewport, which can be very small during initial rendering.
- Do not let loading, empty, or error content determine the document height.
- Keep the loading view in the same flex slot as the loaded panel so initialization does not change the shell layout.
- Keep root and container dimensions consistent. A wider inner container can be clipped by a narrower body.
- Use `box-sizing: border-box` so borders and padding stay inside the specified size.
- Keep the popup within browser extension-popup limits. Oversized dimensions can be restricted by the browser.
- Put overflow scrolling on an inner content panel. Keep the document itself fixed to avoid window-size changes between views.
- A view whose inner areas scroll must not also overflow the popup. Two nested vertical scrollbars look broken. A list therefore gets exactly the height that is left (`popup/src/popupHeightFit.ts`): the lists of Search, Duplicates, Remote and Bookmarks, and the events table of Restore (refer to [Snapshot recovery](./snapshot_recover.md#panel-height)). A button that comes and goes under a list, such as Load More, is told to the hook, which measures again.
- The frame around the content area has `overflow: hidden`, and the panel in it `min-height: 0`. Without the second, the panel keeps the full height of the frame whatever stands beside it, and the frame overflows by that much.

## Verification

`pnpm test:popup` opens the built popup in a real browser, walks every tab, and fails when more than one box around a tab scrolls or a tab of the row is out of sight.

The development preview can provide its own wrapper size and hide root sizing mistakes. Build the extension and open the real packaged popup in both Chrome and Firefox when verifying size behavior.

## The page in a tab of its own

**Open in a Tab** (the head of the popup) opens the same page as `popup/build/index.html?view=page` in a browser tab (`popup/src/viewMode.ts`). There `html.view-page` sets `--popup-width` and `--popup-height` to the whole window, so every rule above holds with the window's size. The Remote tab then shows this browser's tabs (the Search panel) beside the cloud's.
