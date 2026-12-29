# the rows of the tab cloud in its one table, what of each is answered, and the checks of what a
# call gives. the logic is tab_cloud.py; the rows and the apis are said in
# @doc/tab-cloud-data.md (START READING THERE).
#
# one table, pk + sk (the adapter of the doc storage service: storage_db.Db):
#
#   c#{sid}          the cloud of one account (sid: the service id of its instance)
#     cloud            the cloud itself: { sid, ownerId, timeCreateMs }
#     w#{windowId}     a window: its title, rank, the groups of its tabs, when trashed
#     t#{tabId}        a tab: its window, url, title, rank, group, tags, when trashed
#     g#{tagId}        a tag: its name and color
#     b#{treeId}       a bookmark tree: its name, rank, root folder, how many nodes it holds
#     s#{snapshotId}   a snapshot kept: what it is of, where its bytes lie in the bucket
#     p#{captureId}    a capture of a page: its address, title, when it was captured, the tab of
#                      the cloud it is a capture of (or none), where its bytes lie in the bucket
#     x#{targetId}     a target of page extraction, r#{recipeId} a recipe, e#{extractId} an
#                      extract: tab_cloud_extract.py says them
#   n#{treeId}       the nodes of one bookmark tree
#     n#{nodeId}       a folder, a bookmark or a separator: its parent, rank, title, url
#
# every row that is searched carries `revision`, a number raised by every write of it: the version
# of its document in the index (tab_cloud_index.py), so a late write never undoes a newer one.
#
# standalone: the standard library and service_define.py (ServiceError).

import re
from urllib.parse import urlsplit

from service_define import ServiceError

KIND_WINDOW = "window"
KIND_TAB = "tab"
KIND_TAG = "tag"
KIND_TREE = "tree"
KIND_NODE = "node"
KIND_SNAPSHOT = "snapshot"
KIND_CAPTURE = "capture"
# what search finds (a snapshot and a capture are backups: never searched)
KIND_SEARCH_LIST = [KIND_WINDOW, KIND_TAB, KIND_TAG, KIND_TREE, KIND_NODE]

NODE_FOLDER = "folder"
NODE_BOOKMARK = "bookmark"
NODE_SEPARATOR = "separator"
NODE_KIND_LIST = [NODE_FOLDER, NODE_BOOKMARK, NODE_SEPARATOR]

SNAPSHOT_UPLOADING = "uploading"
SNAPSHOT_KEPT = "kept"
CAPTURE_UPLOADING = "uploading"
CAPTURE_KEPT = "kept"

SK_CLOUD = "cloud"
SK_WINDOW = "w#"
SK_TAB = "t#"
SK_TAG = "g#"
SK_TREE = "b#"
SK_SNAPSHOT = "s#"
SK_NODE = "n#"
SK_CAPTURE = "p#"

# where the bytes of a snapshot lie in the bucket
SNAPSHOT_PREFIX = "snapshot/"
SNAPSHOT_CONTENT_TYPE = "application/gzip"
# where the bytes of a capture lie in the bucket: the gzip of the page as one file
CAPTURE_PREFIX = "capture/"
CAPTURE_CONTENT_TYPE = "application/gzip"
# what the page of a capture is when the call does not say (one html file)
CAPTURE_PAGE_TYPE = "text/html"

TITLE_LENGTH_MAX = 2000
URL_LENGTH_MAX = 8000
NOTE_LENGTH_MAX = 4000
NAME_LENGTH_MAX = 200
LABEL_LENGTH_MAX = 200
COLOR_REGEX = re.compile(r"^[a-z]{1,20}$|^#[0-9a-fA-F]{6}$")
ID_REGEX = re.compile(r"^[0-9a-z]{1,32}$")
SHA256_REGEX = re.compile(r"^[0-9a-f]{64}$")
MIME_REGEX = re.compile(r"^[a-z0-9][a-z0-9.+-]{0,60}/[a-z0-9][a-z0-9.+-]{0,60}$")
ENGINE_LENGTH_MAX = 100
# the colors a browser gives a group of tabs (chrome.tabGroups.Color; Firefox has the same names)
GROUP_COLOR_LIST = ["grey", "blue", "red", "yellow", "green", "pink", "purple", "cyan", "orange"]


def pk_cloud(sid):
    return f"c#{sid}"


def pk_tree(tree_id):
    return f"n#{tree_id}"


def sk_window(window_id):
    return f"{SK_WINDOW}{window_id}"


def sk_tab(tab_id):
    return f"{SK_TAB}{tab_id}"


def sk_tag(tag_id):
    return f"{SK_TAG}{tag_id}"


def sk_tree(tree_id):
    return f"{SK_TREE}{tree_id}"


def sk_snapshot(snapshot_id):
    return f"{SK_SNAPSHOT}{snapshot_id}"


def sk_node(node_id):
    return f"{SK_NODE}{node_id}"


def snapshot_key(sid, snapshot_id):
    return f"{SNAPSHOT_PREFIX}{sid}/{snapshot_id}.json.gz"


def sk_capture(capture_id):
    return f"{SK_CAPTURE}{capture_id}"


def capture_key(sid, capture_id):
    return f"{CAPTURE_PREFIX}{sid}/{capture_id}.gz"


# ------------------------------------------------------------- what is answered


def row_strip(row, key_list):
    return {key: row.get(key) for key in key_list}


