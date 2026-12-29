# the test of the tab cloud on this machine, without aws: the script behind the frame of a
# provider, registered at the backend service subsystem of @aws_oa/_doc_page_service in memory, with
# the index service of @aws_oa/_doc_page_index in memory beside it (an engine in memory).
#
#   python3 test.py            every item
#   python3 test.py cloud      who may hold a cloud: one per account, for who holds the role; another
#                              account reaches nothing of it; the cloud removed with its instance
#   python3 test.py tab        windows and tabs: made in order, groups, moved, tagged, listed a page at a
#                              time; the trash (a window takes its tabs, a tab restored brings back its
#                              window, only what is in the trash is removed); limits
#   python3 test.py bookmark   bookmark trees: folders and bookmarks made, imported in parts, read in
#                              the order a tree is read, moved (not into themselves; into another tree),
#                              removed with what they hold; a tree removed as a job
#   python3 test.py snapshot   snapshots: uploaded by a signed address, kept once there, read back, the
#                              oldest removed beyond what a cloud keeps (a pinned one never)
#   python3 test.py capture    captures of pages: uploaded by a signed address, kept once there, read
#                              back; of a tab or of none, given to another tab; kept when its tab is
#                              removed for good (naming no tab then); removed with its bytes; limits
#   python3 test.py extract    page extraction: targets (a name of their own), recipes under a target
#                              (a draft, a version more by every change, proven only by a passed run
#                              of the version it has, not changed while proven), extracts (kept with
#                              what they hold, standing on their own when the capture or the recipe
#                              goes); limits
#   python3 test.py search     found by any part of a title or an address; the trash left out unless
#                              asked; an account without an index space told why; the index made again
#
# the deployed backend is checked by check_deploy.py.

import argparse
import gzip
import json
import sys
from pathlib import Path

DIR_SELF = Path(__file__).resolve().parent
sys.path.insert(0, str(DIR_SELF))
from aws_oa_dir import DIR_AWS_OA  # noqa: E402  the repository of the deployment, on the path of python

from aws_utils import TestFail, check, step  # noqa: E402
from config_gen import config_load  # noqa: E402
from store_local import index_local_add, provider_local_make, template_local_build  # noqa: E402

ROLE_PRODUCT = "product-tab-utils"
USER_ID = "local0000000user"
USER_ID_OTHER = "local0000other00"
TIME_NOW_MS = 1797000000000   # 2026-12-12
API_NAME_LIST = sorted([
    "cloudGet", "windowList", "windowCreate", "windowSet", "windowMove", "tabList", "tabCreate", "tabSet", "tabTag", "tabMove",
    "trash", "trashList", "restore", "remove", "tagList", "tagCreate", "tagSet", "tagRemove",
    "treeList", "treeCreate", "treeSet", "treeMove", "treeRemove", "nodeList", "nodeCreate", "nodeSet", "nodeMove", "nodeRemove", "nodeImport",
    "snapshotList", "snapshotUploadStart", "snapshotUploadEnd", "snapshotGet", "snapshotContentGet", "snapshotSet", "snapshotRemove",
    "captureList", "captureUploadStart", "captureUploadEnd", "captureGet", "captureSet", "captureAttach", "captureRemove",
    "targetList", "targetCreate", "targetSet", "targetRemove",
    "recipeList", "recipeGet", "recipeCreate", "recipeSet", "recipeRunKeep", "recipeStateSet", "recipeRemove",
    "extractList", "extractKeep", "extractGet", "extractSet", "extractRemove",
    "search", "indexSync",
])


class Bench:
    """a subsystem in memory with the tab cloud registered at it (audience: who holds the role of the
    product), the index service beside it, and accounts."""

    def __init__(self, config_patch=None, is_indexed=True):
        from aws_utils.remote_local_util import QueueRunner, sub_module_load

        self.store = sub_module_load(DIR_AWS_OA / "_doc_page_service", "service_store_local")
        self.time_ms = TIME_NOW_MS
        clock = lambda: self.time_ms  # noqa: E731
        self.runner = QueueRunner()
        self.subsystem, _db = self.store.subsystem_local_make(runner=self.runner, time_ms_get=clock)
        subsystem_call = index_local_add(self.store, self.subsystem, clock) if is_indexed else None
        config = config_load()
        # a bucket of no address: its signed addresses are those of memory (url_put_send, url_get_read)
        self.provider, self.resource = provider_local_make(config, config_patch, clock, subsystem_call, "")
        self.db = self.resource["db"]
        self.bucket = self.resource["bucket"]
        name, template, use = template_local_build(config)
        self.template_name = name
        self.store.template_register_local(self.subsystem, name, self.provider.handle, template, dict(use, audience="member", roleList=[ROLE_PRODUCT]))
        self.claims = self.store.claims_local_build(USER_ID, [ROLE_PRODUCT])
        self.claims_other = self.store.claims_local_build(USER_ID_OTHER, [ROLE_PRODUCT])
        self.service_id = ""

    def tick(self, second=1):
        self.time_ms += second * 1000

    def call(self, method, path, args=None, claims=None):
        args = args or {}
        _status, answer = self.subsystem.request(method, path, args if method == "GET" else {}, args if method == "POST" else {}, claims or self.claims, {})
        if set(answer) - {"code", "message", "data"}:
            raise TestFail(f"an answer has another key than code, message, data: {sorted(answer)}")
        return answer

    def data(self, method, path, args=None, claims=None):
        answer = self.call(method, path, args, claims)
        if answer["code"] != 0:
            raise TestFail(f"{method} {path} answered {answer['code']}: {answer.get('message')} {answer.get('data') or ''}")
        return answer["data"]

    def cloud_make(self, claims=None):
        made = self.data("POST", "/instance/create", {"templateName": self.template_name}, claims)
        if claims is None:
            self.service_id = made["instance"]["serviceId"]
        return made["instance"]["serviceId"]

    def index_space_make(self, claims=None):
        return self.data("POST", "/instance/create", {"templateName": "text-index"}, claims)

    def api(self, name, params=None, claims=None):
        self.tick()
        # a page names the template: the subsystem answers with the one cloud of the account
        return self.call("POST", "/api/call", {"target": {"templateName": self.template_name}, "api": name, "params": params or {}}, claims)

    def api_data(self, name, params=None, claims=None):
        answer = self.api(name, params, claims)
        if answer["code"] != 0:
            raise TestFail(f"{name} answered {answer['code']}: {answer.get('message')} {answer.get('data') or ''}")
        return answer["data"]

    def refused(self, name, params, code, reason=None):
        answer = self.api(name, params)
        data = answer.get("data") or {}
        return answer["code"] == code and (reason is None or data.get("reason") == reason or data.get("limit") == reason)

    def job_run(self, name, params=None):
        """an async api: asked, its job run, its answer."""
        answer = self.api_data(name, params)
        self.runner.run_all()
        job = self.data("GET", "/job/get", {"serviceId": self.service_id, "jobId": answer["job"]["jobId"]})["job"]
        if job["status"] != "done" or job["result"]["code"] != 0:
            raise TestFail(f"the job of {name} ended {job['status']}: {job.get('result')}")
        return job["result"]["data"]

    def key_list(self, prefix):
        return [key for key in self.db.key_scan() if key[0].startswith(prefix)]


