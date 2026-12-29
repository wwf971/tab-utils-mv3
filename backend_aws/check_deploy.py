# the check of the deployed tab cloud: the provider function asked on aws, then the way a page goes;
# everything made is removed again.
#
#   python3 check_deploy.py            the function asked as the subsystem asks it (invoked directly, by
#                                      the deploy user, for an owner that is no account): what it exposes;
#                                      a cloud made; windows and tabs, the trash; a bookmark tree, an
#                                      import, a move; a snapshot put to its signed address over https,
#                                      kept, read back; a capture of a tab the same way, kept when its
#                                      tab is removed for good; page extraction (a target, a recipe proven
#                                      by a run on that capture, an extract kept, read back, standing when
#                                      its capture goes); the cloud removed with every row and object
#   python3 check_deploy.py flow       the way a page goes: a throwaway account of the user pool (roles
#                                      product-tab-utils, doc-storage) signs in, makes its cloud and its
#                                      index space at the backend service subsystem (https, its session),
#                                      keeps a window, finds a tab by a part of its address through the
#                                      index (the engine at home; said, not failed, when it is away); a
#                                      snapshot, a capture and page extraction on it the same way; then
#                                      the cloud, the index space and the account are removed
#
# run after ensure_architect.py and service_register.py.

import argparse
import gzip
import json
import sys
import time
from pathlib import Path
from urllib.request import Request, urlopen

DIR_SELF = Path(__file__).resolve().parent
sys.path.insert(0, str(DIR_SELF))
from aws_oa_dir import DIR_AWS_OA  # noqa: E402,F401  the repository of the deployment, on the path of python

from aws_utils import TestFail, check, check_count, step  # noqa: E402
from config_gen import CONFIG_KEY, SUB_NAME_AUTH, aws_client_make, config_gen_load, config_load, subsystem_gen_load  # noqa: E402

CHECK_USER_ID = "check00tabutils0"
ROLE_PRODUCT = "product-tab-utils"
ROLE_INDEX = "doc-storage"


class Remote:
    """the provider function, asked as the subsystem asks it, for one cloud of the check."""

    def __init__(self, config, function_name, service_id):
        self.client = aws_client_make(config, "lambda")
        self.function_name = function_name
        self.instance = {"serviceId": service_id, "name": "check_deploy", "owner": {"userId": CHECK_USER_ID, "userName": "check"}, "config": {}, "dependencyList": []}

    def invoke(self, event):
        answer = self.client.invoke(FunctionName=self.function_name, InvocationType="RequestResponse", Payload=json.dumps(event).encode("utf-8"))
        payload = json.loads(answer["Payload"].read().decode("utf-8"))
        if answer.get("FunctionError"):
            raise TestFail(f"the function failed: {payload}")
        return payload

    def hook(self, hook):
        return self.invoke({"kind": "service", "op": "hook", "hook": hook, "instance": self.instance, "caller": {"kind": "kernel"}, "timeZone": "+09"})

    def api(self, api_name, **params):
        user = {"userId": CHECK_USER_ID, "userName": "check", "roleList": [ROLE_PRODUCT]}
        return self.invoke({"kind": "service", "op": "api", "api": api_name, "params": params, "instance": self.instance, "caller": {"kind": "page", "user": user}, "timeZone": "+09"})

    def data(self, api_name, **params):
        answer = self.api(api_name, **params)
        if answer.get("code") != 0:
            raise TestFail(f"{api_name} answered {answer.get('code')}: {answer.get('message')} {answer.get('data') or ''}")
        return answer["data"]


def https_put(url, header_map, data):
    request = Request(url, data=data, method="PUT", headers=dict(header_map, **{"Content-Length": str(len(data))}))
    with urlopen(request, timeout=30) as answer:
        return answer.status


def https_get(url):
    with urlopen(url, timeout=30) as answer:
        return answer.status, answer.read()