WINDOW_KEY_LIST = ["windowId", "title", "rank", "groupList", "timeCreateMs", "timeChangeMs", "timeTrashMs"]
TAB_KEY_LIST = ["tabId", "windowId", "url", "title", "favIconUrl", "rank", "groupId", "isPinned", "tagIdList", "note", "timeCreateMs", "timeChangeMs", "timeTrashMs"]
TAG_KEY_LIST = ["tagId", "name", "color", "timeCreateMs"]
TREE_KEY_LIST = ["treeId", "name", "rank", "rootId", "nodeCount", "timeCreateMs", "timeChangeMs"]
NODE_KEY_LIST = ["nodeId", "parentId", "kind", "title", "url", "rank", "timeAddMs", "timeChangeMs"]
SNAPSHOT_KEY_LIST = [
    "snapshotId", "state", "label", "deviceName", "browser", "timeTakeMs", "zoneMin", "windowCount", "tabCount",
    "sizeByte", "sizeStoredByte", "isPinned", "snapshotIdLocal", "timeUploadMs",
]


CAPTURE_KEY_LIST = [
    "captureId", "state", "url", "title", "timeCaptureMs", "zoneMin", "tabId", "contentType", "sizeByte", "sizeStoredByte",
    "sha256", "engine", "note", "timeUploadMs", "timeChangeMs",
]


def window_public(row, tab_count=None):
    found = row_strip(row, WINDOW_KEY_LIST)
    found["groupList"] = list(row.get("groupList") or [])
    found["timeTrashMs"] = int(row.get("timeTrashMs") or 0)
    if tab_count is not None:
        found["tabCount"] = tab_count
    return found


def tab_public(row):
    found = row_strip(row, TAB_KEY_LIST)
    found["tagIdList"] = list(row.get("tagIdList") or [])
    found["timeTrashMs"] = int(row.get("timeTrashMs") or 0)
    found["groupId"] = row.get("groupId") or ""
    found["isPinned"] = bool(row.get("isPinned"))
    found["note"] = row.get("note") or ""
    found["favIconUrl"] = row.get("favIconUrl") or ""
    return found


def tag_public(row):
    return row_strip(row, TAG_KEY_LIST)


def tree_public(row):
    return row_strip(row, TREE_KEY_LIST)


def node_public(row):
    found = row_strip(row, NODE_KEY_LIST)
    found["url"] = row.get("url") or ""
    return found


def snapshot_public(row):
    found = row_strip(row, SNAPSHOT_KEY_LIST)
    found["isPinned"] = bool(row.get("isPinned"))
    return found


def capture_public(row, tab=None):
    """a capture as it is answered. tab: what is said of the tab it is a capture of ({ tabId, title,
    url, windowId, isTrashed }), None when it names none (or one that is no more)."""
    found = row_strip(row, CAPTURE_KEY_LIST)
    found["tabId"] = (row.get("tabId") or "") if tab else ""
    found["note"] = row.get("note") or ""
    found["sha256"] = row.get("sha256") or ""
    found["engine"] = row.get("engine") or ""
    found["tab"] = tab
    return found


# ------------------------------------------------------------- what a call gives


def refuse(message, data=None):
    raise ServiceError(-1, message, data)


def text_take(value, name, length_max, is_empty_allowed=True):
    """a text a call gives, stripped of what no reader sees at its ends."""
    if value is None:
        value = ""
    if not isinstance(value, str):
        refuse(f"{name} is a text")
    value = value.strip()
    if not value and not is_empty_allowed:
        refuse(f"{name} is a text, not empty")
    if len(value) > length_max:
        refuse(f"{name} is {length_max} characters at most", {"field": name, "lengthMax": length_max})
    return value


def url_take(value, name="url", is_empty_allowed=False):
    """an address a tab or a bookmark keeps: anything a browser opens (http, file, chrome://,
    about:, a data address too) but no line break; never followed by the backend."""
    url = text_take(value, name, URL_LENGTH_MAX, is_empty_allowed)
    if not url:
        return url
    if any(char in url for char in "\r\n\t") or not urlsplit(url).scheme:
        refuse(f"{name} is an address a browser opens (a scheme, then the rest)", {"field": name})
    return url


def id_take(value, name):
    if not isinstance(value, str) or not ID_REGEX.match(value):
        refuse(f"{name} is an id (0-9 a-z)", {"field": name})
    return value


def id_list_take(value, name, count_max, is_empty_allowed=False):
    if value is None:
        value = []
    if not isinstance(value, list):
        refuse(f"{name} is a list of ids")
    id_list = list(dict.fromkeys(id_take(one, name) for one in value))
    if not id_list and not is_empty_allowed:
        refuse(f"{name} names at least one")
    if len(id_list) > count_max:
        raise ServiceError(-10, f"{name} names {count_max} at most", {"limit": "batchCountMax", "countMax": count_max})
    return id_list


def index_take(value, name="index"):
    """where things go among others: a whole number from 0, or None (the end)."""
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        refuse(f"{name} is a whole number from 0, or absent (the end)")
    return value


def color_take(value, name="color"):
    if value in (None, ""):
        return ""
    if not isinstance(value, str) or not COLOR_REGEX.match(value):
        refuse(f"{name} is a color: a name (blue) or #rrggbb")
    return value


def time_ms_take(value, name, is_zero_allowed=True):
    if value is None:
        return 0
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value < 0:
        refuse(f"{name} is a time in ms since 1970")
    if not value and not is_zero_allowed:
        refuse(f"{name} is a time in ms since 1970, not 0")
    return int(value)


def zone_min_take(value, name="zoneMin"):
    """the zone a time was taken in, as its offset in minutes (+09:00 = 540)."""
    if value is None:
        return 0
    if not isinstance(value, int) or isinstance(value, bool) or abs(value) > 18 * 60:
        refuse(f"{name} is the offset of a zone in minutes (+09:00 = 540)")
    return value


def count_take(value, name):
    if value is None:
        return 0
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        refuse(f"{name} is a whole number from 0")
    return value