def tab_of(title, url=None, **more):
    return dict({"title": title, "url": url or f"https://example.com/{title.lower().replace(' ', '-')}"}, **more)


# ------------------------------------------------------------------- the cloud


def test_cloud():
    step("cloud: what is declared")
    bench = Bench()
    expose = bench.provider.handle({"kind": "service", "op": "expose"})["data"]["expose"]
    api_list = sorted(one["name"] for one in expose["apiList"])
    check(api_list == API_NAME_LIST, f"the apis declared are those the contract says ({len(API_NAME_LIST)})")
    check(expose["instance"]["mode"] == "single" and [one["name"] for one in expose["dependencyList"]] == ["text-index"], "a cloud is one per account, and relies on text-index (not required)")

    step("cloud: one per account, for who holds the role of the product")
    plain = bench.store.claims_local_build("local0000plain00", [])
    answer = bench.call("POST", "/instance/create", {"templateName": bench.template_name}, plain)
    check(answer["code"] in (-8, -3), "an account without the role makes no cloud")
    service_id = bench.cloud_make()
    check(bench.call("POST", "/instance/create", {"templateName": bench.template_name})["code"] == -10, "a second one is refused: one per account")
    check(bench.api_data("cloudGet")["count"]["window"] == 0, "a page names the template, and the subsystem answers the cloud of the account")

    step("cloud: another account reaches nothing of it")
    bench.cloud_make(bench.claims_other)
    window_id = bench.api_data("windowCreate", {"title": "Mine", "tabList": [tab_of("A")]})["window"]["windowId"]
    check(bench.api_data("windowList", {}, bench.claims_other)["windowList"] == [], "another account has its own cloud, empty")
    answer = bench.call("POST", "/api/call", {"target": {"serviceId": service_id}, "api": "windowSet", "params": {"windowId": window_id, "title": "x"}}, bench.claims_other)
    check(answer["code"] in (-3, -8), "nor by naming the instance of this account")
    check(bench.api("windowSet", {"windowId": window_id, "title": "x"}, bench.claims_other)["code"] == -3, "nor by naming the window in its own cloud")

    step("cloud: removed with its instance")
    tree_id = bench.api_data("treeCreate", {"name": "Tree"})["tree"]["treeId"]
    snapshot_upload(bench, {"windowList": []})
    capture_upload(bench, "<html>mine</html>", url="https://mine.example.com/", title="Mine")
    check(bench.key_list(f"n#{tree_id}") and len(bench.bucket.key_list()) == 2, "a tree, a snapshot and a capture are kept")
    bench.data("POST", "/instance/delete", {"serviceId": service_id})
    check(bench.key_list(f"c#{service_id}") == [] and bench.key_list(f"n#{tree_id}") == [] and bench.bucket.key_list() == [], "nothing of the cloud is left: no row, no node, no snapshot, no capture")


# ------------------------------------------------------------- windows and tabs


