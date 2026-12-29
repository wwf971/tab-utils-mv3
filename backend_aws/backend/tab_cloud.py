# THE TAB CLOUD OF ONE ACCOUNT: windows of tabs kept away from the browser (with a trash), tags,
# bookmark trees, snapshots of the whole browser kept as backups, captures of pages (a page as it
# was at one time, kept as one file). START READING HERE: what each
# thing is, what a call does with it, what it refuses. the script (tab_cloud_service.py) declares
# the apis and asks a Cloud; the rows are tab_cloud_row.py; search is tab_cloud_index.py.
#
# what it is handed:
#   db        the table (storage_db.Db on aws; aws_utils.remote_local_util.LocalDb on this machine)
#   bucket    the bucket of snapshots and captures (storage_s3.Bucket; LocalBucket): put, head, delete,
#             url_put (a signed address a client uploads to), url_get (one it reads from)
#   config    the limits (config_gen.service_config_build)
#   sid       the cloud: the service id of the instance of the account
#   indexer   tab_cloud_index.CloudIndexer of the cloud
#
# THE ORDER of windows, of the tabs of a window, of the trees, of the things of a bookmark folder
# is a rank kept on each (tab_cloud_rank.py); what is made is ranked where it is put, what is
# moved is given a rank between its new neighbours, nothing else is written.
#
# THE TRASH holds windows and tabs: a window trashed takes its tabs with it (each keeps its own
# state, so restoring the window brings back the tabs that were in it when it went); a tab
# trashed alone stays in its window, out of sight. only what is in the trash is removed for good.
# bookmarks have no trash, as a browser has none.
#
# A CAPTURE is a page as it was at one time: its address, its title, when it was captured (with
# the zone), and the page itself as one file (gzip, in the bucket). it stands on its own: nothing
# else is needed to read it. it MAY name one tab of the cloud it is a capture of (a tab has any
# number of them): the tab does not keep it. a tab removed for good leaves its captures, which
# then name no tab; a capture is given to another tab, or to none, when asked, and is removed only
# when asked.
#
# PAGE EXTRACTION (the content found on a captured page: targets, recipes, extracts) is kept beside
# the captures and is a part of its own: tab_cloud_extract.py, reached as cloud.extract.
#
# every answer of a method is a plain value; a refusal is a ServiceError (code, message, data).

import gzip
import json

from service_define import ServiceError
from tab_cloud_extract import Extract
from tab_cloud_index import doc_build, doc_id
from tab_cloud_rank import rank_list_between, rank_move
from tab_cloud_row import (
    CAPTURE_CONTENT_TYPE, CAPTURE_KEPT, CAPTURE_PAGE_TYPE, CAPTURE_PREFIX, CAPTURE_UPLOADING, ENGINE_LENGTH_MAX,
    GROUP_COLOR_LIST, KIND_NODE, KIND_SEARCH_LIST, KIND_TAB, KIND_TAG, KIND_TREE, KIND_WINDOW, LABEL_LENGTH_MAX, MIME_REGEX, NAME_LENGTH_MAX,
    NODE_BOOKMARK, NODE_FOLDER, NODE_KIND_LIST, NOTE_LENGTH_MAX, SHA256_REGEX, SK_CAPTURE, SK_CLOUD, SK_NODE, SK_SNAPSHOT, SK_TAB, SK_TAG,
    SK_TREE, SK_WINDOW, SNAPSHOT_CONTENT_TYPE, SNAPSHOT_KEPT, SNAPSHOT_PREFIX, SNAPSHOT_UPLOADING, TITLE_LENGTH_MAX, URL_LENGTH_MAX,
    capture_key, capture_public, color_take, count_take, id_list_take, id_take, index_take, node_public, pk_cloud, pk_tree, refuse,
    sk_capture, sk_node, sk_snapshot, sk_tab, sk_tag, sk_tree, sk_window, snapshot_key, snapshot_public, tab_public, tag_public,
    text_take, time_ms_take, tree_public, url_take, window_public, zone_min_take,
)

# an upload of a snapshot not ended within this is forgotten (its row and whatever reached the bucket)
SNAPSHOT_UPLOAD_FORGET_MS = 6 * 3600 * 1000
# the same for an upload of a capture
CAPTURE_UPLOAD_FORGET_MS = 6 * 3600 * 1000
KEY_LENGTH_MAX = 64
FAVICON_LENGTH_MAX = 4000


def not_found(what, data=None):
    raise ServiceError(-3, f"no such {what}", data)


def limit_hit(message, limit, count_max):
    raise ServiceError(-10, message, {"limit": limit, "countMax": count_max})


def by_rank(row):
    return (row.get("rank") or "", row.get("timeCreateMs") or 0)