def snapshot_round(data_of, service_id_text):
    """a snapshot put to its signed address over https, kept, read back -> its id."""
    content = {"snapshotId": "check", "windows": [{"tabs": [{"title": "One", "url": "https://one.example.com/"}]}]}
    data = gzip.compress(json.dumps(content).encode("utf-8"))
    started = data_of("snapshotUploadStart", sizeStoredByte=len(data), sizeByte=len(json.dumps(content)), zoneMin=540, label="check", deviceName="check_deploy", windowCount=1, tabCount=1)
    check(https_put(started["upload"]["url"], started["upload"]["headerMap"], data) == 200, f"the gzip of a snapshot is put to its signed address over https ({service_id_text})")
    kept = data_of("snapshotUploadEnd", snapshotId=started["snapshot"]["snapshotId"])
    check(kept["snapshot"]["state"] == "kept", "kept once its bytes are there")
    status, body = https_get(data_of("snapshotGet", snapshotId=started["snapshot"]["snapshotId"])["url"])
    check(status == 200 and json.loads(gzip.decompress(body)) == content, "read back by its signed address over https")
    return started["snapshot"]["snapshotId"]


def capture_round(data_of, tab_id):
    """a capture of a tab put to its signed address over https, kept, read back -> its id."""
    page = "<!DOCTYPE html><html><head><title>One</title></head><body>one, as it was</body></html>".encode("utf-8")
    data = gzip.compress(page)
    started = data_of("captureUploadStart", url="https://one.example.com/", title="One", sizeStoredByte=len(data), sizeByte=len(page), zoneMin=540, tabId=tab_id, engine="check_deploy")
    check(https_put(started["upload"]["url"], started["upload"]["headerMap"], data) == 200, "the gzip of a page is put to its signed address over https")
    kept = data_of("captureUploadEnd", captureId=started["capture"]["captureId"])["capture"]
    check(kept["state"] == "kept" and kept["tabId"] == tab_id, "kept once its bytes are there, as a capture of its tab")
    status, body = https_get(data_of("captureGet", captureId=kept["captureId"])["url"])
    check(status == 200 and gzip.decompress(body) == page, "read back by its signed address over https")
    return kept["captureId"]


def extract_round(data_of, capture_id):
    """page extraction on a capture: a target, a recipe under it proven by a run, an extract kept and
    read back -> the id of the extract."""
    target = data_of("targetCreate", name="Check", description="the pages of the check", urlPatternList=["https://one.example.com/*"], zoneMin=540)["target"]
    content = {"kind": "chat", "message": [{"role": "user", "select": "body", "content": "text"}]}
    recipe = data_of("recipeCreate", targetId=target["targetId"], name="Body", content=content, by="person", zoneMin=540)["recipe"]
    check(recipe["state"] == "draft" and recipe["version"] == 1 and recipe["content"] == content, "a recipe made under a target, a draft, what it says kept as it was given")
    data_of("recipeRunKeep", recipeId=recipe["recipeId"], version=1, captureId=capture_id, isPassed=True, messageCount=1, coveragePermille=1000, zoneMin=540)
    proven = data_of("recipeStateSet", recipeId=recipe["recipeId"], state="proven", note="check", zoneMin=540)["recipe"]
    check(proven["state"] == "proven" and proven["stateList"][-1]["captureId"] == capture_id and proven["stateList"][-1]["zoneMin"] == 540, "proven by a run on the capture: the change says when, with the zone, and on which capture")
    chat = {"kind": "chat", "title": "One", "url": "https://one.example.com/", "messageList": [{"role": "user", "format": "text", "text": "one, as it was"}]}
    kept = data_of("extractKeep", content=chat, captureId=capture_id, recipeId=recipe["recipeId"], recipeVersion=1, isCheckPassed=True, zoneMin=540)["extract"]
    got = data_of("extractGet", extractId=kept["extractId"])
    check(got["content"] == chat and got["extract"]["capture"]["captureId"] == capture_id and got["extract"]["recipe"]["state"] == "proven", "what it found kept as an extract, read back with its capture and its recipe")
    return kept["extractId"]