def test_tab():
    bench = Bench(config_patch={"limit": {"windowCountMax": 4, "batchCountMax": 6}})
    bench.cloud_make()
    step("tab: a window kept with its tabs, their groups, in their order")
    made = bench.api_data("windowCreate", {
        "title": "", "tabList": [tab_of("One", groupKey="g"), tab_of("Two", groupKey="g"), tab_of("Three", isPinned=True), tab_of("Pic", favIconUrl="data:image/png;base64,AAAA")],
        "groupList": [{"key": "g", "title": "Work", "color": "blue"}],
    })
    window = made["window"]
    check(window["title"] == "Window 1" and window["tabCount"] == 4, "an empty title is Window N; the window says how many tabs it holds")
    group_id = window["groupList"][0]["groupId"]
    check([tab["groupId"] == group_id for tab in made["tabList"]] == [True, True, False, False] and made["tabList"][2]["isPinned"], "the tabs of a group name it; a pinned tab is kept pinned")
    check(made["tabList"][3]["favIconUrl"] == "", "a picture written into an address is not kept")
    listed = bench.api_data("tabList", {"windowId": window["windowId"]})["tabList"]
    check([tab["title"] for tab in listed] == ["One", "Two", "Three", "Pic"], "the tabs come back in the order they were given")
    bench.api_data("tabCreate", {"windowId": window["windowId"], "tabList": [tab_of("Between")], "index": 1})
    check([tab["title"] for tab in bench.api_data("tabList", {"windowId": window["windowId"]})["tabList"]] == ["One", "Between", "Two", "Three", "Pic"], "a tab put at an index stands there")
    check(bench.refused("windowCreate", {"tabList": [tab_of("x", url="not an address")]}, -1), "an address without a scheme is refused")
    check(bench.refused("tabCreate", {"windowId": window["windowId"], "tabList": [tab_of(str(one)) for one in range(7)]}, -10, "batchCountMax"), "one call gives so many tabs at most")

    step("tab: windows in order, moved")
    second = bench.api_data("windowCreate", {"title": "Second", "tabList": [tab_of("S1"), tab_of("S2")]})["window"]
    third = bench.api_data("windowCreate", {"title": "Third", "index": 0})["window"]
    check([one["title"] for one in bench.api_data("windowList")["windowList"]] == ["Third", "Window 1", "Second"], "a window put at index 0 comes first")
    bench.api_data("windowMove", {"windowIdList": [third["windowId"]]})
    check([one["title"] for one in bench.api_data("windowList")["windowList"]] == ["Window 1", "Second", "Third"], "moved to the end")
    every = bench.api_data("tabList", {"limit": 3})
    check([tab["title"] for tab in every["tabList"]] == ["One", "Between", "Two"] and every["total"] == 7 and every["cursor"], "every tab, in the order of the windows, a page at a time")
    rest = bench.api_data("tabList", {"limit": 3, "cursor": every["cursor"]})
    check([tab["title"] for tab in rest["tabList"]] == ["Three", "Pic", "S1"], "the page after")

    step("tab: moved between windows, changed, tagged")
    tab_by_title = {tab["title"]: tab for tab in bench.api_data("tabList")["tabList"]}
    bench.api_data("tabMove", {"tabIdList": [tab_by_title["One"]["tabId"]], "windowId": second["windowId"], "index": 1})
    second_tabs = bench.api_data("tabList", {"windowId": second["windowId"]})["tabList"]
    check([tab["title"] for tab in second_tabs] == ["S1", "One", "S2"] and second_tabs[1]["groupId"] == "", "a tab moved into another window stands where it was put, out of its group")
    bench.api_data("tabMove", {"tabIdList": [tab_by_title["Pic"]["tabId"], tab_by_title["Two"]["tabId"]], "windowId": window["windowId"], "index": 0})
    check([tab["title"] for tab in bench.api_data("tabList", {"windowId": window["windowId"]})["tabList"]] == ["Pic", "Two", "Between", "Three"], "tabs moved inside their window, in the order named")
    changed = bench.api_data("tabSet", {"tabId": tab_by_title["Two"]["tabId"], "title": "Two again", "note": "read later"})["tab"]
    check(changed["title"] == "Two again" and changed["note"] == "read later" and changed["url"] == tab_by_title["Two"]["url"], "a tab's title and note changed, its address kept")
    tag = bench.api_data("tagCreate", {"name": "Read", "color": "blue"})["tag"]
    check(bench.refused("tagCreate", {"name": "read"}, -8, "nameTaken"), "a tag name is its own, whatever its case")
    bench.api_data("tabTag", {"tabIdList": [tab_by_title["Three"]["tabId"], tab_by_title["S1"]["tabId"]], "tagIdAddList": [tag["tagId"]]})
    check([tab["title"] for tab in bench.api_data("tabList", {"tagId": tag["tagId"]})["tabList"]] == ["Three", "S1"], "the tabs of a tag")
    removed = bench.api_data("tagRemove", {"tagId": tag["tagId"]})
    check(removed["tabCount"] == 2 and bench.api_data("tabList", {"tagId": tag["tagId"]})["tabList"] == [], "a tag removed is taken from its tabs")
    check(bench.refused("tabTag", {"tabIdList": [tab_by_title["Three"]["tabId"]], "tagIdAddList": [tag["tagId"]]}, -3), "a tag that is no more is not given")

    step("tab: the trash")
    trashed = bench.api_data("trash", {"windowIdList": [second["windowId"]], "tabIdList": [tab_by_title["Three"]["tabId"]]})
    check(trashed == {"windowIdList": [second["windowId"]], "tabIdList": [tab_by_title["Three"]["tabId"]]}, "a window and a tab go to the trash")
    check([tab["title"] for tab in bench.api_data("tabList")["tabList"]] == ["Pic", "Two again", "Between"], "what is in the trash, and the tabs a window took with it, are not listed")
    in_trash = bench.api_data("trashList")
    check([one["title"] for one in in_trash["windowList"]] == ["Second"] and in_trash["windowList"][0]["tabCount"] == 3 and [one["title"] for one in in_trash["tabList"]] == ["Three"], "the trash holds the window (with its tabs) and the tab trashed alone")
    check(bench.refused("tabMove", {"tabIdList": [tab_by_title["Three"]["tabId"]], "windowId": window["windowId"]}, -8, "tabTrashed"), "a tab in the trash is restored, not moved")
    check(bench.refused("remove", {"tabIdList": [tab_by_title["Pic"]["tabId"]]}, -8, "notTrashed"), "what is not in the trash is not removed for good")
    bench.api_data("trash", {"tabIdList": [tab_by_title["S2"]["tabId"]]})
    bench.api_data("restore", {"tabIdList": [tab_by_title["S2"]["tabId"]]})
    check([one["title"] for one in bench.api_data("windowList")["windowList"]] == ["Window 1", "Second", "Third"], "a tab restored brings its window out of the trash with it, in its place")
    check([tab["title"] for tab in bench.api_data("tabList", {"windowId": second["windowId"]})["tabList"]] == ["S1", "One", "S2"], "with the tabs it took")
    bench.api_data("restore", {"tabIdList": [tab_by_title["Three"]["tabId"]], "windowIdTo": third["windowId"]})
    check([tab["title"] for tab in bench.api_data("tabList", {"windowId": third["windowId"]})["tabList"]] == ["Three"], "a tab restored into another window")
    bench.api_data("trash", {"windowIdList": [second["windowId"]]})
    gone = bench.api_data("remove", {"windowIdList": [second["windowId"]]})
    check(len(gone["tabIdList"]) == 3 and bench.api_data("trashList") == {"windowList": [], "tabList": []}, "a window removed for good with every tab it held")
    check(bench.api("windowSet", {"windowId": second["windowId"], "title": "x"})["code"] == -3, "and is no more")

    step("tab: limits")
    bench.api_data("windowCreate", {"title": "Four"})
    bench.api_data("windowCreate", {"title": "Five"})
    check(bench.refused("windowCreate", {"title": "Six"}, -10, "windowCountMax"), "a cloud keeps so many windows")
    count = bench.api_data("cloudGet")["count"]
    check(count["window"] == 4 and count["tab"] == 4 and count["tabTrashed"] == 0, "the cloud counts what it holds")


# ------------------------------------------------------------- bookmark trees


def node_tree_of(node_list):
    """the titles of a node list read in order, each indented by its depth."""
    depth_by_id = {}
    out = []
    for node in node_list:
        depth = depth_by_id.get(node["parentId"], -1) + 1
        depth_by_id[node["nodeId"]] = depth
        out.append("  " * depth + (node["title"] or "/"))
    return out


