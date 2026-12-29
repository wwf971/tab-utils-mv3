# the tab cloud on this machine, without aws: the backend service subsystem of
# @aws_oa/_doc_page_service in memory with the template "tab-utils" registered, the provider behind
# it on a table and a bucket in memory, and the index service of @aws_oa/_doc_page_index beside it
# (an engine in memory). for the console of ../package (served as a doc page: launch-dev tab-utils)
# and the extension (its backend address set to this one) to be developed against real answers.
#
#   python3 local_serve.py [--port 45261] [--seed] [--assistant]
#
#   --seed        the local account holds a cloud with an index space, two windows of tabs (one group,
#                 a tag), a tab in the trash, a bookmark tree of folders and bookmarks, a snapshot, two
#                 captures of pages (one of a tab, one of none); and, for page extraction (../extract):
#                 a capture of a made-up chat page, a target for such pages, a draft recipe under it
#   --assistant   beside the cloud: the channel of the subsystem (a websocket), the llm service with
#                 its providers and the conversation service, as the assistant of the workbench of
#                 ../extract asks a model through them (@aws_oa/_doc_page_ela/local_serve.py composes
#                 the same). models: mock/echo (no key); claude/… with a key pasted in the page, there
#                 when this runs with the python of @aws_oa/_doc_page_llm_claude/local_env.py. the
#                 module of the conversation service is served at /__module/conversation/
#
# everything is in memory and gone when this stops. nobody signs in: every request is the local
# account (the status of the subsystem says auth.kind "none", so a page asks for no session).
#
#   GET|PUT /__object/content/{key}   an object of the bucket: what a signed address of s3 answers

import argparse
import gzip
import json
import mimetypes
import signal
import sys
import time
from pathlib import Path

DIR_SELF = Path(__file__).resolve().parent
sys.path.insert(0, str(DIR_SELF))
from aws_oa_dir import DIR_AWS_OA  # noqa: E402  the repository of the deployment, on the path of python

from config_gen import config_load  # noqa: E402
from store_local import index_local_add, path_local_add, provider_local_make, template_local_build  # noqa: E402

PORT_DEFAULT = 45261
# who may use the llm service of this machine: everybody (nobody signs in here)
ACCESS_LOCAL = {"use": [{"role": "", "isMfaRequired": False}], "system": [{"role": "", "isMfaRequired": False}]}
MODULE_ROUTE_CONVERSATION = "/__module/conversation/"

# a made-up chat page in the shape such pages are kept in (turns, a bubble of the person, a body of
# the answer, labels and buttons of the page between them, code drawn the page's own way): what the
# workbench of ../extract is tried on. none of it is anyone's chat
CHAT_PAGE = """<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Tide tables for a rowing trip</title></head><body><div id="app">
<nav aria-label="Chat history"><a href="/c/1">An older chat</a><a href="/c/2">Another one</a></nav>
<main><header><button data-testid="model-switcher">Model 5</button><time datetime="2026-06-27T10:15:00+09:00">27 Jun</time></header>
<section data-turn-key="t1" data-conversation-role="user"><h4 class="sr-only">You said:</h4>
<div data-user-message-bubble="true"><div class="whitespace-pre-wrap">When is high tide at the pier?
I row at dawn.</div></div><div class="actions"><button aria-label="Copy">Copy</button><button aria-label="Edit">Edit</button></div></section>
<section data-turn-key="t2" data-conversation-role="assistant" data-model="model-5-large"><h4 class="sr-only">The assistant said:</h4>
<div data-turn-response="true"><div data-response-body="true">
<p>High tide is at <strong>05:40</strong>, so <em>dawn</em> works. See the <a href="https://example.org/tides?pier=1">tide office</a>.</p>
<h3>What to bring</h3><ul><li>A lamp<ul><li>and spare cells</li></ul></li><li>Gloves</li></ul>
<div data-code-block="true" data-language="python"><div data-markdown-copy="exclude" class="code-head"><span>python</span><button>Copy code</button></div>
<pre><code><span class="line">def tide(hour):</span>
<span class="line">    return hour * 2</span></code></pre></div>
<p>Run it with <code>tide(5)</code>.</p>
<table><thead><tr><th>Day</th><th>High</th></tr></thead><tbody><tr><td>Mon</td><td>05:40</td></tr><tr><td>Tue</td><td>06:25</td></tr></tbody></table>
<blockquote><p>Never row alone.</p></blockquote></div></div>
<div class="actions"><button aria-label="Copy">Copy</button><button aria-label="Good answer">Good</button></div></section>
<section data-turn-key="t3" data-conversation-role="user"><h4 class="sr-only">You said:</h4>
<div data-user-message-bubble="true"><div class="whitespace-pre-wrap">And on Tuesday?</div></div></section>
<section data-turn-key="t4" data-conversation-role="assistant" data-model="model-5-large"><h4 class="sr-only">The assistant said:</h4>
<div data-turn-response="true"><div data-response-body="true"><p>On Tuesday it is 06:25.</p></div></div></section>
<form><div contenteditable="true" data-placeholder="Ask anything"></div><p class="disclaimer">Answers can be wrong. Check what matters.</p></form></main></div></body></html>"""
# a recipe for it that still misses things (the labels of the page stand outside every message,
# the button of a code block is shown and not written): what a draft looks like, and what tuning mends
CHAT_RECIPE_DRAFT = {
    "kind": "chat", "fit": [{"select": "[data-turn-key]"}], "area": "[data-turn-key]",
    "message": [
        {"role": "user", "select": "[data-user-message-bubble=true]", "content": "text"},
        {"role": "assistant", "select": "[data-response-body]", "model": {"closest": "[data-turn-key]", "attr": "data-model"}},
    ],
    "time": {"select": "main time", "attr": "datetime"},
}