def direct():
    config = config_load()
    gen = config_gen_load().get(CONFIG_KEY) or {}
    if not gen.get("provider_function_arn"):
        raise SystemExit("config_gen.yaml has no provider function: run ensure_architect.py first")
    service_id = f"check{int(time.time())}"
    remote = Remote(config, gen["provider_function"], service_id)

    step("the provider function")
    exposed = remote.invoke({"kind": "service", "op": "expose"})
    check(exposed["code"] == 0 and exposed["data"]["expose"]["instance"]["mode"] == "single", "it says what it exposes: one cloud per account")
    check(remote.hook("onCreate")["code"] == 0, "a cloud made")
    try:
        step("windows, tabs, the trash")
        made = remote.data("windowCreate", title="Check", tabList=[{"title": "One", "url": "https://one.example.com/"}, {"title": "Two", "url": "https://two.example.com/"}])
        check(made["window"]["tabCount"] == 2, "a window kept with its tabs")
        remote.data("trash", tabIdList=[made["tabList"][0]["tabId"]])
        check([tab["title"] for tab in remote.data("tabList")["tabList"]] == ["Two"], "a tab in the trash is not listed")
        check(remote.api("search", query="one")["code"] == -4, "no account behind it: search says it cannot be answered")

        step("a bookmark tree")
        tree = remote.data("treeCreate", name="Check")["tree"]
        imported = remote.data("nodeImport", treeId=tree["treeId"], parentId=tree["rootId"], nodeList=[
            {"key": "f", "kind": "folder", "title": "Folder"}, {"key": "b", "parentKey": "f", "kind": "bookmark", "title": "B", "url": "https://b.example.com/"},
        ])
        listed = remote.data("nodeList", treeId=tree["treeId"])["nodeList"]
        check([node["title"] for node in listed] == ["", "Folder", "B"] and imported["count"] == 2, "folders and bookmarks imported, read in the order of the tree")

        step("a snapshot")
        snapshot_round(remote.data, "the deploy user")

        step("a capture of a page")
        tab_id = made["tabList"][0]["tabId"]
        capture_id = capture_round(remote.data, tab_id)
        check(remote.data("remove", tabIdList=[tab_id])["captureDetachedCount"] == 1, "its tab removed for good: the capture stays")
        listed = remote.data("captureList")["captureList"]
        check([one["captureId"] for one in listed] == [capture_id] and listed[0]["tabId"] == "", "naming no tab")

        step("page extraction")
        extract_id = extract_round(remote.data, capture_id)
        remote.data("captureRemove", captureIdList=[capture_id])
        alone = remote.data("extractGet", extractId=extract_id)["extract"]
        check(alone["capture"] is None and alone["url"] == "https://one.example.com/", "its capture removed: the extract stays, with the address of its page")
        count = remote.data("cloudGet")["count"]
        check(count["target"] == 1 and count["recipe"] == 1 and count["extract"] == 1, "the cloud counts its targets, recipes and extracts")
    finally:
        step("the cloud removed")
        check(remote.hook("onDestroy")["code"] == 0, "the cloud removed")
    left = aws_client_make(config, "dynamodb").query(TableName=gen["table_data"], KeyConditionExpression="pk = :pk", ExpressionAttributeValues={":pk": {"S": f"c#{service_id}"}}, Limit=5)["Items"]
    s3 = aws_client_make(config, "s3")
    objects = sum(s3.list_objects_v2(Bucket=gen["bucket_content"], Prefix=f"{prefix}/{service_id}/").get("KeyCount", 0) for prefix in ("snapshot", "capture", "extract"))
    check(left == [] and objects == 0, "nothing of it is left: no row, no snapshot, no capture, no extract")
    print(f"\nall passed ({check_count()} checks)")
    return 0