def test_bookmark():
    bench = Bench(config_patch={"limit": {"batchCountMax": 4}})
    bench.cloud_make()
    step("bookmark: a tree, folders and bookmarks")
    tree = bench.api_data("treeCreate", {})["tree"]
    check(tree["name"] == "Bookmarks 1" and tree["nodeCount"] == 0 and tree["rootId"], "a tree holds its root folder alone; an empty name is Bookmarks N")
    root = tree["rootId"]
    tree_id = tree["treeId"]
    bar = bench.api_data("nodeCreate", {"treeId": tree_id, "parentId": root, "kind": "folder", "title": "Bar"})["node"]
    bench.api_data("nodeCreate", {"treeId": tree_id, "parentId": bar["nodeId"], "kind": "bookmark", "title": "Docs", "url": "https://docs.example.com/"})
    news = bench.api_data("nodeCreate", {"treeId": tree_id, "parentId": bar["nodeId"], "kind": "bookmark", "title": "News", "url": "https://news.example.com/", "index": 0})["node"]
    check(bench.refused("nodeCreate", {"treeId": tree_id, "parentId": news["nodeId"], "kind": "bookmark", "title": "x", "url": "https://x/"}, -8, "notFolder"), "nothing is put into a bookmark")
    check(bench.refused("nodeCreate", {"treeId": tree_id, "parentId": root, "kind": "bookmark", "title": "x"}, -1), "a bookmark has an address")
    listed = bench.api_data("nodeList", {"treeId": tree_id})
    check(node_tree_of(listed["nodeList"]) == ["/", "  Bar", "    News", "    Docs"] and listed["tree"]["nodeCount"] == 3, "read in the order a tree is read, a folder before what it holds")

    step("bookmark: a part of a browser's bookmarks imported, in parts")
    part_one = [
        {"key": "a", "kind": "folder", "title": "Imported"},
        {"key": "b", "parentKey": "a", "kind": "bookmark", "title": "B", "url": "https://b.example.com/"},
        {"key": "c", "parentKey": "a", "kind": "folder", "title": "Inner"},
        {"key": "d", "parentKey": "c", "kind": "bookmark", "title": "D", "url": "https://d.example.com/", "timeAddMs": 1700000000000},
    ]
    one = bench.api_data("nodeImport", {"treeId": tree_id, "parentId": root, "nodeList": part_one, "index": 0})
    check(sorted(one["idByKey"]) == ["a", "b", "c", "d"] and one["count"] == 4, "the first part: the id each key was given")
    part_two = [
        {"key": "e", "parentId": one["idByKey"]["c"], "kind": "bookmark", "title": "E", "url": "https://e.example.com/"},
        {"key": "f", "kind": "bookmark", "title": "F", "url": "https://f.example.com/"},
    ]
    bench.api_data("nodeImport", {"treeId": tree_id, "parentId": root, "nodeList": part_two, "index": 1})
    check(bench.refused("nodeImport", {"treeId": tree_id, "parentId": root, "nodeList": [{"key": str(n), "kind": "folder"} for n in range(5)]}, -10, "batchCountMax"), "a part holds so many at most")
    check(bench.refused("nodeImport", {"treeId": tree_id, "parentId": root, "nodeList": [{"key": "x", "parentKey": "y", "kind": "folder"}]}, -1), "a parentKey names an item before it")
    listed = bench.api_data("nodeList", {"treeId": tree_id})
    check(node_tree_of(listed["nodeList"]) == ["/", "  Imported", "    B", "    Inner", "      D", "      E", "  F", "  Bar", "    News", "    Docs"], "the parts make one tree: what a later part puts into a folder of an earlier one goes at its end")
    node_by_title = {node["title"]: node for node in listed["nodeList"]}
    check(node_by_title["D"]["timeAddMs"] == 1700000000000, "a bookmark keeps when it was added in the browser")
    sub = bench.api_data("nodeList", {"treeId": tree_id, "nodeId": node_by_title["Imported"]["nodeId"], "limit": 2})
    check(node_tree_of(sub["nodeList"]) == ["Imported", "  B"] and sub["total"] == 5 and sub["cursor"] == "2", "the subtree of one node, itself first, a page at a time")

    step("bookmark: moved, never into itself")
    check(bench.refused("nodeMove", {"treeId": tree_id, "nodeIdList": [node_by_title["Imported"]["nodeId"]], "parentId": node_by_title["Inner"]["nodeId"]}, -8, "intoItself"), "a folder is not put into what it holds")
    check(bench.refused("nodeMove", {"treeId": tree_id, "nodeIdList": [root], "parentId": bar["nodeId"]}, -8, "root"), "the root folder stays")
    bench.api_data("nodeMove", {"treeId": tree_id, "nodeIdList": [node_by_title["Inner"]["nodeId"], node_by_title["F"]["nodeId"]], "parentId": bar["nodeId"], "index": 1})
    check(node_tree_of(bench.api_data("nodeList", {"treeId": tree_id})["nodeList"]) == ["/", "  Imported", "    B", "  Bar", "    News", "    Inner", "      D", "      E", "    F", "    Docs"], "a folder moves with what it holds, in the order named, at the index")
    other = bench.api_data("treeCreate", {"name": "Other"})["tree"]
    moved = bench.api_data("nodeMove", {"treeId": tree_id, "nodeIdList": [bar["nodeId"]], "parentId": other["rootId"], "treeIdTo": other["treeId"]})
    check(moved["movedCount"] == 7, "into another tree, with everything it holds")
    check(node_tree_of(bench.api_data("nodeList", {"treeId": other["treeId"]})["nodeList"]) == ["/", "  Bar", "    News", "    Inner", "      D", "      E", "    F", "    Docs"], "the other tree holds them now")
    tree_list = bench.api_data("treeList")["treeList"]
    check([(one["name"], one["nodeCount"]) for one in tree_list] == [("Bookmarks 1", 2), ("Other", 7)], "each tree counts what it holds")
    bench.api_data("nodeSet", {"treeId": other["treeId"], "nodeId": node_by_title["Docs"]["nodeId"], "title": "Docs!", "url": "https://docs2.example.com/"})
    check(bench.refused("nodeSet", {"treeId": other["treeId"], "nodeId": node_by_title["Inner"]["nodeId"], "url": "https://x/"}, -1), "only a bookmark has an address")

    step("bookmark: removed with what they hold; a tree removed")
    gone = bench.api_data("nodeRemove", {"treeId": other["treeId"], "nodeIdList": [node_by_title["Inner"]["nodeId"], node_by_title["D"]["nodeId"]]})
    check(gone["removedCount"] == 3 and gone["nodeIdList"] == [node_by_title["Inner"]["nodeId"]], "a folder removed with what it holds; a node inside one named is not taken twice")
    bench.api_data("treeMove", {"treeIdList": [other["treeId"]], "index": 0})
    check([one["name"] for one in bench.api_data("treeList")["treeList"]] == ["Other", "Bookmarks 1"], "trees in their order")
    removed = bench.job_run("treeRemove", {"treeId": other["treeId"]})
    check(removed["nodeRemovedCount"] == 5 and bench.key_list(f"n#{other['treeId']}") == [] and [one["name"] for one in bench.api_data("treeList")["treeList"]] == ["Bookmarks 1"], "a tree removed as a job, every node of it")


# -------------------------------------------------------------------- snapshots


def snapshot_upload(bench, content, **more):
    data = gzip.compress(json.dumps(content).encode("utf-8"))
    started = bench.api_data("snapshotUploadStart", dict({"sizeStoredByte": len(data), "sizeByte": len(json.dumps(content)), "windowCount": len(content.get("windowList") or []), "tabCount": 1, "zoneMin": 540, "deviceName": "desk"}, **more))
    status = bench.bucket.url_put_send(started["upload"]["url"], started["upload"]["headerMap"], data)
    if status != 200:
        raise TestFail(f"the upload to the signed address answered {status}")
    return bench.api_data("snapshotUploadEnd", {"snapshotId": started["snapshot"]["snapshotId"]})


