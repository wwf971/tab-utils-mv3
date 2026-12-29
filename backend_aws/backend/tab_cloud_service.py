# the tab cloud as a backend service: a service script of the service layer of react-doc
# (service_define.py: Service, @api), run as a provider of the backend service subsystem of the
# deployment (@aws_oa/_doc_page_service) behind the frame of @aws_oa/aws_utils/service_provider_util.py.
#
# AN INSTANCE IS A CLOUD: everything one account keeps here (expose.instance.mode single): windows
# of tabs and their trash, tags, bookmark trees, snapshots of the browser, captures of pages, and
# what page extraction keeps (targets, recipes, extracts: tab_cloud_extract.py).
#
# the script holds no logic: every api makes the Cloud of the instance of the event (tab_cloud.py:
# START READING THERE) and asks it. the apis, their parameters and what they answer:
# @doc/tab-cloud-data.md#the-apis.
#
# what the script is handed (context.resource; lambda_function.py, ../store_local.py):
#   db        the table (storage_db.Db)
#   bucket    the bucket of snapshots and captures (storage_s3.Bucket)
#   config    the limits, how long a signed address holds (config_gen.service_config_build)
#
# it relies on text-index (an infra service of the account, reached at the door between
# subsystems) to find things by any part of their words; without one, everything but search works.

from service_define import Service, api, param, returns
from tab_cloud import Cloud
from tab_cloud_extract import EXTRACT_BY_LIST, RECIPE_BY_LIST, RECIPE_STATE_LIST
from tab_cloud_index import INFRA_INDEX, CloudIndexer
from tab_cloud_row import KIND_SEARCH_LIST, NODE_KIND_LIST

TEMPLATE_NAME = "tab-utils"

WINDOW_ID = param("windowId", "string", "the window")
TREE_ID = param("treeId", "string", "the bookmark tree")
INDEX = param("index", "integer", "where it goes among the others, from 0; absent: at the end", default=None)
CURSOR = param("cursor", "string", "where the page before ended; absent: from the start", default=None)
LIMIT = param("limit", "integer", "how many at most", default=None)
TAB_LIST_SAYS = "the tabs in their order: [{ url, title, favIconUrl?, isPinned?, note?, groupKey? }] (500 at most)"
GROUP_LIST_SAYS = "the groups the tabs name by groupKey: [{ key, title, color, isCollapsed }]"
ZONE_MIN = param("zoneMin", "integer", "the zone the moment is said in, in minutes (+09:00: 540)", default=0)
TARGET_ID = param("targetId", "string", "the target")
RECIPE_ID = param("recipeId", "string", "the recipe")
EXTRACT_ID = param("extractId", "string", "the extract")
EXTRACT_CONTENT_SAYS = "{ kind: chat, title, url, timeMs, messageList: [{ role, format, text, model, timeMs }] }"