def seed(subsystem, claims, template_name, bucket):
    """the cloud of the local account, its index space, and some of everything."""

    def ask(method, path, args):
        _status, answer = subsystem.request(method, path, args if method == "GET" else {}, args if method == "POST" else {}, claims, {})
        if answer["code"] != 0:
            raise SystemExit(f"{method} {path} {args.get('api') or ''} answered {answer['code']}: {answer.get('message')} {answer.get('data') or ''}")
        return answer["data"]

    service_id = ask("POST", "/instance/create", {"templateName": template_name})["instance"]["serviceId"]
    ask("POST", "/instance/create", {"templateName": "text-index"})

    def api(api_name, **params):
        return ask("POST", "/api/call", {"target": {"serviceId": service_id}, "api": api_name, "params": params})

    tag_id = api("tagCreate", name="Read later", color="blue")["tag"]["tagId"]
    research = api("windowCreate", title="Research", groupList=[{"key": "py", "title": "Python", "color": "blue"}], tabList=[
        {"title": "Python 3 documentation", "url": "https://docs.python.org/3/", "groupKey": "py"},
        {"title": "PEP 8 – Style Guide for Python Code", "url": "https://peps.python.org/pep-0008/", "groupKey": "py"},
        {"title": "MDN Web Docs", "url": "https://developer.mozilla.org/"},
        {"title": "天気予報 - tenki.jp", "url": "https://tenki.jp/"},
    ])
    made = api("windowCreate", title="Shopping", tagIdList=[tag_id], tabList=[
        {"title": "Keyboards", "url": "https://example.com/keyboards"},
        {"title": "Headphones", "url": "https://example.com/headphones"},
        {"title": "Old cart", "url": "https://example.com/cart"},
    ])
    api("trash", tabIdList=[made["tabList"][2]["tabId"]])
    tree = api("treeCreate", name="Laptop bookmarks")["tree"]
    api("nodeImport", treeId=tree["treeId"], parentId=tree["rootId"], nodeList=[
        {"key": "bar", "kind": "folder", "title": "Bookmarks bar"},
        {"key": "gh", "parentKey": "bar", "kind": "bookmark", "title": "GitHub", "url": "https://github.com/"},
        {"key": "dev", "parentKey": "bar", "kind": "folder", "title": "Dev"},
        {"key": "aws", "parentKey": "dev", "kind": "bookmark", "title": "AWS console", "url": "https://console.aws.amazon.com/"},
        {"key": "mdn", "parentKey": "dev", "kind": "bookmark", "title": "MDN", "url": "https://developer.mozilla.org/"},
        {"key": "other", "kind": "folder", "title": "Other bookmarks"},
        {"key": "news", "parentKey": "other", "kind": "bookmark", "title": "Hacker News", "url": "https://news.ycombinator.com/"},
    ])
    api("treeCreate", name="Work")
    content = {
        "snapshotId": "20261216_090000_00_a1b2c3d4", "snapshotGenerateAtMs": int(time.time() * 1000) - 3600 * 1000,
        "windows": [{"windowSourceId": 1, "tabs": [{"tabSourceId": 1, "title": "Python 3 documentation", "url": "https://docs.python.org/3/"}], "groups": []}],
    }
    data = gzip.compress(json.dumps(content).encode("utf-8"))
    started = api("snapshotUploadStart", sizeStoredByte=len(data), sizeByte=len(json.dumps(content)), timeTakeMs=content["snapshotGenerateAtMs"], zoneMin=540,
                  label="Seeded", deviceName="this machine", browser="Chrome", windowCount=1, tabCount=1, snapshotIdLocal=content["snapshotId"])
    key = started["upload"]["url"].split("/__object/content/", 1)[1]
    bucket.put_signed(key, data, "application/gzip")
    api("snapshotUploadEnd", snapshotId=started["snapshot"]["snapshotId"])

    def capture_keep(title, url, body, minute_ago, tab_id=None):
        page = f"<!DOCTYPE html><html><head><meta charset=\"utf-8\"><title>{title}</title></head><body><h1>{title}</h1><p>{body}</p></body></html>".encode("utf-8")
        data = gzip.compress(page)
        started = api("captureUploadStart", url=url, title=title, sizeStoredByte=len(data), sizeByte=len(page), timeCaptureMs=int(time.time() * 1000) - minute_ago * 60000,
                      zoneMin=540, tabId=tab_id, engine="seed")
        bucket.put_signed(started["upload"]["url"].split("/__object/content/", 1)[1], data, "application/gzip")
        api("captureUploadEnd", captureId=started["capture"]["captureId"])

    capture_keep("Python 3 documentation", "https://docs.python.org/3/", "The page as it was when the tab was kept.", 90, research["tabList"][0]["tabId"])
    capture_keep("An article read once", "https://example.com/article", "A capture of no tab: the page alone.", 30)

    # page extraction: a capture of a made-up chat, a target for such pages, a draft recipe under it
    page = CHAT_PAGE.encode("utf-8")
    data = gzip.compress(page)
    started = api("captureUploadStart", url="https://chat.example.org/c/tide-tables", title="Tide tables for a rowing trip", sizeStoredByte=len(data), sizeByte=len(page),
                  timeCaptureMs=int(time.time() * 1000) - 10 * 60000, zoneMin=540, engine="seed")
    bucket.put_signed(started["upload"]["url"].split("/__object/content/", 1)[1], data, "application/gzip")
    api("captureUploadEnd", captureId=started["capture"]["captureId"])
    target = api("targetCreate", name="Example Chat", description="The chats of chat.example.org, a made-up site: each turn is a section marked data-turn-key.",
                 urlPatternList=["https://chat.example.org/*"], zoneMin=540)["target"]
    api("recipeCreate", targetId=target["targetId"], name="Turns by data-turn-key", content=CHAT_RECIPE_DRAFT, by="person", zoneMin=540,
        description="A first try: the bubble of the person as text, the body of the answer as markdown. The labels and buttons of the page are not dropped yet.",
        pageUrl="https://chat.example.org/c/tide-tables")
    api("indexSync")
    print(f"seeded the cloud {service_id}: 2 windows, a tab in the trash, a tag, 2 bookmark trees, a snapshot, 3 captures (one of a made-up chat), a target with a draft recipe; its index space made")