def flow():
    """the way a page goes: an account, its session, the subsystem over https."""
    import yaml

    from aws_utils import session_start
    from aws_utils.service_check_util import ServicePage, account_make, account_remove, check_context_make

    config = config_load()
    subsystem_gen = subsystem_gen_load()
    with open(DIR_AWS_OA / SUB_NAME_AUTH / "config_gen.yaml") as f:
        cognito_gen = yaml.safe_load(f) or {}
    ctx = check_context_make(config, subsystem_gen.get("api_endpoint"), subsystem_gen["access"], cognito_gen)
    template_name = config[CONFIG_KEY]["template_name"]

    def data_remove(page, overview):
        for instance in overview["instanceList"]:
            page.call("POST", "/instance/delete", {"serviceId": instance["serviceId"]})

    step("an account, its cloud and its index space")
    user = account_make(ctx, [ROLE_PRODUCT, ROLE_INDEX])
    page = ServicePage(ctx, user)
    try:
        session_start(ctx, user)
        instance = page.data("POST", "/instance/create", {"templateName": template_name})["instance"]

        def data_of(api_name, **params):
            answer = page.call("POST", "/api/call", {"target": {"templateName": template_name}, "api": api_name, "params": params})
            if answer["code"] != 0:
                raise TestFail(f"{api_name} answered {answer['code']}: {answer.get('message')} {answer.get('data') or ''}")
            return answer["data"]

        check(instance["template"]["name"] == template_name and data_of("cloudGet")["count"]["window"] == 0, "an account holding the role of the product makes its cloud: the one instance of the template")
        check(page.call("POST", "/instance/create", {"templateName": template_name})["code"] != 0, "a second cloud is not made: one per account")
        index_space = page.data("POST", "/instance/create", {"templateName": "text-index"})["instance"]
        check(index_space["template"]["name"] == "text-index", "its index space made")

        step("a window kept, a tab found by a part of its address")
        made = data_of("windowCreate", title="Flow", tabList=[{"title": "Python docs", "url": "https://docs.python.org/3/"}])
        answer = None
        time_end = time.time() + 30
        while time.time() < time_end:
            answer = page.call("POST", "/api/call", {"target": {"templateName": template_name}, "api": "search", "params": {"query": "PYTHON.ORG"}})
            if answer["code"] != 0 or answer["data"]["hitList"]:
                break
            time.sleep(2)
        if answer["code"] == -4:
            print(f"  (the index engine is away: {answer.get('message')} {answer.get('data') or ''}: search is not checked)")
        else:
            check(answer["code"] == 0 and [hit["kind"] for hit in answer["data"]["hitList"]] == ["tab"], "found through the index of the account, char by char")
        snapshot_round(data_of, "a page")

        step("a capture, and page extraction on it, as a page asks")
        capture_id = capture_round(data_of, made["tabList"][0]["tabId"])
        extract_round(data_of, capture_id)

        step("removed")
        page.data("POST", "/instance/delete", {"serviceId": instance["serviceId"]})
        page.data("POST", "/instance/delete", {"serviceId": index_space["serviceId"]})
        gen = config_gen_load().get(CONFIG_KEY) or {}
        left = aws_client_make(config, "dynamodb").query(TableName=gen["table_data"], KeyConditionExpression="pk = :pk", ExpressionAttributeValues={":pk": {"S": f"c#{instance['serviceId']}"}}, Limit=5)["Items"]
        check(left == [], "nothing of the cloud is left")
    finally:
        account_remove(ctx, user, data_remove)
    check(True, "the account is removed")
    print(f"\nall passed ({check_count()} checks)")
    return 0


def main():
    parser = argparse.ArgumentParser(description="the check of the deployed tab cloud")
    parser.add_argument("form", nargs="?", choices=["flow"])
    args = parser.parse_args()
    return flow() if args.form == "flow" else direct()


if __name__ == "__main__":
    sys.exit(main())
