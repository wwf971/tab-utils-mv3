<!-- The design of page extraction of Tab Utils: the content of a captured page (a chat as its messages) found by recipes kept under extract tasks, the workbench where recipes are tried, tuned and proven, and its assistant. This folder (extract/) is a react-doc package named tab-utils-extract and holds everything of it but what the cloud keeps (../backend_aws/backend/tab_cloud_extract.py, said in ../doc/tab-cloud-data.md#page-extraction). Parent document: ../doc/tab-utils-mv3.md. -->

# tab-utils-extract: page extraction

A capture is a whole page as it was ([Page Capture](../../doc/page_capture.md)). Page extraction takes the **content** out of a capture: for a chat page, its messages, written as Markdown or MDX.

The sites change their pages often, and a capture may be of a page from months ago. So nothing here assumes how a page is built. How a kind of page is read is said by a **recipe**, which is data; recipes are written and mended by a person or by an assistant, and each one is checked on real captures before it is trusted.

## The words

| word | what it is |
| --- | --- |
| single HTML (capture) | a whole page as it was at one time, in one file. Made by the extension, or added in the workbench as a file. In the code, in the cloud and in this document it is a `capture` |
| extract task | a kind of page: the chats of one site. It has the addresses its pages have (patterns with `*`) and holds recipes. In the code and in the cloud it is a `target` |
| recipe | how the content of the pages of **one** extract task is found: css selectors and a few choices, as data. Always under an extract task |
| run | a recipe run on a capture. It answers what was found and a **check** of it |
| draft, proven | the state of a recipe. A recipe is a **draft** while it is tuned; it is **proven** once its latest run, of the version it has now, passed its check on a capture |
| result | what was found on a capture, kept: a chat as its messages. In the code and in the cloud it is an `extract` |
| form | how a result is written as a file (Markdown with a heading a message, MDX components, …). Chosen by the reader, not kept in the result |

A proven recipe is not changed. To change it, it is set back to draft. For pages built another way, another recipe is written beside it, so pages of an earlier time keep the recipe that reads them.

The state of a recipe is kept as the history of its changes: each says the state, when (with the zone), who set it (a person or an assistant), of which version, and on which capture it was proven.

## What a recipe says

A recipe is read by fixed code (`core/recipe-run.js`). Nothing of it is run as code, so a recipe written by anyone can be tried without trusting it.

```yaml
kind: chat
fit:                              # what a page must hold for the recipe to fit it
  - select: "[data-turn-key]"
area: "[data-turn-key]"           # the part of the page the chat stands in
message:                          # every element a rule names is one message, in the order of the page
  - role: user
    select: "[data-user-message-bubble=true]"
    content: text                 # the words as they were typed, line breaks kept
  - role: assistant
    select: "[data-response-body]"
    model: { closest: "[data-turn-key]", attr: data-model }
drop:                             # parts that are no content: labels, buttons
  - "h4[data-conversation-role]"
  - "[data-markdown-copy=exclude]"
block:                            # parts the page draws its own way
  - select: "[data-code-block]"
    as: code
    language: { attr: data-language }
    text: { select: code }
  - { select: "[data-w-component=bold]", as: strong }
time: { select: "time[datetime]", attr: datetime }
```

- `message`: `role` is a word or a Pick that reads it; `content` is `markdown` (default) or `text`; `body` names the part inside the message that holds its words; `model`, `time`, `id` are Picks.
- A **Pick** says where a value is read, seen from the element: `select` (an element it holds), `closest` (an element it is held by), `attr` (an attribute; without it the words), `join` (with `select`: the words of every element named, joined by this text).
- `block`: `as` is `code`, `codeInline`, `math`, `quote`, `strong`, `emphasis`, `strike`, `divider` or `unwrap`. A `pre`, and a `code` of several lines standing on its own, are code blocks without a rule.
- `isSameRoleJoined`: messages of one role in a row are one message.

Markdown keeps paragraphs, headings, lists, tables, quotes, links, emphasis, code and line breaks (`core/html-markdown.js`).

## The check

A run is only as good as its check. Every line must hold for the check to pass:

| line | what it asks |
| --- | --- |
| fit | every `fit` line holds |
| messages, empty, nested | at least one message, none empty, none inside another |
| coverage | at least 97% of the words of the area stand in a message. What stands outside is listed with its line |
| words | every word a message shows was written. A word shown and not written is listed |

A label or a button that stands outside every message fails the coverage line until the recipe drops it. So a recipe says everything it leaves out, and a part of the page it does not know is seen, not silently lost.

## Starters

A kind of page the workbench knows a recipe for from the start is a **starter** (`comp-mdx/workbench/starter.js`): an extract task and a recipe, as data. One press adds both to the cloud; the recipe is a draft like any other, and is proven on the person's own pages. A starter is added to the code only with a recipe that passed on real captures of the site. There is one: ChatGPT, as its pages were built in December 2026.

When a starter is mended in the code, its earlier form stays in `contentBeforeList`. A recipe in a cloud that still says that is offered the mended one after a run: *Bring it up to date and run it again* saves it as the next version. A recipe a person changed is never offered it.

## Without a recipe

When no recipe fits and none is worth writing (a single odd page), a chat is taken two other ways (`core/chat-compose.js`). Both are checked, and neither is kept for the next page.

- **Pointed at**: someone names the lines of the elements that hold the messages; the words are copied by code.
- **Typed**: someone types the messages; every word is then looked for on the page, and words that are not there are listed.

## The workbench

The portal **Page Extract** (`comp-mdx/`): a desk in the whole window.

```
┌ [switcher] │ Page Extract 3 single HTML files · 1 extract task · 2 recipes [View|Edit] [↻] [Assistant]    ┐
├ places ─────────┬ the place shown ─────────────────────────────────────┬ the assistant (when shown) ┤
│ Overview        │                                                      │                            │
│ Single HTML   3 │                                                      │                            │
│ ▾ Extract tasks │                                                      │                            │
│   ▾ ChatGPT   2 │                                                      │                            │
│ Results       4 │                                                      │                            │
└─────────────────┴──────────────────────────────────────────────────────┴────────────────────────────┘
```

| place | what it shows and does |
| --- | --- |
| Single HTML | the captures kept. *Add a page file…* makes a capture of a file SingleFile saved (its address and time are read from the file) |
| a capture | the recipes of the extract task its address is of, each with *Run*; what the last run found (the check, the messages, what stands outside, what was not written, the chat as a file); **the page**; its results. *Copy the HTML* and *Download the HTML* give the kept file as it is |
| Extract tasks, one of them | the kinds of pages; the recipes, the pages and the results of one |
| a recipe | what it is for, what it says (changed by rows, never typed as source), its state as a history, its runs. *Run on a page…*, *Mark proven…*, *Set back to draft…*, *Copy as a new recipe…* |
| Results, one of them | what was kept; one opened is written as a file in the form chosen (*Options…*), copied or downloaded |

**Edit** is on from the start: what is kept is the person's own. Someone who switches to View finds View the next time. With Edit off the workbench shows and runs; a run changes nothing a person wrote. Making, changing, keeping and removing need Edit.

<a id="removing-things"></a>**Removing things** is the same for a single HTML file, an extract task, a recipe and a result, in every place that lists them (`comp-mdx/workbench/workbench-remove.jsx`):

- the bin at the end of a row, *Remove…* on the page of the thing, *Remove…* in the menu of the left side;
- several rows ticked, then *Remove 3…* beside the title of the table;
- a kind whole, from *What is kept* on the Overview.

One dialog asks, and says what hangs on the thing. The recipes under an extract task go with it. Its pages, and the results found on a page or by a recipe, go only when the person ticks them. With Edit off the buttons stay in their places, greyed, and say why. What is removed cannot be brought back.

The page of a capture is shown three ways:

| view | what it is |
| --- | --- |
| Page | the page as it was seen, in a frame that runs nothing of it (`sandbox`). *Full screen* shows it alone |
| Elements | its reading form (below), all lines in one scroll, with a search. A click on a message or a word in the tables above goes to its line |
| Shape | the outline of the reading form |

The page is read in the browser (`DOMParser`), which runs no script of it.

<a id="in-the-extension"></a>

## In the extension

The same workbench is the page of the plugin **Page Extract** of the extension: [Page Extract](../../doc/page_extract.md). There a person is where the pages are:

- *Extract as Markdown* (the popup, the menu of a page) opens the workbench beside the tab at the place `tab:{id}`. The tab is captured into the tab cloud by the extension, the place becomes its capture, and the recipes of its extract task are run one after another, the proven ones first, until one passes.
- *Extract a tab…* in Single HTML lists the open tabs.
- The assistant asks a model from the page, with a key of the person's own.

The portal takes what differs from `comp-mdx/host/extension-host.js`; nothing else of the package names the extension.

## The reading form

A capture is large (hundreds of KB) and mostly not content. It is never read whole. `core/page-read.js` turns it into a **reading form**: every element and every piece of text is one numbered line; styles, scripts and the inside of pictures are left out; long values are cut; every `data-*` attribute is kept. A part of a page is named by its line.

**Shadow roots are read where they are seen** (`core/page-shadow.js`). A page can draw a part of itself in a tree the document does not hold; SingleFile keeps such a tree, open or closed, as `<template shadowrootmode>` in its host. ChatGPT draws its answers so since late December 2026. Before a page is read, each tree is put into its host, which is marked `data-shadow-root`; slots are filled; what no slot shows is marked hidden. Selectors and words then reach it like anything else.

| read | what it answers |
| --- | --- |
| outline | the shape of the page, or of the part under a line: the elements that carry a mark. A shape that comes back three times or more is shown once |
| find | the elements a css selector names |
| search | the lines that hold some words or a mark |
| lines | the lines from..to as they are |
| text | the words of the element at a line |

A person reads a page this way in the workbench, and the assistant reads it the same way through its tools.

## The assistant

A conversation with a language model that works in the workbench through tools (`comp-mdx/assistant/extract-tool.js`). Each tool is a method of the workbench's store, the same one a button calls, so what the assistant does is seen where a person would have done it.

| tools | what they do |
| --- | --- |
| `workbenchState`, `captureList`, `targetList`, `recipeList`, `recipeGet` | look |
| `pageOutline`, `pageFind`, `pageSearch`, `pageLines`, `pageText` | read the page that is open, in parts |
| `captureOpen` | show a capture |
| `recipeTry` | run a recipe that is not saved; nothing is kept |
| `recipeRun` | run a kept recipe; the run is told to the cloud |
| `extractByLines`, `extractWrite` | extract without a recipe: pointed at, or typed and checked |
| `targetCreate`, `recipeSave`, `recipeStateSet`, `extractKeep` | make and change what is kept (Edit on) |
| `recipeRemove` | remove a recipe: the person is always asked first |

A run answers the check and a preview, never the whole content. So the assistant tunes a recipe by what its run missed, without reading the content.

The assistant marks a recipe proven only after a run of it passed. The cloud refuses otherwise, whoever asks.

**How a model is asked** is react-doc's package ai-utils, as in the other apps:

- **Through the service**: where the doc page declares the conversation service, a model is asked through it for the account, and the conversations are kept there.
- **From the page**: with a key of the person's own, held by the browser. The conversations are kept in the browser.

Either way, what the person types and what the assistant reads of a page go to the provider of the model.

## Where things are kept

Extract tasks, recipes and results are kept in the tab cloud, beside the captures: [What the cloud keeps](../../doc/tab-cloud-data.md#page-extraction). Keeping them in the browser is not built.

The form a chat is written in is the reader's choice and is kept in the browser.

## Files

```
extract/
  doc-package.yaml, type.yaml, .doc-page/     the react-doc package tab-utils-extract and its own doc page
  core/                                       reading a kept page: pure modules, no browser needed
    page-read.js                              the reading form
    page-shadow.js                            shadow roots put where they are seen
    html-markdown.js                          a part of a page as markdown
    recipe-run.js                             a recipe checked for its shape, run, and the check of the run
    chat-compose.js                           a chat without a recipe: pointed at, typed
    chat-write.js                             a chat written as a file in a form
    verbatim.js                               words compared between a page and what was written
  comp-mdx/portal/                            the portal Page Extract: a doc page hosts it, or the extension
  comp-mdx/host/                              what the extension gives the portal in place of a doc page's service layer
  comp-mdx/workbench/                         the store, the places, the dialogs; extract-api.js names the apis
  comp-mdx/assistant/                         the tools, the store and the panel of the assistant
  script-page/                                the package served as a doc page; its object made; the page of the product
  backend_aws/                                what the product is (product.yaml), the ids of its page
  test/                                       the tests of core/, a made-up chat page, a cloud in memory
```

## Running it

```
launch-dev tab-utils-extract-local     the tab cloud in memory with llm and conversation beside it (45266)
launch-dev tab-utils-extract           the package as a doc page (45267)
```

The portal is at `http://localhost:45267/?portal=frontend:{object}/extract`; the object is made once by `script-page/package-space.mjs`.

<a id="the-product"></a>

## The product

`backend_aws/product.yaml` says what the product **Tab Utils Page Extract** is: the page (`script-page/product-page.mjs` makes it, `extract-page.mjs` is the page), the role an account needs (`product-tab-utils`, the role of the console's product: who may hold a tab cloud works on its captures here), the portal it opens (`extract` of the object whose id `backend_aws/page-id.yaml` keeps), and its one way in, to sign in. The page relies on the service template `tab-utils` and, not required, on `conversation` (the assistant).

It is a product of its own beside the console's, since a product shows one portal. It is made by the deployment service's one tool:

```
launch-dev product tab-utils-extract push      the page pushed as its next version
launch-dev product tab-utils-extract make      the product made around it (the first time)
launch-dev product tab-utils-extract upgrade   the product brought to the latest version
launch-dev aws-tab-utils-extract               the same page served here against the deployed backend (45268)
```

What the cloud keeps changed: `ensure_architect.py`, then `service_register.py`, then `check_deploy.py` in `../backend_aws` first.

## Tests

```
cd extract && pnpm install --ignore-workspace && pnpm test
```

`test/core.test.mjs` runs the core on a made-up chat page (`test/fixture.mjs`). `comp-mdx/assistant/extract-tool.test.js` runs the tools in the order an assistant runs them, on the store over a cloud in memory. The cloud's part is tested by `backend_aws/test.py extract`.

A capture of a real chat is somebody's chat: never a fixture.

## Not built

- A capture extracted in the background as it is made, with no page opened.
- The model name and the time of each message where the kept page does not show them (they are in the page's own data, which a capture does not keep).
- Recipes and results kept in the browser.
- Kinds of content other than a chat.