def test_snapshot():
    bench = Bench(config_patch={"limit": {"snapshotKeepCount": 2}})
    bench.cloud_make()
    step("snapshot: kept once its bytes are there")
    content = {"snapshotId": "20261212_120000_ab12cd34", "windowList": [{"tabs": [{"title": "One", "url": "https://one/"}]}]}
    data = gzip.compress(json.dumps(content).encode("utf-8"))
    started = bench.api_data("snapshotUploadStart", {"sizeStoredByte": len(data), "timeTakeMs": TIME_NOW_MS - 60000, "zoneMin": 540, "label": "before the trip", "deviceName": "desk", "browser": "Chrome", "windowCount": 1, "tabCount": 1, "snapshotIdLocal": content["snapshotId"]})
    snapshot_id = started["snapshot"]["snapshotId"]
    check(started["snapshot"]["state"] == "uploading" and started["upload"]["method"] == "PUT", "an upload begins: a signed address to put the gzip to")
    check(bench.refused("snapshotUploadEnd", {"snapshotId": snapshot_id}, -8, "notUploaded"), "not kept while its bytes are not there")
    check(bench.bucket.url_put_send(started["upload"]["url"], started["upload"]["headerMap"], data + b"x") == 403, "the address takes the size it was signed for alone")
    bench.bucket.url_put_send(started["upload"]["url"], started["upload"]["headerMap"], data)
    kept = bench.api_data("snapshotUploadEnd", {"snapshotId": snapshot_id})
    check(kept["snapshot"]["state"] == "kept" and kept["removedSnapshotIdList"] == [], "kept once they are there")
    check(bench.api_data("snapshotList")["snapshotList"][0]["label"] == "before the trip", "listed")
    got = bench.api_data("snapshotGet", {"snapshotId": snapshot_id})
    status, body = bench.bucket.url_get_read(got["url"])
    check(status == 200 and json.loads(gzip.decompress(body)) == content, "read back by a signed address")
    check(bench.api_data("snapshotContentGet", {"snapshotId": snapshot_id})["content"] == content, "or whole, here")
    check(bench.refused("snapshotUploadStart", {"sizeStoredByte": 10 ** 9}, -10, "snapshotSizeMax"), "a snapshot is kept up to a size")

    step("snapshot: the oldest removed beyond what a cloud keeps, a pinned one never")
    bench.api_data("snapshotSet", {"snapshotId": snapshot_id, "isPinned": True})
    second = snapshot_upload(bench, {"windowList": []}, timeTakeMs=TIME_NOW_MS - 30000)["snapshot"]["snapshotId"]
    third = snapshot_upload(bench, {"windowList": []}, timeTakeMs=TIME_NOW_MS - 20000)
    check(third["removedSnapshotIdList"] == [], "the pinned one is kept beyond the count")
    fourth = snapshot_upload(bench, {"windowList": []}, timeTakeMs=TIME_NOW_MS - 10000)
    check(fourth["removedSnapshotIdList"] == [second], "the oldest not pinned goes when the count is passed")
    listed = bench.api_data("snapshotList")
    check(len(listed["snapshotList"]) == 3 and listed["snapshotList"][-1]["snapshotId"] == snapshot_id, "the latest taken first")
    bench.api_data("snapshotRemove", {"snapshotIdList": [snapshot_id]})
    check(len(bench.api_data("snapshotList")["snapshotList"]) == 2 and not bench.bucket.head(f"snapshot/{bench.service_id}/{snapshot_id}.json.gz"), "removed with its bytes")


# --------------------------------------------------------------------- captures


def capture_upload(bench, html, **more):
    """a page kept as a capture: its gzip put to the signed address, then kept -> the capture."""
    page = html.encode("utf-8")
    data = gzip.compress(page)
    started = bench.api_data("captureUploadStart", dict({"sizeStoredByte": len(data), "sizeByte": len(page), "zoneMin": 540}, **more))
    status = bench.bucket.url_put_send(started["upload"]["url"], started["upload"]["headerMap"], data)
    if status != 200:
        raise TestFail(f"the upload to the signed address answered {status}")
    return bench.api_data("captureUploadEnd", {"captureId": started["capture"]["captureId"]})["capture"]


def test_capture():
    bench = Bench(config_patch={"limit": {"captureCountMax": 5, "captureSizeMax": 4096}})
    bench.cloud_make()
    made = bench.api_data("windowCreate", {"title": "Reading", "tabList": [tab_of("Docs", url="https://docs.example.com/guide"), tab_of("News", url="https://news.example.com/")]})
    docs, news = made["tabList"]

    step("capture: kept once its bytes are there, on its own")
    html = "<!DOCTYPE html><html><head><title>Docs</title></head><body>the guide as it was</body></html>"
    page = html.encode("utf-8")
    data = gzip.compress(page)
    started = bench.api_data("captureUploadStart", {
        "url": "https://docs.example.com/guide", "title": "Docs", "sizeStoredByte": len(data), "sizeByte": len(page),
        "timeCaptureMs": TIME_NOW_MS - 60000, "zoneMin": 540, "sha256": "a" * 64, "engine": "single-file-core 1.33.2",
    })
    capture_id = started["capture"]["captureId"]
    check(started["capture"]["state"] == "uploading" and started["upload"]["method"] == "PUT" and started["capture"]["tabId"] == "" and started["capture"]["tab"] is None, "an upload begins: a signed address to put the gzip to; it names no tab")
    check(bench.refused("captureUploadEnd", {"captureId": capture_id}, -8, "notUploaded"), "not kept while its bytes are not there")
    check(bench.api_data("captureList")["captureList"] == [], "nor listed")
    bench.bucket.url_put_send(started["upload"]["url"], started["upload"]["headerMap"], data)
    kept = bench.api_data("captureUploadEnd", {"captureId": capture_id})["capture"]
    check(kept["state"] == "kept" and kept["zoneMin"] == 540 and kept["timeCaptureMs"] == TIME_NOW_MS - 60000 and kept["contentType"] == "text/html", "kept once they are there, with when it was captured and the zone")
    got = bench.api_data("captureGet", {"captureId": capture_id})
    status, body = bench.bucket.url_get_read(got["url"])
    check(status == 200 and gzip.decompress(body).decode("utf-8") == html and got["capture"]["sha256"] == "a" * 64, "read back by a signed address: the page as it was")
    check(bench.refused("captureUploadStart", {"url": "no address", "sizeStoredByte": 10}, -1), "the address of the page is an address")
    check(bench.refused("captureUploadStart", {"url": "https://x.example.com/", "sizeStoredByte": 10, "zoneMin": 5000}, -1), "the zone is an offset in minutes")
    check(bench.refused("captureUploadStart", {"url": "https://x.example.com/", "sizeStoredByte": 5000}, -10, "captureSizeMax"), "a capture is kept up to a size")
    check(bench.refused("captureUploadStart", {"url": "https://x.example.com/", "sizeStoredByte": 10, "tabId": "nosuchtab"}, -3), "a capture is of a tab that is there")

    step("capture: of a tab, several of one tab, given to another")
    first = capture_upload(bench, "<html>docs, first</html>", url=docs["url"], title="Docs", tabId=docs["tabId"], timeCaptureMs=TIME_NOW_MS - 50000)
    second = capture_upload(bench, "<html>docs, second</html>", url=docs["url"], title="Docs", tabId=docs["tabId"], timeCaptureMs=TIME_NOW_MS - 40000)
    check(first["tabId"] == docs["tabId"] and first["tab"]["title"] == "Docs" and first["tab"]["isTrashed"] is False, "a capture of a tab says its tab")
    of_docs = bench.api_data("captureList", {"tabId": docs["tabId"]})
    check([one["captureId"] for one in of_docs["captureList"]] == [second["captureId"], first["captureId"]] and of_docs["total"] == 2, "a tab has several captures, the latest captured first")
    every = bench.api_data("captureList", {"limit": 2})
    check(every["total"] == 3 and every["countTotal"] == 3 and len(every["captureList"]) == 2 and every["cursor"] == "2" and every["countMax"] == 5, "every capture, a page at a time")
    check([one["captureId"] for one in bench.api_data("captureList", {"isUnattached": True})["captureList"]] == [capture_id], "the captures of no tab")
    moved = bench.api_data("captureAttach", {"captureIdList": [capture_id, first["captureId"]], "tabId": news["tabId"]})["captureList"]
    check([one["tabId"] for one in moved] == [news["tabId"], news["tabId"]] and moved[0]["tab"]["title"] == "News", "captures given to another tab")
    check(len(bench.api_data("captureList", {"tabId": news["tabId"]})["captureList"]) == 2 and len(bench.api_data("captureList", {"tabId": docs["tabId"]})["captureList"]) == 1, "each tab has its own")
    freed = bench.api_data("captureAttach", {"captureIdList": [capture_id]})["captureList"]
    check(freed[0]["tabId"] == "" and freed[0]["tab"] is None, "or to none")
    check(bench.refused("captureAttach", {"captureIdList": [capture_id], "tabId": "nosuchtab"}, -3), "not to a tab that is not there")
    changed = bench.api_data("captureSet", {"captureId": capture_id, "title": "The guide", "note": "before the rewrite"})["capture"]
    check(changed["title"] == "The guide" and changed["note"] == "before the rewrite" and changed["url"] == "https://docs.example.com/guide", "its title and note changed, its address kept")

    step("capture: kept when its tab goes")
    bench.api_data("trash", {"tabIdList": [docs["tabId"]]})
    check(bench.api_data("captureList", {"tabId": docs["tabId"]})["captureList"][0]["tab"]["isTrashed"] is True, "a capture of a tab in the trash says so")
    gone = bench.api_data("remove", {"tabIdList": [docs["tabId"]]})
    check(gone["captureDetachedCount"] == 1, "a tab removed for good: its captures stay")
    left = bench.api_data("captureList")["captureList"]
    by_id = {one["captureId"]: one for one in left}
    check(len(left) == 3 and by_id[second["captureId"]]["tabId"] == "" and by_id[second["captureId"]]["tab"] is None and by_id[second["captureId"]]["url"] == docs["url"], "and name no tab: each is still the page with its address, its title and when it was captured")
    got = bench.api_data("captureGet", {"captureId": second["captureId"]})
    check(gzip.decompress(bench.bucket.url_get_read(got["url"])[1]).decode("utf-8") == "<html>docs, second</html>", "its bytes are still read")
    again = bench.api_data("captureAttach", {"captureIdList": [second["captureId"]], "tabId": news["tabId"]})["captureList"]
    check(again[0]["tabId"] == news["tabId"], "and it is given to another tab later")

    step("capture: counted, limited, removed")
    count = bench.api_data("cloudGet")["count"]
    check(count["capture"] == 3 and count["captureByte"] > 0, "the cloud counts its captures")
    capture_upload(bench, "<html>4</html>", url="https://four.example.com/")
    capture_upload(bench, "<html>5</html>", url="https://five.example.com/")
    check(bench.refused("captureUploadStart", {"url": "https://six.example.com/", "sizeStoredByte": 10}, -10, "captureCountMax"), "a cloud keeps so many captures: nothing is removed to make room")
    removed = bench.api_data("captureRemove", {"captureIdList": [capture_id, first["captureId"]]})
    check(removed["captureIdList"] == [capture_id, first["captureId"]] and bench.api_data("captureList")["total"] == 3, "captures removed")
    check(not bench.bucket.head(f"capture/{bench.service_id}/{capture_id}.gz") and bench.bucket.head(f"capture/{bench.service_id}/{second['captureId']}.gz"), "with their bytes, the others kept")
    check(bench.api("captureGet", {"captureId": capture_id})["code"] == -3, "and are no more")
    check(len(bench.api_data("tabList")["tabList"]) == 1, "a capture removed leaves its tab")
    bench.tick(7 * 3600)
    stale = bench.api_data("captureUploadStart", {"url": "https://stale.example.com/", "sizeStoredByte": 10})["capture"]["captureId"]
    bench.tick(7 * 3600)
    bench.api_data("captureList")
    check(bench.api("captureUploadEnd", {"captureId": stale})["code"] == -3, "an upload never ended is forgotten after a while")