def assistant_add(store, subsystem, url_base):
    """the llm service with its providers and the conversation service registered at the subsystem
    -> (buckets to serve, route_extra): what the assistant of the workbench asks a model through."""
    from aws_utils.remote_local_util import sub_module_load

    llm_local = sub_module_load(DIR_AWS_OA / "_doc_page_llm", "llm_store_local")
    provider, resource = llm_local.provider_local_make()
    name, template, use = llm_local.template_local_build()
    store.template_register_local(subsystem, name, provider.handle, template, use)
    from llm_provider_mock import LlmProviderMock

    llm_local.llm_provider_register_local(resource, "mock", LlmProviderMock(label="Mock model (asks nobody)"))
    print("models: mock/echo (says back what it is told)")
    try:
        claude_local = sub_module_load(DIR_AWS_OA / "_doc_page_llm_claude", "claude_store_local")
        for provider_name, llm_provider, label, role_list in claude_local.provider_local_list_make():
            llm_local.llm_provider_register_local(resource, provider_name, llm_provider, label, role_list)
            print(f"models: {provider_name}/… ({label})")
    except ImportError as error:
        print(f"Claude is left out ({error}): run with the python of _doc_page_llm_claude/local_env.py of the deployment to have it")

    dir_conversation = DIR_AWS_OA / "_doc_page_conversation"
    conversation_local = sub_module_load(dir_conversation, "conversation_store_local")
    conversation_provider, conversation_resource = conversation_local.provider_local_make(store.subsystem_call_local_make(subsystem), url_base=url_base)
    name, template, use = conversation_local.template_local_build(None, f"{url_base}{MODULE_ROUTE_CONVERSATION}")
    store.template_register_local(subsystem, name, conversation_provider.handle, template, use)
    dir_module = dir_conversation / "module" / "dist"
    if not (dir_module / "remoteEntry.js").exists():
        print(f"the module of the conversation service is not built ({dir_module}): the assistant gets no harness from here until `npm run build` ran in its module folder")

    def route_extra(url, _header_dict):
        """the files of the module of the conversation service, as the site of a deployment serves them."""
        if not url.path.startswith(MODULE_ROUTE_CONVERSATION):
            return None
        path = (dir_module / url.path[len(MODULE_ROUTE_CONVERSATION):]).resolve()
        if dir_module.resolve() not in path.parents or not path.is_file():
            return 404, b'{"code":-3,"message":"no such file of the module"}', "application/json; charset=utf-8", {}
        content_type = "text/javascript; charset=utf-8" if path.suffix in (".js", ".mjs") else (mimetypes.guess_type(path.name)[0] or "application/octet-stream")
        return 200, path.read_bytes(), content_type, {"Cache-Control": "no-cache"}

    return [conversation_resource["bucket"]], route_extra