class Cloud:
    def __init__(self, db, bucket, config, sid, owner_id, time_ms, indexer, id_make, id_time_make, log=None):
        self.db = db
        self.bucket = bucket
        self.config = config
        self.limit = config["limit"]
        self.sid = sid
        self.owner_id = owner_id
        self.time_ms = int(time_ms)
        self.indexer = indexer
        # id_make(): a random id; id_time_make(): an id that sorts by the time it was made (snapshots)
        self.id_make = id_make
        self.id_time_make = id_time_make
        self.log = log or (lambda level, message: None)
        self.pk = pk_cloud(sid)
        # targets, recipes and extracts of page extraction
        self.extract = Extract(self)

    # ================================================================ pieces

    def rows(self, prefix):
        return self.db.query(self.pk, prefix)

    def row(self, sk, what, data=None):
        found = self.db.get(self.pk, sk)
        if found is None:
            not_found(what, data)
        return found

    def written(self, row, **patch):
        """a row as it is written again: the patch, a revision more, the time it changed."""
        out = dict(row)
        out.update(patch)
        out["revision"] = int(row.get("revision") or 0) + 1
        out["timeChangeMs"] = self.time_ms
        return out

    def batch_count_max(self):
        return int(self.limit["batchCountMax"])

    def put_list(self, row_list):
        if row_list:
            self.db.batch_put(row_list)

    # ================================================================ the cloud

    def create(self):
        if self.db.get(self.pk, SK_CLOUD) is None:
            self.db.batch_put([{"pk": self.pk, "sk": SK_CLOUD, "sid": self.sid, "ownerId": self.owner_id, "timeCreateMs": self.time_ms}])

    def cloud_get(self):
        """what the cloud holds, counted, and the limits it keeps."""
        row_list = self.db.query(self.pk, "")
        cloud = next((row for row in row_list if row["sk"] == SK_CLOUD), None) or {}
        window_list = [row for row in row_list if row["sk"].startswith(SK_WINDOW)]
        trashed_window_set = {row["windowId"] for row in window_list if row.get("timeTrashMs")}
        tab_list = [row for row in row_list if row["sk"].startswith(SK_TAB)]
        tree_list = [row for row in row_list if row["sk"].startswith(SK_TREE)]
        snapshot_list = [row for row in row_list if row["sk"].startswith(SK_SNAPSHOT) and row.get("state") == SNAPSHOT_KEPT]
        capture_list = [row for row in row_list if row["sk"].startswith(SK_CAPTURE) and row.get("state") == CAPTURE_KEPT]
        return {
            "cloud": {"sid": self.sid, "timeCreateMs": cloud.get("timeCreateMs") or 0},
            "count": {
                "window": len(window_list) - len(trashed_window_set),
                "windowTrashed": len(trashed_window_set),
                "tab": len([row for row in tab_list if not row.get("timeTrashMs") and row["windowId"] not in trashed_window_set]),
                "tabTrashed": len([row for row in tab_list if row.get("timeTrashMs") or row["windowId"] in trashed_window_set]),
                "tag": len([row for row in row_list if row["sk"].startswith(SK_TAG)]),
                "tree": len(tree_list),
                "node": sum(int(row.get("nodeCount") or 0) for row in tree_list),
                "snapshot": len(snapshot_list),
                "snapshotByte": sum(int(row.get("sizeStoredByte") or 0) for row in snapshot_list),
                "capture": len(capture_list),
                "captureByte": sum(int(row.get("sizeStoredByte") or 0) for row in capture_list),
                **self.extract.count_get(),
            },
            "limit": dict(self.limit),
        }

    def remove_all(self):
        """everything of the cloud: its rows, the nodes of its trees, its snapshots, its captures, its index."""
        for tree in self.rows(SK_TREE):
            self.tree_rows_remove(tree["treeId"])
        self.bucket.delete_prefix(f"{SNAPSHOT_PREFIX}{self.sid}/")
        self.bucket.delete_prefix(f"{CAPTURE_PREFIX}{self.sid}/")
        self.extract.remove_all()
        cursor = None
        while True:
            key_list, cursor = self.db.query_key_page(self.pk, 500, cursor)
            if key_list:
                self.db.batch_delete(key_list)
            if not cursor:
                break
        self.indexer.remove()

    # ============================================================ the index

    def doc_window(self, row):
        return {"docId": doc_id(KIND_WINDOW, row["windowId"]), "doc": doc_build(KIND_WINDOW, row, "", bool(row.get("timeTrashMs"))), "version": int(row.get("revision") or 1)}

    def doc_tab(self, row, is_window_trashed=False):
        is_trashed = bool(row.get("timeTrashMs")) or is_window_trashed
        return {"docId": doc_id(KIND_TAB, row["tabId"]), "doc": doc_build(KIND_TAB, row, row["windowId"], is_trashed), "version": int(row.get("revision") or 1)}

    def doc_tag(self, row):
        return {"docId": doc_id(KIND_TAG, row["tagId"]), "doc": doc_build(KIND_TAG, row), "version": int(row.get("revision") or 1)}

    def doc_tree(self, row):
        return {"docId": doc_id(KIND_TREE, row["treeId"]), "doc": doc_build(KIND_TREE, row), "version": int(row.get("revision") or 1)}

    def doc_node(self, tree_id, row):
        return {"docId": doc_id(KIND_NODE, row["nodeId"]), "doc": doc_build(KIND_NODE, row, tree_id), "version": int(row.get("revision") or 1)}

    # ========================================================== windows and tabs

    def window_rows(self):
        return self.rows(SK_WINDOW)

    def tab_rows(self):
        return self.rows(SK_TAB)

    def window_live_get(self, window_id):
        window = self.row(sk_window(id_take(window_id, "windowId")), "window", {"windowId": window_id})
        if window.get("timeTrashMs"):
            raise ServiceError(-8, "the window is in the trash: restore it first", {"reason": "windowTrashed", "windowId": window_id})
        return window

    def window_list(self, is_trash_included=False):
        """the windows in their order, each with how many tabs it shows; then (asked) those in the
        trash, the latest trashed first."""
        tab_count_by_window = {}
        for tab in self.tab_rows():
            if not tab.get("timeTrashMs"):
                tab_count_by_window[tab["windowId"]] = tab_count_by_window.get(tab["windowId"], 0) + 1
        window_list = self.window_rows()
        live_list = sorted([row for row in window_list if not row.get("timeTrashMs")], key=by_rank)
        out = [window_public(row, tab_count_by_window.get(row["windowId"], 0)) for row in live_list]
        if is_trash_included:
            trash_list = sorted([row for row in window_list if row.get("timeTrashMs")], key=lambda row: -int(row["timeTrashMs"]))
            out += [window_public(row, tab_count_by_window.get(row["windowId"], 0)) for row in trash_list]
        return {"windowList": out}

    def tag_id_list_check(self, tag_id_list):
        tag_id_list = id_list_take(tag_id_list, "tagIdList", self.batch_count_max(), is_empty_allowed=True)
        if tag_id_list:
            row_by_key = self.db.batch_get([(self.pk, sk_tag(one)) for one in tag_id_list])
            missing = [one for one in tag_id_list if (self.pk, sk_tag(one)) not in row_by_key]
            if missing:
                not_found("tag", {"tagIdList": missing})
        return tag_id_list

    def group_list_take(self, group_list, window):
        """the groups of the tabs a call gives ([{ key, title, color, isCollapsed }]) -> (the groups
        of the window with them, { key: groupId })."""
        if group_list is None:
            group_list = []
        if not isinstance(group_list, list):
            refuse("groupList is a list of { key, title, color, isCollapsed }")
        held = list((window or {}).get("groupList") or [])
        group_id_by_key = {}
        for group in group_list:
            if not isinstance(group, dict):
                refuse("a group is { key, title, color, isCollapsed }")
            key = text_take(group.get("key"), "group key", KEY_LENGTH_MAX, is_empty_allowed=False)
            color = group.get("color") or "grey"
            if color not in GROUP_COLOR_LIST:
                refuse(f"the color of a group is one of {', '.join(GROUP_COLOR_LIST)}")
            group_id = self.id_make()
            group_id_by_key[key] = group_id
            held.append({"groupId": group_id, "title": text_take(group.get("title"), "group title", NAME_LENGTH_MAX), "color": color, "isCollapsed": bool(group.get("isCollapsed"))})
        return held, group_id_by_key

    def tab_row_make(self, item, window_id, rank, group_id_by_key, tag_id_list):
        if not isinstance(item, dict):
            refuse("a tab is { url, title, favIconUrl?, isPinned?, groupKey? }")
        favicon = item.get("favIconUrl") or ""
        if not isinstance(favicon, str) or len(favicon) > FAVICON_LENGTH_MAX or favicon.startswith("data:"):
            # a picture written into its address is the browser's to keep; the cloud keeps addresses
            favicon = ""
        group_key = item.get("groupKey") or ""
        if group_key and group_key not in group_id_by_key:
            refuse("a tab names a group (groupKey) the call does not give", {"groupKey": group_key})
        tab_id = self.id_make()
        return {
            "pk": self.pk, "sk": sk_tab(tab_id), "tabId": tab_id, "windowId": window_id,
            "url": url_take(item.get("url")), "title": text_take(item.get("title"), "title", TITLE_LENGTH_MAX),
            "favIconUrl": favicon, "isPinned": bool(item.get("isPinned")), "groupId": group_id_by_key.get(group_key, ""),
            "tagIdList": list(tag_id_list), "note": text_take(item.get("note"), "note", NOTE_LENGTH_MAX), "rank": rank,
            "timeCreateMs": self.time_ms, "timeChangeMs": self.time_ms, "timeTrashMs": 0, "revision": 1,
        }

    def tab_list_take(self, tab_list):
        if not isinstance(tab_list, list):
            refuse("tabList is a list of tabs")
        if len(tab_list) > self.batch_count_max():
            limit_hit(f"one call gives {self.batch_count_max()} tabs at most", "batchCountMax", self.batch_count_max())
        return tab_list

    def tab_count_check(self, adding):
        count = len(self.tab_rows())
        if count + adding > int(self.limit["tabCountMax"]):
            limit_hit(f"a cloud keeps {self.limit['tabCountMax']} tabs at most (the trash counts)", "tabCountMax", int(self.limit["tabCountMax"]))

    def window_create(self, title="", tab_list=None, group_list=None, tag_id_list=None, index=None):
        """a window, with the tabs it is given in their order (a window of the browser kept)."""
        tab_list = self.tab_list_take(tab_list or [])
        index = index_take(index)
        window_list = self.window_rows()
        if len(window_list) >= int(self.limit["windowCountMax"]):
            limit_hit(f"a cloud keeps {self.limit['windowCountMax']} windows at most (the trash counts)", "windowCountMax", int(self.limit["windowCountMax"]))
        self.tab_count_check(len(tab_list))
        tag_id_list = self.tag_id_list_check(tag_id_list)
        title = text_take(title, "title", TITLE_LENGTH_MAX) or f"Window {len(window_list) + 1}"
        live_list = sorted([row for row in window_list if not row.get("timeTrashMs")], key=by_rank)
        window_id = self.id_make()
        rank_by_id = rank_move([row["windowId"] for row in live_list], self.rank_of(live_list, "windowId"), [window_id], index)
        group_held, group_id_by_key = self.group_list_take(group_list, None)
        window = {
            "pk": self.pk, "sk": sk_window(window_id), "windowId": window_id, "title": title, "rank": rank_by_id.pop(window_id),
            "groupList": group_held, "timeCreateMs": self.time_ms, "timeChangeMs": self.time_ms, "timeTrashMs": 0, "revision": 1,
        }
        rank_list = rank_list_between("", "", len(tab_list))
        tab_row_list = [self.tab_row_make(item, window_id, rank_one, group_id_by_key, tag_id_list) for item, rank_one in zip(tab_list, rank_list)]
        rewritten = [self.written(row, rank=rank_by_id[row["windowId"]]) for row in live_list if row["windowId"] in rank_by_id]
        self.put_list([window] + tab_row_list + rewritten)
        self.indexer.follow([self.doc_window(window)] + [self.doc_tab(row) for row in tab_row_list])
        return {"window": window_public(window, len(tab_row_list)), "tabList": [tab_public(row) for row in tab_row_list]}

    def tab_create(self, window_id, tab_list, group_list=None, tag_id_list=None, index=None):
        """tabs put into a window, at index among those it shows (absent: at its end)."""
        tab_list = self.tab_list_take(tab_list)
        if not tab_list:
            refuse("tabList names at least one tab")
        index = index_take(index)
        window = self.window_live_get(window_id)
        self.tab_count_check(len(tab_list))
        tag_id_list = self.tag_id_list_check(tag_id_list)
        group_held, group_id_by_key = self.group_list_take(group_list, window)
        live_list = sorted([row for row in self.tab_rows() if row["windowId"] == window_id and not row.get("timeTrashMs")], key=by_rank)
        key_list = [f"new{position}" for position in range(len(tab_list))]
        rank_by_id = rank_move([row["tabId"] for row in live_list], self.rank_of(live_list, "tabId"), key_list, index)
        tab_row_list = [self.tab_row_make(item, window_id, rank_by_id[key], group_id_by_key, tag_id_list) for item, key in zip(tab_list, key_list)]
        rewritten = [self.written(row, rank=rank_by_id[row["tabId"]]) for row in live_list if row["tabId"] in rank_by_id]
        window_new = self.written(window, groupList=group_held) if group_id_by_key else None
        self.put_list(tab_row_list + rewritten + ([window_new] if window_new else []))
        self.indexer.follow([self.doc_tab(row) for row in tab_row_list])
        return {"tabList": [tab_public(row) for row in tab_row_list], "window": window_public(window_new or window, len(live_list) + len(tab_row_list))}

    @staticmethod
    def rank_of(row_list, id_key):
        rank_by_id = {row[id_key]: row.get("rank") for row in row_list}
        return lambda one: rank_by_id.get(one)

    def window_set(self, window_id, title=None):
        window = self.row(sk_window(id_take(window_id, "windowId")), "window", {"windowId": window_id})
        patch = {}
        if title is not None:
            patch["title"] = text_take(title, "title", TITLE_LENGTH_MAX, is_empty_allowed=False)
        window_new = self.written(window, **patch)
        self.put_list([window_new])
        self.indexer.follow([self.doc_window(window_new)])
        return {"window": window_public(window_new)}

    def window_move(self, window_id_list, index=None):
        """windows put at index among the windows (absent: at the end), in the order named."""
        window_id_list = id_list_take(window_id_list, "windowIdList", self.batch_count_max())
        index = index_take(index)
        live_list = sorted([row for row in self.window_rows() if not row.get("timeTrashMs")], key=by_rank)
        live_by_id = {row["windowId"]: row for row in live_list}
        missing = [one for one in window_id_list if one not in live_by_id]
        if missing:
            not_found("window (out of the trash)", {"windowIdList": missing})
        rank_by_id = rank_move([row["windowId"] for row in live_list], self.rank_of(live_list, "windowId"), window_id_list, index)
        self.put_list([self.written(live_by_id[one], rank=rank) for one, rank in rank_by_id.items()])
        return self.window_list()

    def tab_list(self, window_id=None, tag_id=None, cursor=None, limit=None):
        """the tabs out of the trash, of one window or of every window (in the order of the windows,
        then of the tabs), those of a tag alone when one is named; a page at a time."""
        limit = min(int(limit or self.limit["listLimitMax"]), int(self.limit["listLimitMax"]))
        start = int(cursor or 0) if str(cursor or "0").isdigit() else refuse("cursor is what the page before answered")
        window_list = [row for row in self.window_rows() if not row.get("timeTrashMs")]
        window_rank = {row["windowId"]: by_rank(row) for row in window_list}
        if window_id:
            self.window_live_get(window_id)
        if tag_id:
            id_take(tag_id, "tagId")
        tab_list = [
            row for row in self.tab_rows()
            if not row.get("timeTrashMs") and row["windowId"] in window_rank
            and (not window_id or row["windowId"] == window_id) and (not tag_id or tag_id in (row.get("tagIdList") or []))
        ]
        tab_list.sort(key=lambda row: (window_rank[row["windowId"]], by_rank(row)))
        page = tab_list[start:start + limit]
        after = start + len(page)
        return {"tabList": [tab_public(row) for row in page], "total": len(tab_list), "cursor": str(after) if after < len(tab_list) else ""}

    def tab_get_list(self, tab_id_list):
        tab_id_list = id_list_take(tab_id_list, "tabIdList", self.batch_count_max())
        row_by_key = self.db.batch_get([(self.pk, sk_tab(one)) for one in tab_id_list])
        missing = [one for one in tab_id_list if (self.pk, sk_tab(one)) not in row_by_key]
        if missing:
            not_found("tab", {"tabIdList": missing})
        return [row_by_key[(self.pk, sk_tab(one))] for one in tab_id_list]

    def tab_set(self, tab_id, title=None, url=None, note=None):
        tab = self.row(sk_tab(id_take(tab_id, "tabId")), "tab", {"tabId": tab_id})
        patch = {}
        if title is not None:
            patch["title"] = text_take(title, "title", TITLE_LENGTH_MAX)
        if url is not None:
            patch["url"] = url_take(url)
        if note is not None:
            patch["note"] = text_take(note, "note", NOTE_LENGTH_MAX)
        tab_new = self.written(tab, **patch)
        self.put_list([tab_new])
        window = self.db.get(self.pk, sk_window(tab["windowId"])) or {}
        self.indexer.follow([self.doc_tab(tab_new, bool(window.get("timeTrashMs")))])
        return {"tab": tab_public(tab_new)}

    def tab_tag(self, tab_id_list, tag_id_add_list=None, tag_id_remove_list=None):
        """tags given to tabs, and taken from them."""
        tab_list = self.tab_get_list(tab_id_list)
        add_list = self.tag_id_list_check(tag_id_add_list)
        remove_set = set(id_list_take(tag_id_remove_list, "tagIdRemoveList", self.batch_count_max(), is_empty_allowed=True))
        written_list = []
        for tab in tab_list:
            held = [one for one in (tab.get("tagIdList") or []) if one not in remove_set]
            held += [one for one in add_list if one not in held]
            if held != list(tab.get("tagIdList") or []):
                written_list.append(self.written(tab, tagIdList=held))
        self.put_list(written_list)
        return {"tabList": [tab_public(row) for row in written_list]}

    def tab_move(self, tab_id_list, window_id, index=None):
        """tabs put into a window at index among those it shows (absent: at its end), in the order
        named. a tab coming from another window leaves its group there."""
        tab_list = self.tab_get_list(tab_id_list)
        index = index_take(index)
        window = self.window_live_get(window_id)
        trashed = [tab["tabId"] for tab in tab_list if tab.get("timeTrashMs")]
        if trashed:
            raise ServiceError(-8, "a tab in the trash is restored, not moved", {"reason": "tabTrashed", "tabIdList": trashed})
        window_trashed = {row["windowId"] for row in self.window_rows() if row.get("timeTrashMs")}
        if any(tab["windowId"] in window_trashed for tab in tab_list):
            raise ServiceError(-8, "a tab of a window in the trash is restored with its window, not moved", {"reason": "windowTrashed"})
        moved_id_list = [tab["tabId"] for tab in tab_list]
        live_list = sorted([row for row in self.tab_rows() if row["windowId"] == window["windowId"] and not row.get("timeTrashMs")], key=by_rank)
        rank_by_id = rank_move([row["tabId"] for row in live_list], self.rank_of(live_list + tab_list, "tabId"), moved_id_list, index)
        tab_by_id = {row["tabId"]: row for row in live_list + tab_list}
        written_list = []
        for one in dict.fromkeys(list(rank_by_id) + moved_id_list):
            tab = tab_by_id[one]
            patch = {}
            if one in rank_by_id:
                patch["rank"] = rank_by_id[one]
            if tab["windowId"] != window["windowId"]:
                patch.update(windowId=window["windowId"], groupId="")
            if patch:
                written_list.append(self.written(tab, **patch))
        self.put_list(written_list)
        self.indexer.follow([self.doc_tab(row) for row in written_list])
        return {"tabList": [tab_public(row) for row in written_list]}

    # ================================================================ the trash

    def trash_take(self, window_id_list, tab_id_list):
        window_id_list = id_list_take(window_id_list, "windowIdList", self.batch_count_max(), is_empty_allowed=True)
        tab_id_list = id_list_take(tab_id_list, "tabIdList", self.batch_count_max(), is_empty_allowed=True)
        if not window_id_list and not tab_id_list:
            refuse("name windows (windowIdList), tabs (tabIdList), or both")
        window_by_id = {row["windowId"]: row for row in self.window_rows()}
        missing = [one for one in window_id_list if one not in window_by_id]
        if missing:
            not_found("window", {"windowIdList": missing})
        tab_list = self.tab_get_list(tab_id_list) if tab_id_list else []
        return window_id_list, tab_list, window_by_id

    def trash(self, window_id_list=None, tab_id_list=None):
        """windows (with their tabs) and tabs put in the trash."""
        window_id_list, tab_list, window_by_id = self.trash_take(window_id_list, tab_id_list)
        written_window = [self.written(window_by_id[one], timeTrashMs=self.time_ms) for one in window_id_list if not window_by_id[one].get("timeTrashMs")]
        written_tab = [self.written(tab, timeTrashMs=self.time_ms) for tab in tab_list if not tab.get("timeTrashMs")]
        self.put_list(written_window + written_tab)
        gone_window = {row["windowId"] for row in written_window}
        doc_list = [self.doc_window(row) for row in written_window] + [self.doc_tab(row, True) for row in written_tab]
        if gone_window:
            # the tabs a window took with it are no more found among those out of the trash
            doc_list += [self.doc_tab(row, True) for row in self.tab_rows() if row["windowId"] in gone_window and not row.get("timeTrashMs")]
        self.indexer.follow(doc_list)
        return {"windowIdList": [row["windowId"] for row in written_window], "tabIdList": [row["tabId"] for row in written_tab]}

    def trash_list(self, is_window_tab_included=False):
        """what the trash holds, the latest trashed first: windows (each with the tabs it took with
        it: how many, and, asked, the tabs themselves in their order) and tabs trashed alone from a
        window out of the trash."""
        window_list = self.window_rows()
        trashed_by_id = {row["windowId"]: row for row in window_list if row.get("timeTrashMs")}
        live_by_id = {row["windowId"]: row for row in window_list if not row.get("timeTrashMs")}
        tab_list_by_window = {}
        tab_list = []
        for tab in self.tab_rows():
            if tab["windowId"] in trashed_by_id:
                if not tab.get("timeTrashMs"):
                    tab_list_by_window.setdefault(tab["windowId"], []).append(tab)
            elif tab.get("timeTrashMs") and tab["windowId"] in live_by_id:
                tab_list.append(tab)
        tab_list.sort(key=lambda row: -int(row["timeTrashMs"]))
        window_out = []
        for row in sorted(trashed_by_id.values(), key=lambda row: -int(row["timeTrashMs"])):
            held = sorted(tab_list_by_window.get(row["windowId"], []), key=by_rank)
            one = window_public(row, len(held))
            if is_window_tab_included:
                one["tabList"] = [tab_public(tab) for tab in held]
            window_out.append(one)
        return {
            "windowList": window_out,
            "tabList": [dict(tab_public(row), windowTitle=live_by_id[row["windowId"]].get("title") or "") for row in tab_list],
        }

    def restore(self, window_id_list=None, tab_id_list=None, window_id_to=None):
        """windows and tabs out of the trash. a tab goes back to its window (out of the trash with it
        when it is there too), or into window_id_to when one is named, at its end."""
        window_id_list, tab_list, window_by_id = self.trash_take(window_id_list, tab_id_list)
        window_to = self.window_live_get(window_id_to) if window_id_to else None
        window_new_by_id = {}
        for one in window_id_list:
            if window_by_id[one].get("timeTrashMs"):
                window_new_by_id[one] = self.written(window_by_id[one], timeTrashMs=0)
        if not window_to:
            for tab in tab_list:
                window = window_by_id.get(tab["windowId"])
                if window and window.get("timeTrashMs") and tab["windowId"] not in window_new_by_id:
                    window_new_by_id[tab["windowId"]] = self.written(window, timeTrashMs=0)
        tab_new_list = []
        if window_to:
            live_list = sorted([row for row in self.tab_rows() if row["windowId"] == window_to["windowId"] and not row.get("timeTrashMs")], key=by_rank)
            low = live_list[-1].get("rank") if live_list else ""
            rank_list = rank_list_between(low or "", "", len(tab_list))
            for tab, rank in zip(tab_list, rank_list):
                patch = {"timeTrashMs": 0, "rank": rank}
                if tab["windowId"] != window_to["windowId"]:
                    patch.update(windowId=window_to["windowId"], groupId="")
                tab_new_list.append(self.written(tab, **patch))
        else:
            tab_new_list = [self.written(tab, timeTrashMs=0) for tab in tab_list if tab.get("timeTrashMs")]
        self.put_list(list(window_new_by_id.values()) + tab_new_list)
        doc_list = [self.doc_window(row) for row in window_new_by_id.values()] + [self.doc_tab(row) for row in tab_new_list]
        if window_new_by_id:
            doc_list += [self.doc_tab(row) for row in self.tab_rows() if row["windowId"] in window_new_by_id and not row.get("timeTrashMs")]
        self.indexer.follow(doc_list)
        return {"windowList": [window_public(row) for row in window_new_by_id.values()], "tabList": [tab_public(row) for row in tab_new_list]}

    def remove(self, window_id_list=None, tab_id_list=None):
        """windows and tabs in the trash removed for good: a window with every tab it holds. the
        captures of a tab that goes stay, and name no tab from then on."""
        window_id_list, tab_list, window_by_id = self.trash_take(window_id_list, tab_id_list)
        not_trashed = [one for one in window_id_list if not window_by_id[one].get("timeTrashMs")]
        not_trashed_tab = [tab["tabId"] for tab in tab_list if not tab.get("timeTrashMs") and not (window_by_id.get(tab["windowId"]) or {}).get("timeTrashMs")]
        if not_trashed or not_trashed_tab:
            raise ServiceError(-8, "only what is in the trash is removed for good: trash it first", {"reason": "notTrashed", "windowIdList": not_trashed, "tabIdList": not_trashed_tab})
        gone_tab = {tab["tabId"] for tab in tab_list}
        if window_id_list:
            gone_window = set(window_id_list)
            gone_tab |= {row["tabId"] for row in self.tab_rows() if row["windowId"] in gone_window}
        self.db.batch_delete([(self.pk, sk_window(one)) for one in window_id_list] + [(self.pk, sk_tab(one)) for one in gone_tab])
        self.indexer.follow(gone_list=[doc_id(KIND_WINDOW, one) for one in window_id_list] + [doc_id(KIND_TAB, one) for one in gone_tab])
        return {"windowIdList": window_id_list, "tabIdList": sorted(gone_tab), "captureDetachedCount": self.capture_detach_of(gone_tab)}

    # ================================================================== tags

    def tag_rows(self):
        return self.rows(SK_TAG)

    def tag_list(self):
        return {"tagList": [tag_public(row) for row in sorted(self.tag_rows(), key=lambda row: (row.get("name") or "").casefold())]}

    def tag_name_check(self, name, tag_id=""):
        name = text_take(name, "name", NAME_LENGTH_MAX, is_empty_allowed=False)
        if any(row["tagId"] != tag_id and (row.get("name") or "").casefold() == name.casefold() for row in self.tag_rows()):
            raise ServiceError(-8, f"a tag is already named {name}", {"reason": "nameTaken", "name": name})
        return name

    def tag_create(self, name, color=""):
        if len(self.tag_rows()) >= int(self.limit["tagCountMax"]):
            limit_hit(f"a cloud keeps {self.limit['tagCountMax']} tags at most", "tagCountMax", int(self.limit["tagCountMax"]))
        name = self.tag_name_check(name)
        tag_id = self.id_make()
        tag = {"pk": self.pk, "sk": sk_tag(tag_id), "tagId": tag_id, "name": name, "color": color_take(color), "timeCreateMs": self.time_ms, "timeChangeMs": self.time_ms, "revision": 1}
        self.put_list([tag])
        self.indexer.follow([self.doc_tag(tag)])
        return {"tag": tag_public(tag)}

    def tag_set(self, tag_id, name=None, color=None):
        tag = self.row(sk_tag(id_take(tag_id, "tagId")), "tag", {"tagId": tag_id})
        patch = {}
        if name is not None:
            patch["name"] = self.tag_name_check(name, tag_id)
        if color is not None:
            patch["color"] = color_take(color)
        tag_new = self.written(tag, **patch)
        self.put_list([tag_new])
        self.indexer.follow([self.doc_tag(tag_new)])
        return {"tag": tag_public(tag_new)}

    def tag_remove(self, tag_id):
        """a tag removed, and taken from every tab that has it."""
        self.row(sk_tag(id_take(tag_id, "tagId")), "tag", {"tagId": tag_id})
        written_list = [self.written(tab, tagIdList=[one for one in tab.get("tagIdList") or [] if one != tag_id]) for tab in self.tab_rows() if tag_id in (tab.get("tagIdList") or [])]
        self.put_list(written_list)
        self.db.batch_delete([(self.pk, sk_tag(tag_id))])
        self.indexer.follow(gone_list=[doc_id(KIND_TAG, tag_id)])
        return {"tagId": tag_id, "tabCount": len(written_list)}

    # ============================================================ bookmark trees

    def tree_rows(self):
        return self.rows(SK_TREE)

    def tree_get(self, tree_id):
        return self.row(sk_tree(id_take(tree_id, "treeId")), "bookmark tree", {"treeId": tree_id})

    def tree_list(self):
        return {"treeList": [tree_public(row) for row in sorted(self.tree_rows(), key=by_rank)]}

    def tree_create(self, name="", index=None):
        """a bookmark tree, holding its root folder alone."""
        index = index_take(index)
        tree_list = sorted(self.tree_rows(), key=by_rank)
        if len(tree_list) >= int(self.limit["treeCountMax"]):
            limit_hit(f"a cloud keeps {self.limit['treeCountMax']} bookmark trees at most", "treeCountMax", int(self.limit["treeCountMax"]))
        name = text_take(name, "name", NAME_LENGTH_MAX) or f"Bookmarks {len(tree_list) + 1}"
        tree_id, root_id = self.id_make(), self.id_make()
        rank_by_id = rank_move([row["treeId"] for row in tree_list], self.rank_of(tree_list, "treeId"), [tree_id], index)
        tree = {
            "pk": self.pk, "sk": sk_tree(tree_id), "treeId": tree_id, "name": name, "rank": rank_by_id.pop(tree_id), "rootId": root_id,
            "nodeCount": 0, "timeCreateMs": self.time_ms, "timeChangeMs": self.time_ms, "revision": 1,
        }
        root = {
            "pk": pk_tree(tree_id), "sk": sk_node(root_id), "nodeId": root_id, "parentId": "", "kind": NODE_FOLDER, "title": "", "url": "",
            "rank": "i", "timeAddMs": self.time_ms, "timeChangeMs": self.time_ms, "revision": 1,
        }
        by_id = {row["treeId"]: row for row in tree_list}
        self.put_list([tree, root] + [self.written(by_id[one], rank=rank) for one, rank in rank_by_id.items()])
        self.indexer.follow([self.doc_tree(tree)])
        return {"tree": tree_public(tree)}

    def tree_set(self, tree_id, name=None):
        tree = self.tree_get(tree_id)
        patch = {}
        if name is not None:
            patch["name"] = text_take(name, "name", NAME_LENGTH_MAX, is_empty_allowed=False)
        tree_new = self.written(tree, **patch)
        self.put_list([tree_new])
        self.indexer.follow([self.doc_tree(tree_new)])
        return {"tree": tree_public(tree_new)}

    def tree_move(self, tree_id_list, index=None):
        tree_id_list = id_list_take(tree_id_list, "treeIdList", self.batch_count_max())
        index = index_take(index)
        tree_list = sorted(self.tree_rows(), key=by_rank)
        by_id = {row["treeId"]: row for row in tree_list}
        missing = [one for one in tree_id_list if one not in by_id]
        if missing:
            not_found("bookmark tree", {"treeIdList": missing})
        rank_by_id = rank_move([row["treeId"] for row in tree_list], self.rank_of(tree_list, "treeId"), tree_id_list, index)
        self.put_list([self.written(by_id[one], rank=rank) for one, rank in rank_by_id.items()])
        return self.tree_list()

    def tree_rows_remove(self, tree_id, progress=None):
        """every node of a tree removed -> how many."""
        count = 0
        cursor = None
        while True:
            key_list, cursor = self.db.query_key_page(pk_tree(tree_id), 500, cursor)
            if key_list:
                self.db.batch_delete(key_list)
                count += len(key_list)
                if progress:
                    progress(count)
            if not cursor:
                return count

    def tree_remove(self, tree_id, progress=None):
        """a bookmark tree removed with every folder and bookmark of it."""
        tree = self.tree_get(tree_id)
        node_list = self.node_rows(tree_id)
        count = self.tree_rows_remove(tree_id, (lambda done: progress(min(0.95, done / max(1, len(node_list))), f"{done} of {len(node_list)} removed")) if progress else None)
        self.db.batch_delete([(self.pk, sk_tree(tree_id))])
        self.indexer.follow(gone_list=[doc_id(KIND_TREE, tree_id)] + [doc_id(KIND_NODE, row["nodeId"]) for row in node_list])
        return {"treeId": tree["treeId"], "nodeRemovedCount": count}

    # ============================================================ bookmark nodes

    def node_rows(self, tree_id):
        return self.db.query(pk_tree(tree_id), SK_NODE)

    @staticmethod
    def child_map(node_list):
        """{ parentId: [node, …] in rank order }."""
        child_by_parent = {}
        for node in node_list:
            child_by_parent.setdefault(node.get("parentId") or "", []).append(node)
        for one in child_by_parent.values():
            one.sort(key=lambda row: (row.get("rank") or "", row["nodeId"]))
        return child_by_parent

    @staticmethod
    def subtree(node, child_by_parent):
        """a node and everything below it, in the order a tree is read (a folder, then what it holds)."""
        out = []
        stack = [node]
        while stack:
            one = stack.pop()
            out.append(one)
            stack.extend(reversed(child_by_parent.get(one["nodeId"], [])))
        return out

    def node_list(self, tree_id, node_id=None, cursor=None, limit=None):
        """the nodes of a tree (or of the subtree of one node, itself first), in the order a tree is
        read; a page at a time. the root folder of a tree is its node whose parentId is ''."""
        tree = self.tree_get(tree_id)
        limit = min(int(limit or self.limit["nodeListLimitMax"]), int(self.limit["nodeListLimitMax"]))
        start = int(cursor or 0) if str(cursor or "0").isdigit() else refuse("cursor is what the page before answered")
        node_list = self.node_rows(tree_id)
        child_by_parent = self.child_map(node_list)
        by_id = {row["nodeId"]: row for row in node_list}
        top = by_id.get(id_take(node_id, "nodeId")) if node_id else by_id.get(tree["rootId"])
        if top is None:
            not_found("folder or bookmark", {"nodeId": node_id or tree["rootId"]})
        ordered = self.subtree(top, child_by_parent)
        page = ordered[start:start + limit]
        after = start + len(page)
        return {"tree": tree_public(tree), "nodeList": [node_public(row) for row in page], "total": len(ordered), "cursor": str(after) if after < len(ordered) else ""}

    def folder_get(self, by_id, parent_id):
        parent = by_id.get(id_take(parent_id, "parentId"))
        if parent is None:
            not_found("folder", {"parentId": parent_id})
        if parent["kind"] != NODE_FOLDER:
            raise ServiceError(-8, "things are put into a folder, not into a bookmark", {"reason": "notFolder", "parentId": parent_id})
        return parent

    def node_count_check(self, tree, adding):
        if int(tree.get("nodeCount") or 0) + adding > int(self.limit["nodeCountMax"]):
            limit_hit(f"a bookmark tree holds {self.limit['nodeCountMax']} folders and bookmarks at most", "nodeCountMax", int(self.limit["nodeCountMax"]))

    def node_row_make(self, tree_id, item, parent_id, rank):
        if not isinstance(item, dict):
            refuse("a node is { kind, title, url? }")
        kind = item.get("kind") or (NODE_BOOKMARK if item.get("url") else NODE_FOLDER)
        if kind not in NODE_KIND_LIST:
            refuse(f"kind is one of {', '.join(NODE_KIND_LIST)}")
        url = url_take(item.get("url"), is_empty_allowed=False) if kind == NODE_BOOKMARK else ""
        node_id = self.id_make()
        time_add = time_ms_take(item.get("timeAddMs"), "timeAddMs") or self.time_ms
        return {
            "pk": pk_tree(tree_id), "sk": sk_node(node_id), "nodeId": node_id, "parentId": parent_id, "kind": kind,
            "title": text_take(item.get("title"), "title", TITLE_LENGTH_MAX), "url": url, "rank": rank,
            "timeAddMs": time_add, "timeChangeMs": self.time_ms, "revision": 1,
        }

    def tree_counted(self, tree, delta):
        return self.written(tree, nodeCount=max(0, int(tree.get("nodeCount") or 0) + delta))

    def node_create(self, tree_id, parent_id, kind, title="", url="", index=None):
        tree = self.tree_get(tree_id)
        index = index_take(index)
        self.node_count_check(tree, 1)
        node_list = self.node_rows(tree_id)
        by_id = {row["nodeId"]: row for row in node_list}
        parent = self.folder_get(by_id, parent_id)
        sibling_list = self.child_map(node_list).get(parent["nodeId"], [])
        rank_by_id = rank_move([row["nodeId"] for row in sibling_list], self.rank_of(sibling_list, "nodeId"), ["new"], index)
        node = self.node_row_make(tree_id, {"kind": kind, "title": title, "url": url}, parent["nodeId"], rank_by_id.pop("new"))
        self.put_list([node, self.tree_counted(tree, 1)] + [self.written(by_id[one], rank=rank) for one, rank in rank_by_id.items()])
        self.indexer.follow([self.doc_node(tree_id, node)])
        return {"node": node_public(node)}

    def node_set(self, tree_id, node_id, title=None, url=None):
        tree = self.tree_get(tree_id)
        node = self.db.get(pk_tree(tree_id), sk_node(id_take(node_id, "nodeId")))
        if node is None:
            not_found("folder or bookmark", {"nodeId": node_id})
        if node_id == tree["rootId"]:
            raise ServiceError(-8, "the root folder of a tree is named by the tree", {"reason": "root"})
        patch = {}
        if title is not None:
            patch["title"] = text_take(title, "title", TITLE_LENGTH_MAX)
        if url is not None:
            if node["kind"] != NODE_BOOKMARK:
                refuse("only a bookmark has an address")
            patch["url"] = url_take(url)
        node_new = self.written(node, **patch)
        self.put_list([node_new])
        self.indexer.follow([self.doc_node(tree_id, node_new)])
        return {"node": node_public(node_new)}

    def node_take(self, tree, node_list, node_id_list):
        by_id = {row["nodeId"]: row for row in node_list}
        missing = [one for one in node_id_list if one not in by_id]
        if missing:
            not_found("folder or bookmark", {"nodeIdList": missing})
        if tree["rootId"] in node_id_list:
            raise ServiceError(-8, "the root folder of a tree stays where it is: name what it holds", {"reason": "root"})
        # a node named inside another one named goes with it, and is not taken twice
        named = set(node_id_list)
        top_list = []
        for one in node_id_list:
            parent_id = by_id[one].get("parentId")
            is_inside = False
            while parent_id:
                if parent_id in named:
                    is_inside = True
                    break
                parent_id = (by_id.get(parent_id) or {}).get("parentId")
            if not is_inside:
                top_list.append(one)
        return by_id, top_list

    def node_move(self, tree_id, node_id_list, parent_id, index=None, tree_id_to=None):
        """folders and bookmarks (with what they hold) put into a folder at index among what it holds
        (absent: at its end), in the order named; into a folder of another tree when tree_id_to is named."""
        tree = self.tree_get(tree_id)
        node_id_list = id_list_take(node_id_list, "nodeIdList", self.batch_count_max())
        index = index_take(index)
        node_list = self.node_rows(tree_id)
        by_id, top_list = self.node_take(tree, node_list, node_id_list)
        child_by_parent = self.child_map(node_list)
        is_across = bool(tree_id_to) and tree_id_to != tree_id
        tree_to = self.tree_get(tree_id_to) if is_across else tree
        node_list_to = self.node_rows(tree_id_to) if is_across else node_list
        by_id_to = {row["nodeId"]: row for row in node_list_to}
        parent = self.folder_get(by_id_to, parent_id)
        if not is_across:
            # never into itself, nor into anything it holds
            walk = parent["nodeId"]
            while walk:
                if walk in top_list:
                    raise ServiceError(-8, "a folder is not put into itself, nor into what it holds", {"reason": "intoItself"})
                walk = (by_id.get(walk) or {}).get("parentId")
        sibling_list = self.child_map(node_list_to).get(parent["nodeId"], [])
        # the moved are given a rank whatever they had (rank_of knows the siblings alone)
        sibling_other = [row for row in sibling_list if row["nodeId"] not in top_list]
        rank_by_id = rank_move([row["nodeId"] for row in sibling_list], self.rank_of(sibling_other, "nodeId"), top_list, index)
        if not is_across:
            written_list = []
            for one in dict.fromkeys(list(rank_by_id) + top_list):
                node = by_id[one]
                written_list.append(self.written(node, rank=rank_by_id.get(one, node.get("rank")), parentId=parent["nodeId"] if one in top_list else node["parentId"]))
            self.put_list(written_list)
            self.indexer.follow([self.doc_node(tree_id, row) for row in written_list])
            return {"nodeList": [node_public(row) for row in written_list]}
        moved_list = [row for one in top_list for row in self.subtree(by_id[one], child_by_parent)]
        self.node_count_check(tree_to, len(moved_list))
        written_list = []
        for node in moved_list:
            patch = {"pk": pk_tree(tree_id_to)}
            if node["nodeId"] in top_list:
                patch.update(parentId=parent["nodeId"], rank=rank_by_id[node["nodeId"]])
            written_list.append(self.written(node, **patch))
        sibling_rewritten = [self.written(by_id_to[one], rank=rank) for one, rank in rank_by_id.items() if one not in top_list]
        self.put_list(written_list + sibling_rewritten + [self.tree_counted(tree_to, len(moved_list))])
        self.db.batch_delete([(pk_tree(tree_id), sk_node(row["nodeId"])) for row in moved_list])
        self.put_list([self.tree_counted(tree, -len(moved_list))])
        self.indexer.follow([self.doc_node(tree_id_to, row) for row in written_list])
        return {"nodeList": [node_public(row) for row in written_list if row["nodeId"] in top_list], "movedCount": len(moved_list)}

    def node_remove(self, tree_id, node_id_list):
        """folders (with what they hold) and bookmarks removed for good."""
        tree = self.tree_get(tree_id)
        node_id_list = id_list_take(node_id_list, "nodeIdList", self.batch_count_max())
        node_list = self.node_rows(tree_id)
        by_id, top_list = self.node_take(tree, node_list, node_id_list)
        child_by_parent = self.child_map(node_list)
        gone_list = [row for one in top_list for row in self.subtree(by_id[one], child_by_parent)]
        self.db.batch_delete([(pk_tree(tree_id), sk_node(row["nodeId"])) for row in gone_list])
        self.put_list([self.tree_counted(tree, -len(gone_list))])
        self.indexer.follow(gone_list=[doc_id(KIND_NODE, row["nodeId"]) for row in gone_list])
        return {"nodeIdList": top_list, "removedCount": len(gone_list)}

    def node_import(self, tree_id, parent_id, node_list, index=None):
        """folders and bookmarks put into a tree at once (a part of a browser's tree, sent in parts
        of what one call takes). each item is { key, kind, title, url?, timeAddMs? } and says where
        it goes by ONE of:
          parentKey   the key of an item before it in this call
          parentId    a folder of the tree (an item of an earlier part): at the end of what it holds
          neither     the folder parent_id of the call, at index among what it holds (absent: its
                      end), in the order given
        -> { idByKey, count, tree }: the id each key was given, for the parts that follow."""
        tree = self.tree_get(tree_id)
        index = index_take(index)
        if not isinstance(node_list, list) or not node_list:
            refuse("nodeList is a list of { key, kind, title, url?, parentKey? | parentId? }, not empty")
        if len(node_list) > self.batch_count_max():
            limit_hit(f"one call puts {self.batch_count_max()} folders and bookmarks at most: send the rest in another", "batchCountMax", self.batch_count_max())
        self.node_count_check(tree, len(node_list))
        held_list = self.node_rows(tree_id)
        by_id = {row["nodeId"]: row for row in held_list}
        child_by_parent = self.child_map(held_list)
        parent = self.folder_get(by_id, parent_id)
        id_by_key, kind_by_key = {}, {}
        place_list = []
        for item in node_list:
            if not isinstance(item, dict):
                refuse("a node is { key, kind, title, url?, parentKey? | parentId? }")
            key = text_take(item.get("key"), "key", KEY_LENGTH_MAX, is_empty_allowed=False)
            if key in id_by_key:
                refuse(f"two items have the key {key}")
            parent_key, parent_of = item.get("parentKey"), item.get("parentId")
            if parent_key:
                if parent_key not in id_by_key:
                    refuse(f"the item {key} names a parentKey of no item before it", {"key": key})
                if kind_by_key[parent_key] != NODE_FOLDER:
                    refuse(f"the item {key} is put into a bookmark", {"key": key})
                place = ("key", parent_key)
            elif parent_of:
                self.folder_get(by_id, parent_of)
                place = ("id", parent_of)
            else:
                place = ("top", parent["nodeId"])
            row = self.node_row_make(tree_id, item, "", "")
            id_by_key[key] = row["nodeId"]
            kind_by_key[key] = row["kind"]
            place_list.append((row, place))
        # ranks: the items of one folder in the order given, after what it holds (or at index)
        group_by_place = {}
        for row, place in place_list:
            group_by_place.setdefault(place, []).append(row)
        sibling_rewritten = []
        for (where, target), group in group_by_place.items():
            parent_new = id_by_key[target] if where == "key" else target
            for row in group:
                row["parentId"] = parent_new
            if where == "key":
                rank_list = rank_list_between("", "", len(group))
            else:
                sibling_list = child_by_parent.get(target, [])
                key_list = [row["nodeId"] for row in group]
                rank_by_id = rank_move([one["nodeId"] for one in sibling_list], self.rank_of(sibling_list, "nodeId"), key_list, index if where == "top" else None)
                rank_list = [rank_by_id[one] for one in key_list]
                sibling_rewritten += [self.written(by_id[one], rank=rank) for one, rank in rank_by_id.items() if one in by_id]
            for row, rank in zip(group, rank_list):
                row["rank"] = rank
        made_list = [row for row, _place in place_list]
        tree_new = self.tree_counted(tree, len(made_list))
        self.put_list(made_list + sibling_rewritten + [tree_new])
        self.indexer.follow([self.doc_node(tree_id, row) for row in made_list])
        return {"idByKey": id_by_key, "count": len(made_list), "tree": tree_public(tree_new)}

    # ============================================================== snapshots

    def snapshot_rows(self):
        return self.rows(SK_SNAPSHOT)

    def snapshot_get_row(self, snapshot_id):
        return self.row(sk_snapshot(id_take(snapshot_id, "snapshotId")), "snapshot", {"snapshotId": snapshot_id})

    def snapshot_forget_stale(self, row_list):
        """uploads begun and never ended, long ago: forgotten."""
        stale = [row for row in row_list if row.get("state") == SNAPSHOT_UPLOADING and self.time_ms - int(row.get("timeUploadMs") or 0) > SNAPSHOT_UPLOAD_FORGET_MS]
        if stale:
            self.bucket.delete([snapshot_key(self.sid, row["snapshotId"]) for row in stale])
            self.db.batch_delete([(self.pk, row["sk"]) for row in stale])
        return [row for row in row_list if row not in stale]

    def snapshot_list(self, cursor=None, limit=None):
        """the snapshots kept, the latest taken first; a page at a time."""
        limit = min(int(limit or self.limit["listLimitMax"]), int(self.limit["listLimitMax"]))
        start = int(cursor or 0) if str(cursor or "0").isdigit() else refuse("cursor is what the page before answered")
        row_list = [row for row in self.snapshot_forget_stale(self.snapshot_rows()) if row.get("state") == SNAPSHOT_KEPT]
        row_list.sort(key=lambda row: (-int(row.get("timeTakeMs") or 0), row["snapshotId"]))
        page = row_list[start:start + limit]
        after = start + len(page)
        return {
            "snapshotList": [snapshot_public(row) for row in page], "total": len(row_list), "cursor": str(after) if after < len(row_list) else "",
            "keepCountMax": int(self.limit["snapshotKeepCount"]), "byteTotal": sum(int(row.get("sizeStoredByte") or 0) for row in row_list),
        }

    def snapshot_upload_start(self, sizeStoredByte, sizeByte=0, timeTakeMs=0, zoneMin=0, label="", deviceName="", browser="", windowCount=0, tabCount=0, snapshotIdLocal=""):
        """a snapshot about to be kept: its row, and a signed address its bytes are put to (the json
        of the snapshot as the extension keeps it, gzip). snapshotUploadEnd keeps it once they are there."""
        size_stored = count_take(sizeStoredByte, "sizeStoredByte")
        if size_stored <= 0:
            refuse("sizeStoredByte is the size of the gzip sent, above 0")
        if size_stored > int(self.limit["snapshotSizeMax"]):
            limit_hit(f"a snapshot is kept up to {self.limit['snapshotSizeMax']} bytes (gzip)", "snapshotSizeMax", int(self.limit["snapshotSizeMax"]))
        if not isinstance(zoneMin, int) or isinstance(zoneMin, bool) or abs(zoneMin) > 18 * 60:
            refuse("zoneMin is the offset of the zone the snapshot was taken in, in minutes (+09:00 = 540)")
        snapshot_id = self.id_time_make()
        row = {
            "pk": self.pk, "sk": sk_snapshot(snapshot_id), "snapshotId": snapshot_id, "state": SNAPSHOT_UPLOADING,
            "label": text_take(label, "label", LABEL_LENGTH_MAX), "deviceName": text_take(deviceName, "deviceName", NAME_LENGTH_MAX),
            "browser": text_take(browser, "browser", NAME_LENGTH_MAX), "timeTakeMs": time_ms_take(timeTakeMs, "timeTakeMs") or self.time_ms, "zoneMin": zoneMin,
            "windowCount": count_take(windowCount, "windowCount"), "tabCount": count_take(tabCount, "tabCount"),
            "sizeByte": count_take(sizeByte, "sizeByte"), "sizeStoredByte": size_stored, "isPinned": False,
            "snapshotIdLocal": text_take(snapshotIdLocal, "snapshotIdLocal", KEY_LENGTH_MAX), "timeUploadMs": self.time_ms,
        }
        self.put_list([row])
        url = self.bucket.url_put(snapshot_key(self.sid, snapshot_id), int(self.config["url"]["expireSec"]), size_stored, SNAPSHOT_CONTENT_TYPE)
        return {"snapshot": snapshot_public(row), "upload": {"url": url, "method": "PUT", "headerMap": {"Content-Type": SNAPSHOT_CONTENT_TYPE}}}

    def snapshot_upload_end(self, snapshot_id):
        """a snapshot whose bytes reached the bucket kept; the oldest beyond what a cloud keeps (and
        not pinned) removed."""
        row = self.snapshot_get_row(snapshot_id)
        if row.get("state") == SNAPSHOT_KEPT:
            return {"snapshot": snapshot_public(row), "removedSnapshotIdList": []}
        size = self.bucket.head(snapshot_key(self.sid, row["snapshotId"]))
        if size is None or int(size) != int(row["sizeStoredByte"]):
            raise ServiceError(-8, "the bytes of the snapshot are not there (or not of the size said): put them to the address first", {"reason": "notUploaded", "sizeFound": size})
        kept = self.written(row, state=SNAPSHOT_KEPT, timeUploadMs=self.time_ms)
        self.put_list([kept])
        keep_count = int(self.limit["snapshotKeepCount"])
        kept_list = [one for one in self.snapshot_rows() if one.get("state") == SNAPSHOT_KEPT]
        kept_list.sort(key=lambda one: (-int(one.get("timeTakeMs") or 0), one["snapshotId"]))
        removable = [one for one in kept_list[keep_count:] if not one.get("isPinned") and one["snapshotId"] != kept["snapshotId"]]
        if removable:
            self.snapshot_rows_remove(removable)
        return {"snapshot": snapshot_public(kept), "removedSnapshotIdList": [one["snapshotId"] for one in removable]}

    def snapshot_get(self, snapshot_id):
        """a snapshot kept, and a signed address its bytes are read from (gzip of its json)."""
        row = self.snapshot_get_row(snapshot_id)
        if row.get("state") != SNAPSHOT_KEPT:
            raise ServiceError(-8, "the snapshot is still being uploaded", {"reason": "notUploaded"})
        url = self.bucket.url_get(snapshot_key(self.sid, row["snapshotId"]), int(self.config["url"]["expireSec"]), SNAPSHOT_CONTENT_TYPE)
        return {"snapshot": snapshot_public(row), "url": url}

    def snapshot_content_get(self, snapshot_id):
        """the json of a snapshot, read here (the console shows what a snapshot holds)."""
        row = self.snapshot_get_row(snapshot_id)
        data = self.bucket.get(snapshot_key(self.sid, row["snapshotId"])) if row.get("state") == SNAPSHOT_KEPT else None
        if data is None:
            raise ServiceError(-8, "the snapshot is still being uploaded", {"reason": "notUploaded"})
        if len(data) > int(self.limit["snapshotReadMax"]):
            limit_hit("the snapshot is too large to be answered here: read it by its address (snapshotGet)", "snapshotReadMax", int(self.limit["snapshotReadMax"]))
        try:
            return {"snapshot": snapshot_public(row), "content": json.loads(gzip.decompress(data).decode("utf-8"))}
        except (OSError, ValueError) as error:
            raise ServiceError(-8, f"the bytes kept are no gzip of a json: {error}", {"reason": "contentBroken"})

    def snapshot_set(self, snapshot_id, label=None, isPinned=None):
        row = self.snapshot_get_row(snapshot_id)
        patch = {}
        if label is not None:
            patch["label"] = text_take(label, "label", LABEL_LENGTH_MAX)
        if isPinned is not None:
            patch["isPinned"] = bool(isPinned)
        row_new = self.written(row, **patch)
        self.put_list([row_new])
        return {"snapshot": snapshot_public(row_new)}

    def snapshot_rows_remove(self, row_list):
        self.bucket.delete([snapshot_key(self.sid, row["snapshotId"]) for row in row_list])
        self.db.batch_delete([(self.pk, row["sk"]) for row in row_list])

    def snapshot_remove(self, snapshot_id_list):
        snapshot_id_list = id_list_take(snapshot_id_list, "snapshotIdList", self.batch_count_max())
        row_by_key = self.db.batch_get([(self.pk, sk_snapshot(one)) for one in snapshot_id_list])
        missing = [one for one in snapshot_id_list if (self.pk, sk_snapshot(one)) not in row_by_key]
        if missing:
            not_found("snapshot", {"snapshotIdList": missing})
        self.snapshot_rows_remove(list(row_by_key.values()))
        return {"snapshotIdList": snapshot_id_list}

    # ================================================================ captures

    def capture_rows(self):
        return self.rows(SK_CAPTURE)

    def capture_get_row(self, capture_id):
        return self.row(sk_capture(id_take(capture_id, "captureId")), "capture", {"captureId": capture_id})

    def capture_get_list(self, capture_id_list):
        capture_id_list = id_list_take(capture_id_list, "captureIdList", self.batch_count_max())
        row_by_key = self.db.batch_get([(self.pk, sk_capture(one)) for one in capture_id_list])
        missing = [one for one in capture_id_list if (self.pk, sk_capture(one)) not in row_by_key]
        if missing:
            not_found("capture", {"captureIdList": missing})
        return [row_by_key[(self.pk, sk_capture(one))] for one in capture_id_list]

    def capture_forget_stale(self, row_list):
        """uploads begun and never ended, long ago: forgotten."""
        stale = [row for row in row_list if row.get("state") == CAPTURE_UPLOADING and self.time_ms - int(row.get("timeUploadMs") or 0) > CAPTURE_UPLOAD_FORGET_MS]
        if stale:
            self.bucket.delete([capture_key(self.sid, row["captureId"]) for row in stale])
            self.db.batch_delete([(self.pk, row["sk"]) for row in stale])
        return [row for row in row_list if row not in stale]

    def capture_tab_map(self, row_list):
        """{ tabId: what a capture says of its tab } for the tabs the captures name and that are
        there (in the trash or not)."""
        tab_id_list = list(dict.fromkeys(row["tabId"] for row in row_list if row.get("tabId")))
        if not tab_id_list:
            return {}
        row_by_key = self.db.batch_get([(self.pk, sk_tab(one)) for one in tab_id_list])
        window_trashed = {row["windowId"] for row in self.window_rows() if row.get("timeTrashMs")}
        return {
            tab["tabId"]: {
                "tabId": tab["tabId"], "title": tab.get("title") or "", "url": tab.get("url") or "", "windowId": tab["windowId"],
                "isTrashed": bool(tab.get("timeTrashMs")) or tab["windowId"] in window_trashed,
            }
            for tab in row_by_key.values()
        }

    def capture_answer_list(self, row_list):
        tab_by_id = self.capture_tab_map(row_list)
        return [capture_public(row, tab_by_id.get(row.get("tabId") or "")) for row in row_list]

    def capture_tab_check(self, tab_id):
        """the tab a capture is given to -> its id; '' for none. the tab is there (in the trash or not)."""
        if tab_id in (None, ""):
            return ""
        return self.row(sk_tab(id_take(tab_id, "tabId")), "tab", {"tabId": tab_id})["tabId"]

    def capture_list(self, tab_id=None, is_unattached=False, cursor=None, limit=None):
        """the captures kept, the latest captured first; those of one tab, or those of no tab, when
        asked; a page at a time."""
        limit = min(int(limit or self.limit["listLimitMax"]), int(self.limit["listLimitMax"]))
        start = int(cursor or 0) if str(cursor or "0").isdigit() else refuse("cursor is what the page before answered")
        kept_list = [row for row in self.capture_forget_stale(self.capture_rows()) if row.get("state") == CAPTURE_KEPT]
        row_list = kept_list
        if tab_id:
            id_take(tab_id, "tabId")
            row_list = [row for row in kept_list if row.get("tabId") == tab_id]
        elif is_unattached:
            tab_by_id = self.capture_tab_map(kept_list)
            row_list = [row for row in kept_list if (row.get("tabId") or "") not in tab_by_id]
        row_list = sorted(row_list, key=lambda row: (-int(row.get("timeCaptureMs") or 0), row["captureId"]))
        page = row_list[start:start + limit]
        after = start + len(page)
        return {
            "captureList": self.capture_answer_list(page), "total": len(row_list), "cursor": str(after) if after < len(row_list) else "",
            "countMax": int(self.limit["captureCountMax"]), "countTotal": len(kept_list),
            "byteTotal": sum(int(row.get("sizeStoredByte") or 0) for row in kept_list),
        }

    def capture_upload_start(self, url, title="", sizeStoredByte=0, sizeByte=0, timeCaptureMs=0, zoneMin=0, tabId=None, contentType="", sha256="", engine="", note=""):
        """a capture about to be kept: its row, and a signed address its bytes are put to (the page
        as one file, gzip). captureUploadEnd keeps it once they are there."""
        size_stored = count_take(sizeStoredByte, "sizeStoredByte")
        if size_stored <= 0:
            refuse("sizeStoredByte is the size of the gzip sent, above 0")
        if size_stored > int(self.limit["captureSizeMax"]):
            limit_hit(f"a capture is kept up to {self.limit['captureSizeMax']} bytes (gzip)", "captureSizeMax", int(self.limit["captureSizeMax"]))
        row_list = self.capture_forget_stale(self.capture_rows())
        if len(row_list) >= int(self.limit["captureCountMax"]):
            limit_hit(f"a cloud keeps {self.limit['captureCountMax']} captures at most: remove some first", "captureCountMax", int(self.limit["captureCountMax"]))
        content_type = (contentType or CAPTURE_PAGE_TYPE)
        if not isinstance(content_type, str) or not MIME_REGEX.match(content_type):
            refuse("contentType is the type of the page kept (text/html)")
        sha256 = sha256 or ""
        if not isinstance(sha256, str) or (sha256 and not SHA256_REGEX.match(sha256)):
            refuse("sha256 is the sha-256 of the page, 64 hex digits in lower case, or absent")
        capture_id = self.id_time_make()
        row = {
            "pk": self.pk, "sk": sk_capture(capture_id), "captureId": capture_id, "state": CAPTURE_UPLOADING,
            "url": url_take(url), "title": text_take(title, "title", TITLE_LENGTH_MAX),
            "timeCaptureMs": time_ms_take(timeCaptureMs, "timeCaptureMs") or self.time_ms, "zoneMin": zone_min_take(zoneMin),
            "tabId": self.capture_tab_check(tabId), "contentType": content_type,
            "sizeByte": count_take(sizeByte, "sizeByte"), "sizeStoredByte": size_stored, "sha256": sha256,
            "engine": text_take(engine, "engine", ENGINE_LENGTH_MAX), "note": text_take(note, "note", NOTE_LENGTH_MAX),
            "timeUploadMs": self.time_ms, "timeChangeMs": self.time_ms, "revision": 1,
        }
        self.put_list([row])
        url_put = self.bucket.url_put(capture_key(self.sid, capture_id), int(self.config["url"]["expireSec"]), size_stored, CAPTURE_CONTENT_TYPE)
        return {"capture": self.capture_answer_list([row])[0], "upload": {"url": url_put, "method": "PUT", "headerMap": {"Content-Type": CAPTURE_CONTENT_TYPE}}}

    def capture_upload_end(self, capture_id):
        """a capture whose bytes reached the bucket kept."""
        row = self.capture_get_row(capture_id)
        if row.get("state") == CAPTURE_KEPT:
            return {"capture": self.capture_answer_list([row])[0]}
        size = self.bucket.head(capture_key(self.sid, row["captureId"]))
        if size is None or int(size) != int(row["sizeStoredByte"]):
            raise ServiceError(-8, "the bytes of the capture are not there (or not of the size said): put them to the address first", {"reason": "notUploaded", "sizeFound": size})
        kept = self.written(row, state=CAPTURE_KEPT, timeUploadMs=self.time_ms)
        self.put_list([kept])
        return {"capture": self.capture_answer_list([kept])[0]}

    def capture_get(self, capture_id):
        """a capture kept, and a signed address its bytes are read from (gzip of the page)."""
        row = self.capture_get_row(capture_id)
        if row.get("state") != CAPTURE_KEPT:
            raise ServiceError(-8, "the capture is still being uploaded", {"reason": "notUploaded"})
        url = self.bucket.url_get(capture_key(self.sid, row["captureId"]), int(self.config["url"]["expireSec"]), CAPTURE_CONTENT_TYPE)
        return {"capture": self.capture_answer_list([row])[0], "url": url}

    def capture_set(self, capture_id, title=None, note=None):
        row = self.capture_get_row(capture_id)
        patch = {}
        if title is not None:
            patch["title"] = text_take(title, "title", TITLE_LENGTH_MAX)
        if note is not None:
            patch["note"] = text_take(note, "note", NOTE_LENGTH_MAX)
        row_new = self.written(row, **patch)
        self.put_list([row_new])
        return {"capture": self.capture_answer_list([row_new])[0]}

    def capture_attach(self, capture_id_list, tab_id=None):
        """captures given to a tab of the cloud (each is a capture of that tab from then on), or to
        none when no tab is named."""
        row_list = self.capture_get_list(capture_id_list)
        tab_id = self.capture_tab_check(tab_id)
        written_list = [self.written(row, tabId=tab_id) for row in row_list if (row.get("tabId") or "") != tab_id]
        self.put_list(written_list)
        written_by_id = {row["captureId"]: row for row in written_list}
        return {"captureList": self.capture_answer_list([written_by_id.get(row["captureId"], row) for row in row_list])}

    def capture_detach_of(self, tab_id_set):
        """the captures of tabs that are no more: kept, naming no tab -> how many."""
        if not tab_id_set:
            return 0
        written_list = [self.written(row, tabId="") for row in self.capture_rows() if row.get("tabId") in tab_id_set]
        self.put_list(written_list)
        return len(written_list)

    def capture_remove(self, capture_id_list):
        row_list = self.capture_get_list(capture_id_list)
        self.bucket.delete([capture_key(self.sid, row["captureId"]) for row in row_list])
        self.db.batch_delete([(self.pk, row["sk"]) for row in row_list])
        return {"captureIdList": [row["captureId"] for row in row_list]}

    # ================================================================= search

    def search(self, query, kind_list=None, is_trash_included=False, limit=20, offset=0):
        """windows, tabs, tags, bookmark trees, folders and bookmarks whose title (or address) holds
        what is asked anywhere in it, char by char; each read back as it is now."""
        if not isinstance(query, str) or not query.strip():
            refuse("query is a text, not empty")
        kind_list = list(kind_list or KIND_SEARCH_LIST)
        wrong = [one for one in kind_list if one not in KIND_SEARCH_LIST]
        if wrong:
            refuse(f"kindList names some of {', '.join(KIND_SEARCH_LIST)}", {"kindList": wrong})
        limit = max(1, min(int(limit or 20), int(self.limit["searchLimitMax"])))
        found = self.indexer.search(query.strip(), kind_list, bool(is_trash_included), limit, max(0, int(offset or 0)))
        key_list = []
        for hit in found["hitList"]:
            if hit["kind"] == KIND_NODE:
                key_list.append((pk_tree(hit["containerId"]), sk_node(hit["id"])))
            else:
                key_list.append((self.pk, {KIND_WINDOW: sk_window, KIND_TAB: sk_tab, KIND_TAG: sk_tag, KIND_TREE: sk_tree}[hit["kind"]](hit["id"])))
        row_by_key = self.db.batch_get(key_list)
        window_needed = {row_by_key[key]["windowId"] for key, hit in zip(key_list, found["hitList"]) if hit["kind"] == KIND_TAB and key in row_by_key}
        tree_needed = {hit["containerId"] for key, hit in zip(key_list, found["hitList"]) if hit["kind"] == KIND_NODE and key in row_by_key}
        parent_needed = {(pk_tree(hit["containerId"]), sk_node(row_by_key[key].get("parentId"))) for key, hit in zip(key_list, found["hitList"]) if hit["kind"] == KIND_NODE and key in row_by_key and row_by_key[key].get("parentId")}
        side = self.db.batch_get([(self.pk, sk_window(one)) for one in window_needed] + [(self.pk, sk_tree(one)) for one in tree_needed] + list(parent_needed))
        hit_list = []
        for key, hit in zip(key_list, found["hitList"]):
            row = row_by_key.get(key)
            if row is None:
                continue
            out = {"kind": hit["kind"], "id": hit["id"], "score": hit["score"], "matchList": hit["matchList"]}
            if hit["kind"] == KIND_WINDOW:
                if row.get("timeTrashMs") and not is_trash_included:
                    continue
                out["item"] = window_public(row)
            elif hit["kind"] == KIND_TAB:
                window = side.get((self.pk, sk_window(row["windowId"]))) or {}
                is_trashed = bool(row.get("timeTrashMs") or window.get("timeTrashMs"))
                if is_trashed and not is_trash_included:
                    continue
                out["item"] = tab_public(row)
                out["window"] = {"windowId": row["windowId"], "title": window.get("title") or "", "isTrashed": bool(window.get("timeTrashMs"))}
                out["isTrashed"] = is_trashed
            elif hit["kind"] == KIND_TAG:
                out["item"] = tag_public(row)
            elif hit["kind"] == KIND_TREE:
                out["item"] = tree_public(row)
            else:
                tree = side.get((self.pk, sk_tree(hit["containerId"])))
                if tree is None:
                    continue
                parent = side.get((pk_tree(hit["containerId"]), sk_node(row.get("parentId") or ""))) or {}
                out["item"] = node_public(row)
                out["tree"] = {"treeId": tree["treeId"], "name": tree.get("name") or ""}
                out["parent"] = {"nodeId": parent.get("nodeId") or "", "title": parent.get("title") or "", "isRoot": parent.get("nodeId") == tree.get("rootId")}
            hit_list.append(out)
        return {"hitList": hit_list, "total": found["total"], "isMore": found["total"] > max(0, int(offset or 0)) + len(found["hitList"])}

    def index_sync(self, progress=None):
        """the index of the cloud made again from the rows: every window, tab, tag, tree and node."""
        window_list = self.window_rows()
        trashed = {row["windowId"] for row in window_list if row.get("timeTrashMs")}
        doc_list = [self.doc_window(row) for row in window_list]
        doc_list += [self.doc_tab(row, row["windowId"] in trashed) for row in self.tab_rows()]
        doc_list += [self.doc_tag(row) for row in self.tag_rows()]
        tree_list = self.tree_rows()
        doc_list += [self.doc_tree(row) for row in tree_list]
        for tree in tree_list:
            doc_list += [self.doc_node(tree["treeId"], row) for row in self.node_rows(tree["treeId"]) if row["nodeId"] != tree["rootId"]]
        if progress:
            progress(0.1, f"{len(doc_list)} documents to write")
        count = self.indexer.rebuild(doc_list)
        return {"docCount": count}