# ---------------------------------------------------------------------- extract


RECIPE_CONTENT = {
    "kind": "chat", "fit": [{"select": "[data-turn]"}],
    "message": [{"role": "user", "select": "[data-turn=user]", "content": "text"}, {"role": "assistant", "select": "[data-turn=assistant]"}],
    "drop": ["button"],
}
CHAT_CONTENT = {
    "kind": "chat", "title": "Tide tables", "url": "https://chat.example.com/c/1", "timeMs": TIME_NOW_MS - 86400000,
    "messageList": [{"role": "user", "format": "text", "text": "When is high tide?"}, {"role": "assistant", "format": "markdown", "text": "At **05:40**.", "model": "model-5"}],
}


def test_extract():
    bench = Bench(config_patch={"limit": {"targetCountMax": 3, "recipeCountMax": 4, "recipeSizeMax": 600, "extractCountMax": 3, "extractSizeMax": 2000}})
    bench.cloud_make()
    page = capture_upload(bench, "<html>a chat</html>", url="https://chat.example.com/c/1", title="Tide tables")
    page_other = capture_upload(bench, "<html>another chat</html>", url="https://chat.example.com/c/2", title="Knots")

    step("extract: targets")
    check(bench.api_data("targetList") == {"targetList": [], "countMax": 3}, "a cloud starts with no target")
    chat = bench.api_data("targetCreate", {"name": "Example Chat", "description": "the chats of chat.example.com", "urlPatternList": ["https://chat.example.com/*"], "zoneMin": 540})["target"]
    check(chat["name"] == "Example Chat" and chat["urlPatternList"] == ["https://chat.example.com/*"] and chat["zoneMin"] == 540 and chat["recipeCount"] == 0, "a target made: a name, what it is, the addresses of its pages, when (with the zone)")
    check(bench.refused("targetCreate", {"name": "example chat"}, -2, "nameTaken"), "its name is its own among the targets, whatever the case")
    check(bench.refused("targetCreate", {"name": ""}, -1), "a target has a name")
    other = bench.api_data("targetCreate", {"name": "Another Chat"})["target"]
    renamed = bench.api_data("targetSet", {"targetId": other["targetId"], "name": "Assistant B", "urlPatternList": ["https://b.example.com/chat/*", "https://b.example.org/*"]})["target"]
    check(renamed["name"] == "Assistant B" and len(renamed["urlPatternList"]) == 2 and renamed["description"] == "", "renamed, its addresses changed")
    check([one["name"] for one in bench.api_data("targetList")["targetList"]] == ["Assistant B", "Example Chat"], "listed by name")
    bench.api_data("targetCreate", {"name": "Third"})
    check(bench.refused("targetCreate", {"name": "Fourth"}, -10, "targetCountMax"), "a cloud keeps so many targets")

    step("extract: a recipe is under a target, a draft")
    check(bench.refused("recipeCreate", {"targetId": "nosuchtarget", "name": "x", "content": RECIPE_CONTENT}, -3), "a recipe is made under a target that is there")
    check(bench.refused("recipeCreate", {"targetId": chat["targetId"], "name": "x", "content": "select everything"}, -1), "what it says is data: an object")
    check(bench.refused("recipeCreate", {"targetId": chat["targetId"], "name": "x", "content": {"kind": "chat", "pad": "x" * 700}}, -10, "recipeSizeMax"), "no larger than a recipe may be")
    made = bench.api_data("recipeCreate", {
        "targetId": chat["targetId"], "name": "Turns by data-turn", "content": RECIPE_CONTENT, "description": "the build of December 2026",
        "pageUrl": "https://chat.example.com/c/1", "by": "assistant", "model": "model-x", "zoneMin": 540,
    })["recipe"]
    recipe_id = made["recipeId"]
    check(made["state"] == "draft" and made["version"] == 1 and made["by"] == "assistant" and made["pageUrl"] == "https://chat.example.com/c/1" and made["content"] == RECIPE_CONTENT, "made as a draft at version 1: who wrote it, the page it was written for, what it says")
    check(made["stateList"] == [{"state": "draft", "timeMs": made["timeCreateMs"], "zoneMin": 540, "by": "assistant", "version": 1, "captureId": "", "note": ""}], "its state is a history: the first change says when, with the zone")
    listed = bench.api_data("recipeList", {"targetId": chat["targetId"]})["recipeList"]
    check(len(listed) == 1 and "content" not in listed[0] and listed[0]["sizeByte"] > 0, "listed under its target, without what it says")
    check(bench.api_data("recipeList", {"targetId": other["targetId"]})["recipeList"] == [], "another target holds none")
    check(bench.api_data("targetList")["targetList"][1]["recipeCount"] == 1, "a target counts its recipes")

    step("extract: proven by a run alone")
    check(bench.refused("recipeStateSet", {"recipeId": recipe_id, "state": "proven"}, -8, "notRun"), "not proven before any run")
    check(bench.refused("recipeRunKeep", {"recipeId": recipe_id, "version": 1, "captureId": "nosuchcapture", "isPassed": True}, -3), "a run is on a capture that is there")
    check(bench.refused("recipeRunKeep", {"recipeId": recipe_id, "version": 2, "captureId": page["captureId"], "isPassed": True}, -8, "versionStale"), "and of the version the recipe has now")
    ran = bench.api_data("recipeRunKeep", {"recipeId": recipe_id, "version": 1, "captureId": page["captureId"], "isPassed": False, "messageCount": 2, "coveragePermille": 850, "lostCount": 3, "text": "coverage 85%", "zoneMin": 540})
    check(ran["run"]["isPassed"] is False and ran["run"]["captureTitle"] == "Tide tables" and ran["recipe"]["runList"][-1]["coveragePermille"] == 850, "a run told: on which capture, what came of it")
    check(bench.refused("recipeStateSet", {"recipeId": recipe_id, "state": "proven"}, -8, "runFailed"), "not proven by a run that did not pass")
    tuned = dict(RECIPE_CONTENT, drop=["button", ".label"])
    changed = bench.api_data("recipeSet", {"recipeId": recipe_id, "content": tuned, "description": "labels dropped"})["recipe"]
    check(changed["version"] == 2 and changed["content"] == tuned and changed["description"] == "labels dropped" and changed["state"] == "draft", "a draft is changed: a version more")
    check(bench.api_data("recipeSet", {"recipeId": recipe_id, "content": tuned})["recipe"]["version"] == 2, "the same content again is no change")
    check(bench.refused("recipeStateSet", {"recipeId": recipe_id, "state": "proven"}, -8, "runStale"), "not proven by a run of an earlier version")
    bench.api_data("recipeRunKeep", {"recipeId": recipe_id, "version": 2, "captureId": page["captureId"], "isPassed": True, "messageCount": 2, "coveragePermille": 1000, "zoneMin": 540})
    proven = bench.api_data("recipeStateSet", {"recipeId": recipe_id, "state": "proven", "note": "every word found", "by": "assistant", "zoneMin": 540})["recipe"]
    last = proven["stateList"][-1]
    check(proven["state"] == "proven" and len(proven["stateList"]) == 2 and last["captureId"] == page["captureId"] and last["version"] == 2 and last["zoneMin"] == 540 and last["by"] == "assistant", "proven by its latest run: the change says on which capture, of which version, when, by whom")
    check(len(bench.api_data("recipeStateSet", {"recipeId": recipe_id, "state": "proven"})["recipe"]["stateList"]) == 2, "proven again is no change")
    check(bench.api_data("targetList")["targetList"][1]["recipeProvenCount"] == 1, "a target counts its proven recipes")
    check(bench.refused("recipeSet", {"recipeId": recipe_id, "content": RECIPE_CONTENT}, -8, "proven"), "what a proven recipe says is not changed")
    check(bench.api_data("recipeSet", {"recipeId": recipe_id, "name": "Turns (Dec 2026)"})["recipe"]["name"] == "Turns (Dec 2026)", "its name is")
    back = bench.api_data("recipeStateSet", {"recipeId": recipe_id, "state": "draft", "note": "fails on a newer page", "zoneMin": 540})["recipe"]
    check(back["state"] == "draft" and [one["state"] for one in back["stateList"]] == ["draft", "proven", "draft"] and back["stateList"][-1]["note"] == "fails on a newer page", "set back to draft: the history keeps every change")
    check(bench.api_data("recipeSet", {"recipeId": recipe_id, "content": RECIPE_CONTENT})["recipe"]["version"] == 3, "and changed again")
    check(bench.refused("recipeStateSet", {"recipeId": recipe_id, "state": "ripe"}, -1), "a state is draft or proven")

    step("extract: kept with what it holds")
    check(bench.refused("extractKeep", {"content": {"kind": "table"}}, -1), "what is kept is a chat")
    check(bench.refused("extractKeep", {"content": CHAT_CONTENT, "by": "recipe"}, -1), "an extract found by a recipe names it")
    check(bench.refused("extractKeep", {"content": CHAT_CONTENT, "captureId": "nosuchcapture", "by": "assistant"}, -3), "it is of a capture that is there")
    kept = bench.api_data("extractKeep", {"content": CHAT_CONTENT, "captureId": page["captureId"], "recipeId": recipe_id, "recipeVersion": 3, "isCheckPassed": True, "checkText": "100.0% of the words", "zoneMin": 540})["extract"]
    check(kept["by"] == "recipe" and kept["messageCount"] == 2 and kept["title"] == "Tide tables" and kept["url"] == "https://chat.example.com/c/1" and kept["timePageMs"] == CHAT_CONTENT["timeMs"]
          and kept["capture"]["captureId"] == page["captureId"] and kept["recipe"]["name"] == "Turns (Dec 2026)" and kept["targetId"] == chat["targetId"] and kept["isCheckPassed"] is True and kept["zoneMin"] == 540,
          "kept: of which capture, by which recipe (and its target), how many messages, whether its check passed, when")
    got = bench.api_data("extractGet", {"extractId": kept["extractId"]})
    check(got["content"] == CHAT_CONTENT and got["extract"]["sizeByte"] > got["extract"]["sizeStoredByte"] > 0, "read back as it was kept")
    written = bench.api_data("extractKeep", {"content": dict(CHAT_CONTENT, title="Knots"), "captureId": page_other["captureId"], "by": "assistant", "model": "model-x", "note": "read from the page"})["extract"]
    check(written["by"] == "assistant" and written["recipe"] is None and written["recipeId"] == "" and written["title"] == "Knots" and written["model"] == "model-x", "written by an assistant: no recipe")
    check(bench.refused("extractKeep", {"content": dict(CHAT_CONTENT, messageList=[{"role": "user", "format": "text", "text": "x" * 2100}]), "by": "person"}, -10, "extractSizeMax"), "an extract is kept up to a size")
    every = bench.api_data("extractList")
    check([one["extractId"] for one in every["extractList"]] == [written["extractId"], kept["extractId"]] and every["total"] == 2 and every["countMax"] == 3 and every["byteTotal"] > 0, "listed, the latest made first")
    check([one["extractId"] for one in bench.api_data("extractList", {"captureId": page["captureId"]})["extractList"]] == [kept["extractId"]], "those of one capture")
    noted = bench.api_data("extractSet", {"extractId": kept["extractId"], "note": "checked by hand"})["extract"]
    check(noted["note"] == "checked by hand" and noted["title"] == "Tide tables", "its note changed")
    count = bench.api_data("cloudGet")["count"]
    check(count["target"] == 3 and count["recipe"] == 1 and count["extract"] == 2 and count["extractByte"] > 0, "the cloud counts its targets, recipes and extracts")

    step("extract: an extract stands on its own")
    bench.api_data("captureRemove", {"captureIdList": [page["captureId"]]})
    alone = bench.api_data("extractGet", {"extractId": kept["extractId"]})
    check(alone["extract"]["capture"] is None and alone["extract"]["captureId"] == "" and alone["content"] == CHAT_CONTENT and alone["extract"]["url"] == "https://chat.example.com/c/1", "its capture removed: it stays, naming no capture, with the address of its page")
    second = bench.api_data("recipeCreate", {"targetId": chat["targetId"], "name": "Second", "content": RECIPE_CONTENT})["recipe"]
    check([one["name"] for one in bench.api_data("recipeList")["recipeList"]] == ["Second", "Turns (Dec 2026)"], "recipes, the latest made first")
    check(bench.api_data("recipeRemove", {"recipeIdList": [recipe_id]})["recipeIdList"] == [recipe_id] and bench.api("recipeGet", {"recipeId": recipe_id})["code"] == -3, "a recipe removed")
    check(bench.api_data("extractGet", {"extractId": kept["extractId"]})["extract"]["recipe"] is None, "the extract it found stays, naming no recipe")
    removed = bench.api_data("targetRemove", {"targetId": chat["targetId"]})
    check(removed["recipeRemovedCount"] == 1 and bench.api("recipeGet", {"recipeId": second["recipeId"]})["code"] == -3 and len(bench.api_data("targetList")["targetList"]) == 2, "a target removed takes its recipes")
    bench.api_data("extractKeep", {"content": CHAT_CONTENT, "by": "person"})
    check(bench.refused("extractKeep", {"content": CHAT_CONTENT, "by": "person"}, -10, "extractCountMax"), "a cloud keeps so many extracts")
    gone = bench.api_data("extractRemove", {"extractIdList": [kept["extractId"]]})
    check(gone["extractIdList"] == [kept["extractId"]] and not bench.bucket.head(f"extract/{bench.service_id}/{kept['extractId']}.json.gz") and bench.bucket.head(f"extract/{bench.service_id}/{written['extractId']}.json.gz"), "an extract removed with what it holds, the others kept")

    step("extract: gone with the cloud")
    bench.data("POST", "/instance/delete", {"serviceId": bench.service_id})
    check(bench.key_list(f"c#{bench.service_id}") == [] and not bench.bucket.head(f"extract/{bench.service_id}/{written['extractId']}.json.gz"), "the cloud removed: its targets, recipes and extracts go with it")