def main():
    parser = argparse.ArgumentParser(description="the tab cloud on this machine, in memory")
    parser.add_argument("--port", type=int, default=PORT_DEFAULT)
    parser.add_argument("--seed", action="store_true", help="the local account holds a cloud with some of everything")
    parser.add_argument("--assistant", action="store_true", help="the channel, the llm service and the conversation service beside the cloud (the assistant of the workbench of ../extract)")
    args = parser.parse_args()

    config = config_load()
    path_local_add(config)
    from aws_utils.remote_local_util import CHANNEL_ROUTE, USER_ID_LOCAL, ChannelServerLocal, ThreadRunner, claims_local_build, local_serve, sub_module_load

    url_base = f"http://127.0.0.1:{args.port}"
    store = sub_module_load(DIR_AWS_OA / "_doc_page_service", "service_store_local")
    runner = ThreadRunner()
    channel_server = None
    if args.assistant:
        # a model answers as a stream: the subsystem has its channel
        channel_server = ChannelServerLocal()
        subsystem, _db = store.subsystem_local_make(config_patch={"access": ACCESS_LOCAL}, runner=runner, channel_poster=channel_server, channel_url=f"ws://127.0.0.1:{args.port}{CHANNEL_ROUTE}")
        channel_server.handle = subsystem.stream_handle
    else:
        subsystem, _db = store.subsystem_local_make(runner=runner)
    runner.service = subsystem
    subsystem_call = index_local_add(store, subsystem)
    provider, resource = provider_local_make(config, subsystem_call=subsystem_call, bucket_url_base=url_base)
    template_name, template, use = template_local_build(config)
    store.template_register_local(subsystem, template_name, provider.handle, template, use)
    claims = claims_local_build(USER_ID_LOCAL, [])
    # stopped by a signal (launch-dev, kill), it stops as on Ctrl+C
    signal.signal(signal.SIGTERM, lambda _signum, _frame: sys.exit(0))
    if args.seed:
        seed(subsystem, claims, template_name, resource["bucket"])
    else:
        print("no cloud yet: the page makes one (or run with --seed)")
    print(f"a doc page names this backend by {url_base} (the backend type remote-service.subsystem) and relies on the template {template_name}")
    bucket_list = [resource["bucket"]]
    route_extra = None
    if args.assistant:
        bucket_more, route_extra = assistant_add(store, subsystem, url_base)
        bucket_list += bucket_more
    local_serve(subsystem, claims, args.port, bucket_list,
                "the tab cloud on this machine (the backend service subsystem, the template tab-utils, text-index" + (", llm, conversation)" if args.assistant else ")"),
                route_extra=route_extra, channel_server=channel_server)


if __name__ == "__main__":
    main()
