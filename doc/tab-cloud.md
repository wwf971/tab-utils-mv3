# The tab cloud

The tab cloud keeps the things of a browser away from it, for the account signed in:

- **windows of tabs**, kept in their order with the groups of their tabs, and a **trash** for windows and tabs;
- **tags** given to tabs;
- **bookmark trees**, several of them, each a tree of folders and bookmarks;
- **snapshots** of the whole browser, kept as a backup of those the extension takes ([Snapshots](./snapshot.md#a-copy-in-the-cloud));
- **captures** of pages: a page as it was at one time, kept as one HTML file. A capture stands on its own, and may be a capture of one tab of the cloud ([Page Capture](./page_capture.md)).

Windows, tabs, tags, trees and bookmarks are found by any part of their titles and addresses (char by char, whatever the case). Snapshots and captures are backups and are never searched; the extension shows the captures whose title or address holds a text from the list it read.

## Where it lives

The cloud is a **backend service** of the remote backend of react-doc, the deployment whose repository is aws_oa:

```text
the extension (popup, its page in a tab)        the console (the product page Tab Utils)
          │  signed in at the user pool of the deployment (password, then the code of an authenticator app)
          └───────────────► the backend service subsystem ◄───────────────┘
                              the template "tab-utils": one cloud per account
                                     │
                                     ▼
                     the provider (backend_aws/, one Lambda function)
                       ├─ one table (every cloud: windows, tabs, tags, trees and their nodes, snapshots, captures)
                       ├─ one bucket (the bytes of snapshots, gzip json; the pages of captures, gzip html)
                       └─ text-index, the index service of the account (search)
```

- **One cloud per account**: the instance of the template `tab-utils` the account holds. It is made the first time the extension (or the console) needs it.
- **Who may hold one**: an account with the role `product-tab-utils` (the audience of the template). An account that exists is given it by `backend_aws/account_role_give.py`.
- **Signing in** is the deployment's: the same accounts, the same password and authenticator app as every doc page of the deployment. The extension asks the subsystem who signs in there (`GET /status`).
- **Search** is the index service of the account (`text-index`): an index space the account holds, its index here named `tab_{cloud}`. An account without an index space keeps everything; only search says it is off. Turning search on (Common tab, Tab Cloud, Settings, or the console) makes the index space and indexes what the cloud holds. Making an index space needs the role `doc-storage`.

The backend lives in this repository, not in aws_oa: [The backend on AWS](./tab-cloud-backend.md). Its rows and its apis: [What the cloud keeps](./tab-cloud-data.md).

## From the extension

- **Common tab, Tab Cloud**: the account. Signing in and out, and the settings: where the cloud is, what it holds, search on or off. Wherever something of the cloud would be shown or done while nobody is signed in, one shared hint says so and signs in right there (`popup/src/remote/SignInHint.tsx`); it tells a cloud that does not answer from a missing sign-in.
- **Remote tab**: the tabs of the cloud, in the order of its windows, searched by words or picked tags, out of the trash or in it; opened in the browser (and trashed in the cloud after, when asked), moved, restored, removed for good.
- **Uploading** tabs: from the Search tab (the selected tabs, a whole window, the current tab), into a window of the cloud or a new one, with tags; each tab of the browser is closed once its own upload is confirmed (a choice of the upload panel).
- **Bookmarks tab**: this browser's bookmarks beside the bookmark trees of the cloud: [Bookmarks](./bookmark.md).
- **Snapshots tab, In the Cloud**: snapshots put in the cloud and brought back.
- **Extract tab, Single HTML Files** (the plugin Page Capture, when it is on): whole pages kept in the cloud as one file each, each read in a page of its own, given to a tab of the cloud or taken from it, removed. The upload panel keeps a tab with a capture of its page: [Page Capture](./page_capture.md).
- **Open in a Tab** (the head of the popup): the same page in a tab of its own, the whole window. There the Remote tab shows this browser's tabs beside the cloud's.

## From the console

The product page **Tab Utils** has a console (a portal of the react-doc package `tab-utils`, `package/`): the cloud of the account, drawn with react-comp-misc's Material UI kit. It shows the cloud side only; this browser's side is the extension's page. It does not show captures yet: they are read in the extension.

## The earlier tab cloud

An earlier tab cloud (its own API Gateway, Cognito app client and four tables, search through `_2_local_es`, tags in `_3_tag_and_type`) and the local Flask server beside it are kept in `legacy/` for reference. Its AWS resources were removed on 2026-12-07; what its tables held is backed up outside the repository.