# ----------------------------------------------------------------------- search


def test_search():
    bench = Bench()
    bench.cloud_make()
    step("search: an account without an index space")
    window = bench.api_data("windowCreate", {"title": "Reading", "tabList": [tab_of("Python Docs", url="https://docs.python.org/3/"), tab_of("天気予報", url="https://tenki.jp/")]})
    check(bench.api("search", {"query": "py"})["code"] == -4, "a search says it cannot be answered (the index is a dependency the cloud goes without)")
    check(bench.api_data("tabList")["total"] == 2, "everything else is kept as ever")

    step("search: found by any part of a title or an address")
    bench.index_space_make()
    synced = bench.job_run("indexSync")
    check(synced["docCount"] == 3, "the index made from what the cloud keeps (a window, two tabs)")
    found = bench.api_data("search", {"query": "PYTHON"})
    check([hit["kind"] for hit in found["hitList"]] == ["tab"] and found["hitList"][0]["window"]["title"] == "Reading", "a tab by a part of its title, whatever its case, with its window")
    check(len(bench.api_data("search", {"query": "tenki"})["hitList"]) == 1 and len(bench.api_data("search", {"query": "予報"})["hitList"]) == 1, "by a part of its address; char by char in any script")
    tree = bench.api_data("treeCreate", {"name": "Python links"})["tree"]
    bench.api_data("nodeImport", {"treeId": tree["treeId"], "parentId": tree["rootId"], "nodeList": [{"key": "f", "kind": "folder", "title": "Lang"}, {"key": "p", "parentKey": "f", "kind": "bookmark", "title": "PEP index", "url": "https://peps.python.org/"}]})
    found = bench.api_data("search", {"query": "pyth"})
    kind_list = sorted(hit["kind"] for hit in found["hitList"])
    check(kind_list == ["node", "tab", "tree"], "what is written after is followed: a tree and a bookmark found too")
    node_hit = next(hit for hit in found["hitList"] if hit["kind"] == "node")
    check(node_hit["tree"]["name"] == "Python links" and node_hit["parent"]["title"] == "Lang", "a bookmark found says its tree and its folder")
    check([hit["kind"] for hit in bench.api_data("search", {"query": "pyth", "kindList": ["node"]})["hitList"]] == ["node"], "narrowed to some kinds")

    step("search: the trash, and what is removed")
    bench.api_data("trash", {"windowIdList": [window["window"]["windowId"]]})
    check(bench.api_data("search", {"query": "tenki"})["hitList"] == [], "the tabs of a window in the trash are not found")
    check(bench.api_data("search", {"query": "tenki", "isTrashIncluded": True})["hitList"][0]["isTrashed"], "unless the trash is asked")
    bench.api_data("remove", {"windowIdList": [window["window"]["windowId"]]})
    check(bench.api_data("search", {"query": "tenki", "isTrashIncluded": True})["hitList"] == [], "removed for good: not found")
    node_id = node_hit["id"]
    bench.api_data("nodeRemove", {"treeId": tree["treeId"], "nodeIdList": [node_id]})
    check([hit["kind"] for hit in bench.api_data("search", {"query": "pyth"})["hitList"]] == ["tree"], "a bookmark removed: not found")


def main():
    parser = argparse.ArgumentParser(description="the test of the tab cloud on this machine")
    parser.add_argument("item", nargs="?", choices=["cloud", "tab", "bookmark", "snapshot", "capture", "extract", "search"])
    args = parser.parse_args()
    item_by_name = {"cloud": test_cloud, "tab": test_tab, "bookmark": test_bookmark, "snapshot": test_snapshot, "capture": test_capture, "extract": test_extract, "search": test_search}
    for name, item in item_by_name.items():
        if args.item in (None, name):
            item()
    print("all checks passed")


if __name__ == "__main__":
    main()