class TabCloudService(Service):
    expose = {
        "meta": {
            "label": "Tab Utils",
            "description": "The tab cloud of the browser extension Tab Utils: windows of tabs kept away from the browser (with a trash), tags, bookmark trees, snapshots of the whole browser kept as backups, captures of pages (a page as it was at one time, kept as one file, of a tab or on its own), and page extraction (targets: kinds of pages; recipes: how the content of a target's pages is found, as data, draft or proven; extracts: the content found on a capture). Windows, tabs, tags and bookmarks are found by any part of their titles and addresses. One instance is the cloud of an account.",
            "author": "tab-utils", "version": "1.2.0", "tagList": ["tab", "window", "bookmark", "snapshot", "capture", "extract", "recipe", "browser"],
        },
        "instance": {"mode": "single", "label": "Cloud"},
        "lifecycle": {"hookTimeoutSecond": 25},
        # declared from the first version: an instance keeps the list it was made with
        "dependencyList": [{"name": INFRA_INDEX, "isRequired": False, "onUnavailable": "report"}],
    }

    # ================================================================ pieces

    @property
    def cloud(self):
        context = self.context
        resource = context.resource
        try:
            infra = context.infra(INFRA_INDEX)
        except Exception:  # noqa: BLE001  a context without the dependency (an instance made before it): no index
            infra = None
        log = lambda level, message: context.log(level, "index", message)  # noqa: E731
        indexer = CloudIndexer(context.service_id, infra, log)
        return Cloud(resource["db"], resource["bucket"], resource["config"], context.service_id, context.owner["userId"], context.time_ms, indexer, context.id_random_make, context.id_make, log)

    # ================================================================= hooks

    def on_create(self):
        self.cloud.create()

    def on_destroy(self):
        """everything of the cloud: its rows, its trees, its snapshots, its captures, its index."""
        self.cloud.remove_all()

    def health(self):
        found = self.cloud.cloud_get()
        count = found["count"]
        return {
            "health": "healthy", "message": "",
            "resourceList": [
                {"kind": "window", "label": "Windows", "state": f"{count['window']}", "timeSince": "", "note": f"{count['tab']} tab(s), {count['tabTrashed']} in the trash"},
                {"kind": "tree", "label": "Bookmark trees", "state": f"{count['tree']}", "timeSince": "", "note": f"{count['node']} folder(s) and bookmark(s)"},
                {"kind": "snapshot", "label": "Snapshots", "state": f"{count['snapshot']}", "timeSince": "", "note": f"{count['snapshotByte']} byte(s)"},
                {"kind": "capture", "label": "Captures", "state": f"{count['capture']}", "timeSince": "", "note": f"{count['captureByte']} byte(s)"},
                {"kind": "extract", "label": "Extracts", "state": f"{count['extract']}", "timeSince": "", "note": f"{count['target']} target(s), {count['recipe']} recipe(s), {count['extractByte']} byte(s)"},
            ],
        }

    # ============================================================== the cloud

    @api(kind="query", description="the cloud: how many windows, tabs, tags, trees, bookmarks, snapshots and captures it holds (and in the trash), and the limits it keeps",
         result=returns("object", "{ cloud, count, limit }"))
    def cloudGet(self):
        return self.cloud.cloud_get()

    # ======================================================== windows and tabs

    @api(kind="query", description="the windows in their order, each with how many tabs it shows; then, asked, those in the trash (the latest trashed first)",
         params=[param("isTrashIncluded", "boolean", "the windows in the trash too", default=False)], result=returns("object", "{ windowList: [Window + tabCount] }"))
    def windowList(self, isTrashIncluded=False):
        return self.cloud.window_list(bool(isTrashIncluded))

    @api(kind="command", description="a window made, with the tabs it is given in their order (a window of the browser kept). an empty title: Window N",
         params=[param("title", "string", "what it is called", default=""), param("tabList", "array", TAB_LIST_SAYS, default=None),
                 param("groupList", "array", GROUP_LIST_SAYS, default=None), param("tagIdList", "array", "tags every tab is given", default=None), INDEX],
         result=returns("object", "{ window, tabList }"))
    def windowCreate(self, title="", tabList=None, groupList=None, tagIdList=None, index=None):
        return self.cloud.window_create(title, tabList, groupList, tagIdList, index)

    @api(kind="command", description="a window renamed", params=[WINDOW_ID, param("title", "string", "its new title", default=None)], result=returns("object", "{ window }"))
    def windowSet(self, windowId, title=None):
        return self.cloud.window_set(windowId, title)

    @api(kind="command", description="windows put at index among the windows, in the order named",
         params=[param("windowIdList", "array", "the windows"), INDEX], result=returns("object", "{ windowList }"))
    def windowMove(self, windowIdList, index=None):
        return self.cloud.window_move(windowIdList, index)

    @api(kind="query", description="the tabs out of the trash: of one window, or of every window (in the order of the windows); of one tag alone when one is named. a page at a time",
         params=[param("windowId", "string", "the window; absent: every window", default=None), param("tagId", "string", "the tag; absent: any", default=None), CURSOR, LIMIT],
         result=returns("object", "{ tabList, total, cursor }"))
    def tabList(self, windowId=None, tagId=None, cursor=None, limit=None):
        return self.cloud.tab_list(windowId, tagId, cursor, limit)

    @api(kind="command", description="tabs put into a window at index among those it shows, in their order",
         params=[WINDOW_ID, param("tabList", "array", TAB_LIST_SAYS), param("groupList", "array", GROUP_LIST_SAYS, default=None),
                 param("tagIdList", "array", "tags every tab is given", default=None), INDEX],
         result=returns("object", "{ tabList, window }"))
    def tabCreate(self, windowId, tabList, groupList=None, tagIdList=None, index=None):
        return self.cloud.tab_create(windowId, tabList, groupList, tagIdList, index)

    @api(kind="command", description="the title, the address or the note of a tab changed (what is absent is kept)",
         params=[param("tabId", "string", "the tab"), param("title", "string", "its title", default=None), param("url", "string", "its address", default=None),
                 param("note", "string", "a note of the reader's", default=None)],
         result=returns("object", "{ tab }"))
    def tabSet(self, tabId, title=None, url=None, note=None):
        return self.cloud.tab_set(tabId, title, url, note)

    @api(kind="command", description="tags given to tabs, and taken from them",
         params=[param("tabIdList", "array", "the tabs"), param("tagIdAddList", "array", "the tags given", default=None), param("tagIdRemoveList", "array", "the tags taken", default=None)],
         result=returns("object", "{ tabList }: the tabs that changed"))
    def tabTag(self, tabIdList, tagIdAddList=None, tagIdRemoveList=None):
        return self.cloud.tab_tag(tabIdList, tagIdAddList, tagIdRemoveList)

    @api(kind="command", description="tabs put into a window at index among those it shows, in the order named; a tab from another window leaves its group there",
         params=[param("tabIdList", "array", "the tabs"), WINDOW_ID, INDEX], result=returns("object", "{ tabList }: the tabs written"))
    def tabMove(self, tabIdList, windowId, index=None):
        return self.cloud.tab_move(tabIdList, windowId, index)

    # =============================================================== the trash

    @api(kind="command", description="windows (with their tabs) and tabs put in the trash",
         params=[param("windowIdList", "array", "the windows", default=None), param("tabIdList", "array", "the tabs", default=None)],
         result=returns("object", "{ windowIdList, tabIdList }: what went"))
    def trash(self, windowIdList=None, tabIdList=None):
        return self.cloud.trash(windowIdList, tabIdList)

    @api(kind="query", description="what the trash holds, the latest trashed first: windows (each with how many tabs it took, and, asked, those tabs) and tabs trashed alone",
         params=[param("isWindowTabIncluded", "boolean", "each window in the trash with its tabs (tabList)", default=False)],
         result=returns("object", "{ windowList, tabList }"))
    def trashList(self, isWindowTabIncluded=False):
        return self.cloud.trash_list(bool(isWindowTabIncluded))

    @api(kind="command", description="windows and tabs out of the trash: a tab back into its window (out of the trash with it when it is there too), or into windowIdTo at its end",
         params=[param("windowIdList", "array", "the windows", default=None), param("tabIdList", "array", "the tabs", default=None),
                 param("windowIdTo", "string", "the window the tabs go into", default=None)],
         result=returns("object", "{ windowList, tabList }: what came back"))
    def restore(self, windowIdList=None, tabIdList=None, windowIdTo=None):
        return self.cloud.restore(windowIdList, tabIdList, windowIdTo)

    @api(kind="command", description="windows and tabs in the trash removed for good: a window with every tab it holds. the captures of a tab that goes stay, and name no tab from then on",
         params=[param("windowIdList", "array", "the windows", default=None), param("tabIdList", "array", "the tabs", default=None)],
         result=returns("object", "{ windowIdList, tabIdList, captureDetachedCount }: what was removed, and how many captures name no tab now"))
    def remove(self, windowIdList=None, tabIdList=None):
        return self.cloud.remove(windowIdList, tabIdList)

    # =================================================================== tags

    @api(kind="query", description="the tags, by name", result=returns("object", "{ tagList }"))
    def tagList(self):
        return self.cloud.tag_list()

    @api(kind="command", description="a tag made; its name is its own among the tags",
         params=[param("name", "string", "its name"), param("color", "string", "its color: a name or #rrggbb", default="")], result=returns("object", "{ tag }"))
    def tagCreate(self, name, color=""):
        return self.cloud.tag_create(name, color)

    @api(kind="command", description="a tag renamed or colored", params=[param("tagId", "string", "the tag"), param("name", "string", "its name", default=None), param("color", "string", "its color", default=None)],
         result=returns("object", "{ tag }"))
    def tagSet(self, tagId, name=None, color=None):
        return self.cloud.tag_set(tagId, name, color)

    @api(kind="command", description="a tag removed, and taken from every tab", params=[param("tagId", "string", "the tag")], result=returns("object", "{ tagId, tabCount }"))
    def tagRemove(self, tagId):
        return self.cloud.tag_remove(tagId)

    # ========================================================= bookmark trees

    @api(kind="query", description="the bookmark trees in their order", result=returns("object", "{ treeList }"))
    def treeList(self):
        return self.cloud.tree_list()

    @api(kind="command", description="a bookmark tree made, holding its root folder alone. an empty name: Bookmarks N",
         params=[param("name", "string", "what it is called", default=""), INDEX], result=returns("object", "{ tree }"))
    def treeCreate(self, name="", index=None):
        return self.cloud.tree_create(name, index)

    @api(kind="command", description="a bookmark tree renamed", params=[TREE_ID, param("name", "string", "its new name", default=None)], result=returns("object", "{ tree }"))
    def treeSet(self, treeId, name=None):
        return self.cloud.tree_set(treeId, name)

    @api(kind="command", description="bookmark trees put at index among the trees", params=[param("treeIdList", "array", "the trees"), INDEX], result=returns("object", "{ treeList }"))
    def treeMove(self, treeIdList, index=None):
        return self.cloud.tree_move(treeIdList, index)

    @api(kind="command", execution="async", description="a bookmark tree removed with every folder and bookmark of it",
         params=[TREE_ID], result=returns("object", "{ treeId, nodeRemovedCount }"))
    def treeRemove(self, treeId):
        return self.cloud.tree_remove(treeId, self.context.job_progress_set)

    # ========================================================= bookmark nodes

    @api(kind="query", description="the folders and bookmarks of a tree (or of the subtree of one node, itself first) in the order a tree is read, each with its parentId; a page at a time. the root folder is the node whose parentId is ''",
         params=[TREE_ID, param("nodeId", "string", "the top of a subtree; absent: the whole tree", default=None), CURSOR, LIMIT],
         result=returns("object", "{ tree, nodeList, total, cursor }"))
    def nodeList(self, treeId, nodeId=None, cursor=None, limit=None):
        return self.cloud.node_list(treeId, nodeId, cursor, limit)

    @api(kind="command", description=f"a folder or a bookmark made in a folder at index among what it holds (kind: {' | '.join(NODE_KIND_LIST)})",
         params=[TREE_ID, param("parentId", "string", "the folder"), param("kind", "string", "folder | bookmark | separator"),
                 param("title", "string", "its title", default=""), param("url", "string", "its address (a bookmark)", default=""), INDEX],
         result=returns("object", "{ node }"))
    def nodeCreate(self, treeId, parentId, kind, title="", url="", index=None):
        return self.cloud.node_create(treeId, parentId, kind, title, url, index)

    @api(kind="command", description="the title (or the address, of a bookmark) of a node changed",
         params=[TREE_ID, param("nodeId", "string", "the node"), param("title", "string", "its title", default=None), param("url", "string", "its address", default=None)],
         result=returns("object", "{ node }"))
    def nodeSet(self, treeId, nodeId, title=None, url=None):
        return self.cloud.node_set(treeId, nodeId, title, url)

    @api(kind="command", description="folders (with what they hold) and bookmarks put into a folder at index among what it holds, in the order named; into a folder of another tree when treeIdTo is named",
         params=[TREE_ID, param("nodeIdList", "array", "the nodes"), param("parentId", "string", "the folder they go into"), INDEX,
                 param("treeIdTo", "string", "the tree of that folder; absent: the same tree", default=None)],
         result=returns("object", "{ nodeList, movedCount? }"))
    def nodeMove(self, treeId, nodeIdList, parentId, index=None, treeIdTo=None):
        return self.cloud.node_move(treeId, nodeIdList, parentId, index, treeIdTo)

    @api(kind="command", description="folders (with what they hold) and bookmarks removed for good",
         params=[TREE_ID, param("nodeIdList", "array", "the nodes")], result=returns("object", "{ nodeIdList, removedCount }"))
    def nodeRemove(self, treeId, nodeIdList):
        return self.cloud.node_remove(treeId, nodeIdList)

    @api(kind="command", description="folders and bookmarks put into a tree at once (a part of a browser's bookmarks, sent in parts of 500): each item { key, kind, title, url?, timeAddMs? } goes into the item of its parentKey, into the folder of its parentId (at its end), or else into the folder parentId of the call at index, in their order",
         params=[TREE_ID, param("parentId", "string", "the folder the top items go into"), param("nodeList", "array", "the items, a folder before what it holds"), INDEX],
         result=returns("object", "{ idByKey, count, tree }"))
    def nodeImport(self, treeId, parentId, nodeList, index=None):
        return self.cloud.node_import(treeId, parentId, nodeList, index)

    # ============================================================== snapshots

    @api(kind="query", description="the snapshots kept, the latest taken first; a page at a time", params=[CURSOR, LIMIT],
         result=returns("object", "{ snapshotList, total, cursor, keepCountMax, byteTotal }"))
    def snapshotList(self, cursor=None, limit=None):
        return self.cloud.snapshot_list(cursor, limit)

    @api(kind="command", description="a snapshot about to be kept: a signed address its bytes are put to (the gzip of the json of the snapshot); snapshotUploadEnd keeps it once they are there",
         params=[param("sizeStoredByte", "integer", "the size of the gzip"), param("sizeByte", "integer", "the size of the json", default=0),
                 param("timeTakeMs", "integer", "when the browser took it", default=0), param("zoneMin", "integer", "the zone it was taken in, in minutes (+09:00: 540)", default=0),
                 param("label", "string", "what it is", default=""), param("deviceName", "string", "the machine it was taken on", default=""),
                 param("browser", "string", "the browser it was taken in", default=""), param("windowCount", "integer", "how many windows it holds", default=0),
                 param("tabCount", "integer", "how many tabs it holds", default=0), param("snapshotIdLocal", "string", "its id in the browser", default="")],
         result=returns("object", "{ snapshot, upload: { url, method, headerMap } }"))
    def snapshotUploadStart(self, sizeStoredByte, sizeByte=0, timeTakeMs=0, zoneMin=0, label="", deviceName="", browser="", windowCount=0, tabCount=0, snapshotIdLocal=""):
        return self.cloud.snapshot_upload_start(sizeStoredByte, sizeByte, timeTakeMs, zoneMin, label, deviceName, browser, windowCount, tabCount, snapshotIdLocal)

    @api(kind="command", description="a snapshot whose bytes reached the address kept; the oldest beyond what a cloud keeps (not pinned) removed",
         params=[param("snapshotId", "string", "the snapshot")], result=returns("object", "{ snapshot, removedSnapshotIdList }"))
    def snapshotUploadEnd(self, snapshotId):
        return self.cloud.snapshot_upload_end(snapshotId)

    @api(kind="query", description="a snapshot kept, and a signed address its bytes are read from (gzip of its json)",
         params=[param("snapshotId", "string", "the snapshot")], result=returns("object", "{ snapshot, url }"))
    def snapshotGet(self, snapshotId):
        return self.cloud.snapshot_get(snapshotId)

    @api(kind="query", description="what a snapshot holds (its json), read here: for a snapshot up to the size said in limit.snapshotReadMax",
         params=[param("snapshotId", "string", "the snapshot")], result=returns("object", "{ snapshot, content }"))
    def snapshotContentGet(self, snapshotId):
        return self.cloud.snapshot_content_get(snapshotId)

    @api(kind="command", description="the label of a snapshot changed, or it pinned (a pinned snapshot is never removed to make room)",
         params=[param("snapshotId", "string", "the snapshot"), param("label", "string", "what it is", default=None), param("isPinned", "boolean", "kept whatever comes after", default=None)],
         result=returns("object", "{ snapshot }"))
    def snapshotSet(self, snapshotId, label=None, isPinned=None):
        return self.cloud.snapshot_set(snapshotId, label, isPinned)

    @api(kind="command", description="snapshots removed", params=[param("snapshotIdList", "array", "the snapshots")], result=returns("object", "{ snapshotIdList }"))
    def snapshotRemove(self, snapshotIdList):
        return self.cloud.snapshot_remove(snapshotIdList)

    # =============================================================== captures

    @api(kind="query", description="the captures kept (a page as it was at one time, each with the tab of the cloud it is a capture of, when it names one), the latest captured first; those of one tab, or those of no tab, when asked; a page at a time",
         params=[param("tabId", "string", "the tab whose captures are asked; absent: every capture", default=None),
                 param("isUnattached", "boolean", "the captures of no tab alone", default=False), CURSOR, LIMIT],
         result=returns("object", "{ captureList: [Capture + tab], total, cursor, countMax, countTotal, byteTotal }"))
    def captureList(self, tabId=None, isUnattached=False, cursor=None, limit=None):
        return self.cloud.capture_list(tabId, bool(isUnattached), cursor, limit)

    @api(kind="command", description="a capture about to be kept: a signed address its bytes are put to (the page as one file, gzip); captureUploadEnd keeps it once they are there. it is a capture of the tab named, or of none",
         params=[param("url", "string", "the address of the page"), param("title", "string", "the title of the page", default=""),
                 param("sizeStoredByte", "integer", "the size of the gzip", default=0), param("sizeByte", "integer", "the size of the page", default=0),
                 param("timeCaptureMs", "integer", "when the page was captured", default=0), param("zoneMin", "integer", "the zone it was captured in, in minutes (+09:00: 540)", default=0),
                 param("tabId", "string", "the tab of the cloud it is a capture of; absent: none", default=None),
                 param("contentType", "string", "the type of the page kept (text/html when absent)", default=""),
                 param("sha256", "string", "the sha-256 of the page, hex", default=""), param("engine", "string", "what captured it, with its version", default=""),
                 param("note", "string", "a note of the reader's", default="")],
         result=returns("object", "{ capture, upload: { url, method, headerMap } }"))
    def captureUploadStart(self, url, title="", sizeStoredByte=0, sizeByte=0, timeCaptureMs=0, zoneMin=0, tabId=None, contentType="", sha256="", engine="", note=""):
        return self.cloud.capture_upload_start(url, title, sizeStoredByte, sizeByte, timeCaptureMs, zoneMin, tabId, contentType, sha256, engine, note)

    @api(kind="command", description="a capture whose bytes reached the address kept",
         params=[param("captureId", "string", "the capture")], result=returns("object", "{ capture }"))
    def captureUploadEnd(self, captureId):
        return self.cloud.capture_upload_end(captureId)

    @api(kind="query", description="a capture kept, and a signed address its bytes are read from (gzip of the page)",
         params=[param("captureId", "string", "the capture")], result=returns("object", "{ capture, url }"))
    def captureGet(self, captureId):
        return self.cloud.capture_get(captureId)

    @api(kind="command", description="the title or the note of a capture changed (what is absent is kept)",
         params=[param("captureId", "string", "the capture"), param("title", "string", "its title", default=None), param("note", "string", "a note of the reader's", default=None)],
         result=returns("object", "{ capture }"))
    def captureSet(self, captureId, title=None, note=None):
        return self.cloud.capture_set(captureId, title, note)

    @api(kind="command", description="captures given to a tab of the cloud (each is a capture of that tab from then on), or to none when no tab is named",
         params=[param("captureIdList", "array", "the captures"), param("tabId", "string", "the tab; absent: none", default=None)],
         result=returns("object", "{ captureList }"))
    def captureAttach(self, captureIdList, tabId=None):
        return self.cloud.capture_attach(captureIdList, tabId)

    @api(kind="command", description="captures removed, with their bytes", params=[param("captureIdList", "array", "the captures")], result=returns("object", "{ captureIdList }"))
    def captureRemove(self, captureIdList):
        return self.cloud.capture_remove(captureIdList)

    # ========================================================= page extraction

    @api(kind="query", description="the targets of page extraction (a target is a kind of page: the chats of one site), by name, each with how many recipes it holds and how many of them are proven",
         result=returns("object", "{ targetList: [Target + recipeCount, recipeProvenCount], countMax }"))
    def targetList(self):
        return self.cloud.extract.target_list()

    @api(kind="command", description="a target made; its name is its own among the targets",
         params=[param("name", "string", "its name"), param("description", "string", "what kind of page it is", default=""),
                 param("urlPatternList", "array", "the addresses its pages have, a * for any run of characters (https://chatgpt.com/*)", default=None), ZONE_MIN],
         result=returns("object", "{ target }"))
    def targetCreate(self, name, description="", urlPatternList=None, zoneMin=0):
        return self.cloud.extract.target_create(name, description, urlPatternList, zoneMin)

    @api(kind="command", description="the name, the description or the addresses of a target changed (what is absent is kept)",
         params=[TARGET_ID, param("name", "string", "its name", default=None), param("description", "string", "what kind of page it is", default=None),
                 param("urlPatternList", "array", "the addresses its pages have", default=None)],
         result=returns("object", "{ target }"))
    def targetSet(self, targetId, name=None, description=None, urlPatternList=None):
        return self.cloud.extract.target_set(targetId, name, description, urlPatternList)

    @api(kind="command", description="a target removed with every recipe under it; the extracts those found stay", params=[TARGET_ID],
         result=returns("object", "{ targetId, recipeRemovedCount }"))
    def targetRemove(self, targetId):
        return self.cloud.extract.target_remove(targetId)

    @api(kind="query", description="the recipes (how the content of the pages of a target is found), the latest made first, each with its state (draft | proven), the history of that state and its latest runs, without what it says (recipeGet); of one target when asked",
         params=[param("targetId", "string", "the target; absent: every recipe", default=None)], result=returns("object", "{ recipeList, countMax }"))
    def recipeList(self, targetId=None):
        return self.cloud.extract.recipe_list(targetId)

    @api(kind="query", description="a recipe with what it says (content)", params=[RECIPE_ID], result=returns("object", "{ recipe: Recipe + content }"))
    def recipeGet(self, recipeId):
        return self.cloud.extract.recipe_get(recipeId)

    @api(kind="command", description=f"a recipe made under a target, a draft. content is the recipe itself: data a client reads, never code (by: {' | '.join(RECIPE_BY_LIST)})",
         params=[TARGET_ID, param("name", "string", "what it is called"), param("content", "object", "the recipe"),
                 param("description", "string", "what pages it is for and what it finds", default=""), param("pageUrl", "string", "the address of the page it was written for", default=""),
                 param("by", "string", "who wrote it: assistant | person", default="person"), param("model", "string", "the model that wrote it, when an assistant did", default=""), ZONE_MIN],
         result=returns("object", "{ recipe }"))
    def recipeCreate(self, targetId, name, content, description="", pageUrl="", by="person", model="", zoneMin=0):
        return self.cloud.extract.recipe_create(targetId, name, content, description, pageUrl, by, model, zoneMin)

    @api(kind="command", description="the name, the description, the page or the target of a recipe changed; what it says (content) changed, a version more: refused (-8, reason proven) for a proven recipe, which is set back to draft first",
         params=[RECIPE_ID, param("name", "string", "what it is called", default=None), param("description", "string", "what it is for", default=None),
                 param("content", "object", "the recipe", default=None), param("pageUrl", "string", "the page it was written for", default=None),
                 param("targetId", "string", "the target it goes under", default=None)],
         result=returns("object", "{ recipe }"))
    def recipeSet(self, recipeId, name=None, description=None, content=None, pageUrl=None, targetId=None):
        return self.cloud.extract.recipe_set(recipeId, name, description, content, pageUrl, targetId)

    @api(kind="command", description="a run of a recipe on a capture told (the client runs it; the cloud keeps what came of it): of the version the recipe has now, on a capture that is there. the latest runs are kept; a recipe is proven by its latest one",
         params=[RECIPE_ID, param("version", "integer", "the version that was run"), param("captureId", "string", "the capture it was run on"),
                 param("isPassed", "boolean", "whether its check passed"), param("messageCount", "integer", "how many messages it found", default=0),
                 param("coveragePermille", "integer", "the share of the words it covered, in thousandths", default=0),
                 param("lostCount", "integer", "how many words a message shows that were not written", default=0),
                 param("text", "string", "the check as it was told", default=""), ZONE_MIN],
         result=returns("object", "{ recipe, run }"))
    def recipeRunKeep(self, recipeId, version, captureId, isPassed, messageCount=0, coveragePermille=0, lostCount=0, text="", zoneMin=0):
        return self.cloud.extract.recipe_run_keep(recipeId, version, captureId, isPassed, messageCount, coveragePermille, lostCount, text, zoneMin)

    @api(kind="command", description=f"a recipe proven, or set back to draft ({' | '.join(RECIPE_STATE_LIST)}). proven: only when its latest run told is of the version it has now and passed (-8 with reason notRun | runStale | runFailed otherwise); the capture of that run is what it was proven on",
         params=[RECIPE_ID, param("state", "string", "draft | proven"), param("note", "string", "why", default=""),
                 param("by", "string", "who says so: assistant | person", default="person"), ZONE_MIN],
         result=returns("object", "{ recipe }"))
    def recipeStateSet(self, recipeId, state, note="", by="person", zoneMin=0):
        return self.cloud.extract.recipe_state_set(recipeId, state, note, by, zoneMin)

    @api(kind="command", description="recipes removed; the extracts they found stay", params=[param("recipeIdList", "array", "the recipes")], result=returns("object", "{ recipeIdList }"))
    def recipeRemove(self, recipeIdList):
        return self.cloud.extract.recipe_remove(recipeIdList)

    @api(kind="query", description="the extracts kept (what was found on a capture), the latest made first, each with the capture and the recipe it names when those are there; those of one capture when asked; a page at a time",
         params=[param("captureId", "string", "the capture whose extracts are asked; absent: every extract", default=None), CURSOR, LIMIT],
         result=returns("object", "{ extractList: [Extract + capture, recipe], total, cursor, countMax, countTotal, byteTotal }"))
    def extractList(self, captureId=None, cursor=None, limit=None):
        return self.cloud.extract.extract_list(captureId, cursor, limit)

    @api(kind="command", description="what was found on a capture kept: content is " + EXTRACT_CONTENT_SAYS + f". found by a recipe (which is named) or written by an assistant or a person (by: {' | '.join(EXTRACT_BY_LIST)})",
         params=[param("content", "object", "what was found"), param("captureId", "string", "the capture it is of; absent: none", default=None),
                 param("recipeId", "string", "the recipe that found it; absent: none", default=None), param("recipeVersion", "integer", "the version of the recipe", default=0),
                 param("by", "string", "recipe | assistant | person", default="recipe"), param("model", "string", "the model that wrote it, when an assistant did", default=""),
                 param("title", "string", "its title; absent: that of the content, then of the capture", default=""), param("note", "string", "a note of the reader's", default=""),
                 param("isCheckPassed", "boolean", "whether the check of it passed", default=False), param("checkText", "string", "the check as it was told", default=""), ZONE_MIN],
         result=returns("object", "{ extract }"))
    def extractKeep(self, content, captureId=None, recipeId=None, recipeVersion=0, by="recipe", model="", title="", note="", isCheckPassed=False, checkText="", zoneMin=0):
        return self.cloud.extract.extract_keep(content, captureId, recipeId, recipeVersion, by, model, title, note, isCheckPassed, checkText, zoneMin)

    @api(kind="query", description="an extract and what it holds", params=[EXTRACT_ID], result=returns("object", "{ extract, content }"))
    def extractGet(self, extractId):
        return self.cloud.extract.extract_get(extractId)

    @api(kind="command", description="the title or the note of an extract changed (what is absent is kept)",
         params=[EXTRACT_ID, param("title", "string", "its title", default=None), param("note", "string", "a note of the reader's", default=None)],
         result=returns("object", "{ extract }"))
    def extractSet(self, extractId, title=None, note=None):
        return self.cloud.extract.extract_set(extractId, title, note)

    @api(kind="command", description="extracts removed, with what they hold", params=[param("extractIdList", "array", "the extracts")], result=returns("object", "{ extractIdList }"))
    def extractRemove(self, extractIdList):
        return self.cloud.extract.extract_remove(extractIdList)

    # ================================================================= search

    @api(kind="query", description=f"things whose title or address holds what is asked anywhere in it, char by char ({', '.join(KIND_SEARCH_LIST)}); snapshots are never searched. -4 while the account has no index (text-index) or its engine is away",
         params=[param("query", "string", "what is looked for"), param("kindList", "array", "the kinds looked among; absent: all", default=None),
                 param("isTrashIncluded", "boolean", "what is in the trash too", default=False), param("limit", "integer", "how many hits at most (20 when absent)", default=None),
                 param("offset", "integer", "how many hits to pass over", default=0)],
         result=returns("object", "{ hitList: [{ kind, id, item, matchList, window? | tree? parent? }], total, isMore }"))
    def search(self, query, kindList=None, isTrashIncluded=False, limit=None, offset=0):
        return self.cloud.search(query, kindList, isTrashIncluded, limit, offset)

    @api(kind="command", execution="async", description="the index of the cloud made again from what it keeps (after the index was lost, or was away for long)",
         result=returns("object", "{ docCount }"))
    def indexSync(self):
        return self.cloud.index_sync(self.context.job_progress_set)
