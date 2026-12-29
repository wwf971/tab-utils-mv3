# PAGE EXTRACTION in the tab cloud: the content found on a page that was captured, and how it is
# found. three things, kept beside the captures of the cloud (tab_cloud.py):
#
# A TARGET is a kind of page (the chats of ChatGPT, the chats of Claude): its name, what it is,
# the addresses its pages have. it holds recipes.
#
# A RECIPE says how the content of the pages of ONE target is found. it is data, never code
# (content: a json value read by the extraction code of a client, @extract/core/recipe-run.js; the
# backend keeps it and does not read into it). a recipe is always under a target, and says the
# page it was written for (pageUrl), who wrote it (an assistant or a person) and when.
#   version    a number raised by every change of content
#   runList    the latest runs a client told of (recipeRunKeep): on which capture, of which
#              version, whether its check passed
#   stateList  its state as the history of its changes: draft | proven, each with when (and the
#              zone), by whom, of which version, on which capture
# a recipe is DRAFT while it is being tuned. it is PROVEN by a run alone: the latest run told is of
# the version it has now, on a capture, and its check passed. the content of a proven recipe is
# not changed: it is set back to draft first (pages change, and a recipe that no longer fits them
# is tuned again), or another recipe is made beside it (pages of another time keep their recipe).
#
# AN EXTRACT is what was found on one capture: a chat as its messages, kept as one json (gzip, in
# the bucket), with the capture it is of, the recipe that found it (or none: an assistant wrote
# it by reading the page) and whether its check passed. it stands on its own: a capture or a
# recipe removed leaves the extracts of it, which then name none.
#
# standalone like tab_cloud.py: the standard library, service_define.py, tab_cloud_row.py.

import gzip
import json

from service_define import ServiceError
from tab_cloud_row import (
    CAPTURE_KEPT, LABEL_LENGTH_MAX, NAME_LENGTH_MAX, NOTE_LENGTH_MAX, TITLE_LENGTH_MAX, URL_LENGTH_MAX,
    count_take, id_list_take, id_take, refuse, row_strip, sk_capture, text_take, time_ms_take, url_take, zone_min_take,
)

SK_TARGET = "x#"
SK_RECIPE = "r#"
SK_EXTRACT = "e#"

EXTRACT_PREFIX = "extract/"
EXTRACT_CONTENT_TYPE = "application/gzip"

RECIPE_DRAFT = "draft"
RECIPE_PROVEN = "proven"
RECIPE_STATE_LIST = [RECIPE_DRAFT, RECIPE_PROVEN]

BY_ASSISTANT = "assistant"
BY_PERSON = "person"
BY_RECIPE = "recipe"
# who writes a recipe; what writes an extract
RECIPE_BY_LIST = [BY_ASSISTANT, BY_PERSON]
EXTRACT_BY_LIST = [BY_RECIPE, BY_ASSISTANT, BY_PERSON]

EXTRACT_KIND_LIST = ["chat"]

DESCRIPTION_LENGTH_MAX = 4000
PATTERN_LENGTH_MAX = 400
PATTERN_COUNT_MAX = 20
CHECK_TEXT_LENGTH_MAX = 4000
# how many runs and changes of state a recipe keeps (the oldest beyond it forgotten)
RUN_KEEP_COUNT = 20
STATE_KEEP_COUNT = 50

# what a cloud keeps when its config does not say (a config written before these)
LIMIT_DEFAULT = {"targetCountMax": 200, "recipeCountMax": 2000, "recipeSizeMax": 65536, "extractCountMax": 20000, "extractSizeMax": 3145728}

TARGET_KEY_LIST = ["targetId", "name", "description", "urlPatternList", "timeCreateMs", "zoneMin", "timeChangeMs"]
RECIPE_KEY_LIST = ["recipeId", "targetId", "name", "description", "pageUrl", "by", "model", "version", "timeCreateMs", "zoneMin", "timeChangeMs"]
EXTRACT_KEY_LIST = [
    "extractId", "kind", "captureId", "targetId", "recipeId", "recipeVersion", "by", "model", "title", "url", "timePageMs", "timeCaptureMs",
    "zoneMin", "messageCount", "sizeByte", "sizeStoredByte", "isCheckPassed", "checkText", "note", "timeCreateMs", "timeChangeMs",
]


def sk_target(target_id):
    return f"{SK_TARGET}{target_id}"


def sk_recipe(recipe_id):
    return f"{SK_RECIPE}{recipe_id}"


def sk_extract(extract_id):
    return f"{SK_EXTRACT}{extract_id}"


def extract_key(sid, extract_id):
    return f"{EXTRACT_PREFIX}{sid}/{extract_id}.json.gz"


def not_found(what, data=None):
    raise ServiceError(-3, f"no such {what}", data)


def limit_hit(message, limit, count_max):
    raise ServiceError(-10, message, {"limit": limit, "countMax": count_max})


def recipe_state(row):
    state_list = row.get("stateList") or []
    return state_list[-1]["state"] if state_list else RECIPE_DRAFT


def target_public(row, recipe_list=None):
    found = row_strip(row, TARGET_KEY_LIST)
    found["description"] = row.get("description") or ""
    found["urlPatternList"] = list(row.get("urlPatternList") or [])
    if recipe_list is not None:
        found["recipeCount"] = len(recipe_list)
        found["recipeProvenCount"] = len([one for one in recipe_list if recipe_state(one) == RECIPE_PROVEN])
    return found


def recipe_public(row, is_content=False):
    found = row_strip(row, RECIPE_KEY_LIST)
    found["description"] = row.get("description") or ""
    found["pageUrl"] = row.get("pageUrl") or ""
    found["model"] = row.get("model") or ""
    found["state"] = recipe_state(row)
    found["stateList"] = [dict(one) for one in row.get("stateList") or []]
    found["runList"] = [dict(one) for one in row.get("runList") or []]
    found["sizeByte"] = len((row.get("content") or "").encode("utf-8"))
    if is_content:
        found["content"] = json.loads(row.get("content") or "null")
    return found


def extract_public(row, capture=None, recipe=None):
    """an extract as it is answered. capture: what is said of the capture it is of ({ captureId,
    title, url, timeCaptureMs, zoneMin }), None when that one is no more; recipe: { recipeId, name,
    targetId, state } or None the same way."""
    found = row_strip(row, EXTRACT_KEY_LIST)
    for key in ("model", "note", "checkText", "url", "title"):
        found[key] = row.get(key) or ""
    found["isCheckPassed"] = bool(row.get("isCheckPassed"))
    found["captureId"] = (row.get("captureId") or "") if capture else ""
    found["recipeId"] = (row.get("recipeId") or "") if recipe else ""
    found["capture"] = capture
    found["recipe"] = recipe
    return found


def by_take(value, name, by_list):
    if value not in by_list:
        refuse(f"{name} is one of: {', '.join(by_list)}", {"field": name})
    return value


def pattern_list_take(value):
    """the addresses the pages of a target have: texts a client matches an address with (a * for
    any run of characters), e.g. https://chatgpt.com/*. the backend keeps them and matches nothing."""
    if value is None:
        return []
    if not isinstance(value, list):
        refuse("urlPatternList is a list of addresses (a * for any run of characters)")
    pattern_list = list(dict.fromkeys(text_take(one, "urlPatternList", PATTERN_LENGTH_MAX, False) for one in value))
    if len(pattern_list) > PATTERN_COUNT_MAX:
        raise ServiceError(-10, f"a target names {PATTERN_COUNT_MAX} addresses at most", {"limit": "patternCountMax", "countMax": PATTERN_COUNT_MAX})
    return pattern_list


def chat_take(content):
    """the content of an extract of kind chat, as far as the backend reads it: an object naming its
    kind and holding its messages, each with a role and a text -> how many messages."""
    if not isinstance(content, dict) or content.get("kind") not in EXTRACT_KIND_LIST:
        refuse(f"content is an object whose kind is one of: {', '.join(EXTRACT_KIND_LIST)}")
    message_list = content.get("messageList")
    if not isinstance(message_list, list):
        refuse("content.messageList is the list of the messages")
    for index, message in enumerate(message_list):
        if not isinstance(message, dict) or not isinstance(message.get("role"), str) or not isinstance(message.get("text"), str):
            refuse(f"content.messageList[{index}] is an object with a role and a text")
    return len(message_list)


class Extract:
    """the extraction part of one cloud. cloud: tab_cloud.Cloud (its table, bucket, limits, clock, ids)."""

    def __init__(self, cloud):
        self.cloud = cloud
        self.db = cloud.db
        self.bucket = cloud.bucket
        self.pk = cloud.pk
        self.sid = cloud.sid
        self.time_ms = cloud.time_ms

    # ================================================================ pieces

    def limit(self, name):
        return int(self.cloud.limit.get(name) or LIMIT_DEFAULT[name])

    def moment(self, zone_min):
        """now, with the zone it is said in."""
        return {"timeMs": self.time_ms, "zoneMin": zone_min_take(zone_min)}

    def target_rows(self):
        return self.cloud.rows(SK_TARGET)

    def recipe_rows(self):
        return self.cloud.rows(SK_RECIPE)

    def extract_rows(self):
        return self.cloud.rows(SK_EXTRACT)

    def target_get_row(self, target_id):
        return self.cloud.row(sk_target(id_take(target_id, "targetId")), "target", {"targetId": target_id})

    def recipe_get_row(self, recipe_id):
        return self.cloud.row(sk_recipe(id_take(recipe_id, "recipeId")), "recipe", {"recipeId": recipe_id})

    def extract_get_row(self, extract_id):
        return self.cloud.row(sk_extract(id_take(extract_id, "extractId")), "extract", {"extractId": extract_id})

    def capture_kept_get(self, capture_id):
        """a capture that is there and kept -> its row."""
        row = self.cloud.row(sk_capture(id_take(capture_id, "captureId")), "capture", {"captureId": capture_id})
        if row.get("state") != CAPTURE_KEPT:
            raise ServiceError(-8, "the capture is still being uploaded", {"reason": "notUploaded"})
        return row

    def count_get(self):
        extract_list = self.extract_rows()
        return {
            "target": len(self.target_rows()), "recipe": len(self.recipe_rows()), "extract": len(extract_list),
            "extractByte": sum(int(row.get("sizeStoredByte") or 0) for row in extract_list),
        }

    def remove_all(self):
        """the bytes of every extract (the rows go with the rows of the cloud)."""
        self.bucket.delete_prefix(f"{EXTRACT_PREFIX}{self.sid}/")

    # =============================================================== targets

    def target_name_check(self, name, target_id=""):
        name = text_take(name, "name", NAME_LENGTH_MAX, False)
        if any(row["name"].casefold() == name.casefold() and row["targetId"] != target_id for row in self.target_rows()):
            raise ServiceError(-2, f"a target is already called {name}", {"reason": "nameTaken", "name": name})
        return name

    def target_list(self):
        """the targets by name, each with how many recipes it holds (and how many of them are proven)."""
        recipe_by_target = {}
        for recipe in self.recipe_rows():
            recipe_by_target.setdefault(recipe["targetId"], []).append(recipe)
        row_list = sorted(self.target_rows(), key=lambda row: (row["name"].casefold(), row["targetId"]))
        return {"targetList": [target_public(row, recipe_by_target.get(row["targetId"], [])) for row in row_list], "countMax": self.limit("targetCountMax")}

    def target_create(self, name, description="", urlPatternList=None, zoneMin=0):
        if len(self.target_rows()) >= self.limit("targetCountMax"):
            limit_hit(f"a cloud keeps {self.limit('targetCountMax')} targets at most", "targetCountMax", self.limit("targetCountMax"))
        target_id = self.cloud.id_make()
        row = {
            "pk": self.pk, "sk": sk_target(target_id), "targetId": target_id, "name": self.target_name_check(name),
            "description": text_take(description, "description", DESCRIPTION_LENGTH_MAX), "urlPatternList": pattern_list_take(urlPatternList),
            "timeCreateMs": self.time_ms, "zoneMin": zone_min_take(zoneMin), "timeChangeMs": self.time_ms, "revision": 1,
        }
        self.cloud.put_list([row])
        return {"target": target_public(row, [])}

    def target_set(self, target_id, name=None, description=None, urlPatternList=None):
        row = self.target_get_row(target_id)
        patch = {}
        if name is not None:
            patch["name"] = self.target_name_check(name, row["targetId"])
        if description is not None:
            patch["description"] = text_take(description, "description", DESCRIPTION_LENGTH_MAX)
        if urlPatternList is not None:
            patch["urlPatternList"] = pattern_list_take(urlPatternList)
        row_new = self.cloud.written(row, **patch)
        self.cloud.put_list([row_new])
        return {"target": target_public(row_new, [one for one in self.recipe_rows() if one["targetId"] == row["targetId"]])}

    def target_remove(self, target_id):
        """a target removed with every recipe under it. the extracts those found stay."""
        row = self.target_get_row(target_id)
        recipe_list = [one for one in self.recipe_rows() if one["targetId"] == row["targetId"]]
        self.db.batch_delete([(self.pk, one["sk"]) for one in recipe_list] + [(self.pk, row["sk"])])
        return {"targetId": row["targetId"], "recipeRemovedCount": len(recipe_list)}

    # =============================================================== recipes

    def content_take(self, content):
        """the recipe itself -> its json text. the backend reads no further than: it is an object,
        and no larger than a recipe may be."""
        if not isinstance(content, dict):
            refuse("content is the recipe: an object")
        try:
            # its parts in the order they were written: a recipe is read by people too
            text = json.dumps(content, ensure_ascii=False, separators=(",", ":"))
        except (TypeError, ValueError) as error:
            refuse(f"content is a json value: {error}")
        if len(text.encode("utf-8")) > self.limit("recipeSizeMax"):
            limit_hit(f"a recipe is {self.limit('recipeSizeMax')} bytes at most", "recipeSizeMax", self.limit("recipeSizeMax"))
        return text

    def recipe_list(self, target_id=None):
        """the recipes, the latest made first (without what they say: recipeGet); of one target when asked."""
        row_list = self.recipe_rows()
        if target_id:
            id_take(target_id, "targetId")
            row_list = [row for row in row_list if row["targetId"] == target_id]
        row_list.sort(key=lambda row: (-int(row.get("timeCreateMs") or 0), row["recipeId"]))
        return {"recipeList": [recipe_public(row) for row in row_list], "countMax": self.limit("recipeCountMax")}

    def recipe_get(self, recipe_id):
        return {"recipe": recipe_public(self.recipe_get_row(recipe_id), True)}

    def recipe_create(self, targetId, name, content, description="", pageUrl="", by=BY_PERSON, model="", zoneMin=0):
        """a recipe made under a target, a draft."""
        target = self.target_get_row(targetId)
        if len(self.recipe_rows()) >= self.limit("recipeCountMax"):
            limit_hit(f"a cloud keeps {self.limit('recipeCountMax')} recipes at most: remove some first", "recipeCountMax", self.limit("recipeCountMax"))
        by = by_take(by, "by", RECIPE_BY_LIST)
        moment = self.moment(zoneMin)
        recipe_id = self.cloud.id_time_make()
        row = {
            "pk": self.pk, "sk": sk_recipe(recipe_id), "recipeId": recipe_id, "targetId": target["targetId"],
            "name": text_take(name, "name", NAME_LENGTH_MAX, False), "description": text_take(description, "description", DESCRIPTION_LENGTH_MAX),
            "pageUrl": url_take(pageUrl, "pageUrl", True), "by": by, "model": text_take(model, "model", LABEL_LENGTH_MAX),
            "content": self.content_take(content), "version": 1,
            "stateList": [dict(moment, state=RECIPE_DRAFT, by=by, version=1, captureId="", note="")], "runList": [],
            "timeCreateMs": self.time_ms, "zoneMin": moment["zoneMin"], "timeChangeMs": self.time_ms, "revision": 1,
        }
        self.cloud.put_list([row])
        return {"recipe": recipe_public(row, True)}

    def recipe_set(self, recipe_id, name=None, description=None, content=None, pageUrl=None, targetId=None):
        """the name, the description, the page or the target of a recipe changed; what it says
        (content) changed while it is a draft: a version more."""
        row = self.recipe_get_row(recipe_id)
        patch = {}
        if name is not None:
            patch["name"] = text_take(name, "name", NAME_LENGTH_MAX, False)
        if description is not None:
            patch["description"] = text_take(description, "description", DESCRIPTION_LENGTH_MAX)
        if pageUrl is not None:
            patch["pageUrl"] = url_take(pageUrl, "pageUrl", True)
        if targetId is not None:
            patch["targetId"] = self.target_get_row(targetId)["targetId"]
        if content is not None:
            text = self.content_take(content)
            if text != row.get("content"):
                if recipe_state(row) == RECIPE_PROVEN:
                    raise ServiceError(-8, "a proven recipe is not changed: set it back to draft first, or make another recipe beside it", {"reason": "proven"})
                patch["content"] = text
                patch["version"] = int(row.get("version") or 1) + 1
        row_new = self.cloud.written(row, **patch)
        self.cloud.put_list([row_new])
        return {"recipe": recipe_public(row_new, True)}

    def recipe_run_keep(self, recipe_id, version, captureId, isPassed, messageCount=0, coveragePermille=0, lostCount=0, text="", zoneMin=0):
        """a run of a recipe on a capture told: what a recipe is proven by. the version is the one
        the recipe has now, the capture is there."""
        row = self.recipe_get_row(recipe_id)
        if isinstance(version, bool) or not isinstance(version, int) or version != int(row.get("version") or 1):
            raise ServiceError(-8, f"the recipe is at version {row.get('version')}: the run told is of another", {"reason": "versionStale", "version": row.get("version")})
        capture = self.capture_kept_get(captureId)
        if not isinstance(isPassed, bool):
            refuse("isPassed is true or false")
        run = dict(
            self.moment(zoneMin), captureId=capture["captureId"], captureUrl=capture.get("url") or "", captureTitle=capture.get("title") or "",
            version=version, isPassed=isPassed, messageCount=count_take(messageCount, "messageCount"),
            coveragePermille=min(1000, count_take(coveragePermille, "coveragePermille")), lostCount=count_take(lostCount, "lostCount"),
            text=text_take(text, "text", CHECK_TEXT_LENGTH_MAX),
        )
        row_new = self.cloud.written(row, runList=(list(row.get("runList") or []) + [run])[-RUN_KEEP_COUNT:])
        self.cloud.put_list([row_new])
        return {"recipe": recipe_public(row_new), "run": run}

    def recipe_state_set(self, recipe_id, state, note="", by=BY_PERSON, zoneMin=0):
        """a recipe proven, or set back to draft. proven: its latest run told is of the version it
        has now, and passed (the capture of that run is what it was proven on)."""
        row = self.recipe_get_row(recipe_id)
        if state not in RECIPE_STATE_LIST:
            refuse(f"state is one of: {', '.join(RECIPE_STATE_LIST)}")
        by = by_take(by, "by", RECIPE_BY_LIST)
        note = text_take(note, "note", NOTE_LENGTH_MAX)
        if state == recipe_state(row):
            return {"recipe": recipe_public(row)}
        version = int(row.get("version") or 1)
        capture_id = ""
        if state == RECIPE_PROVEN:
            run_list = row.get("runList") or []
            run = run_list[-1] if run_list else None
            if run is None:
                raise ServiceError(-8, "a recipe is proven by a run: run it on a capture first", {"reason": "notRun"})
            if int(run.get("version") or 0) != version:
                raise ServiceError(-8, f"the recipe changed since its latest run (version {run.get('version')}, now {version}): run it again first", {"reason": "runStale"})
            if not run.get("isPassed"):
                raise ServiceError(-8, "the latest run of the recipe did not pass its check", {"reason": "runFailed"})
            capture_id = run.get("captureId") or ""
        change = dict(self.moment(zoneMin), state=state, by=by, version=version, captureId=capture_id, note=note)
        row_new = self.cloud.written(row, stateList=(list(row.get("stateList") or []) + [change])[-STATE_KEEP_COUNT:])
        self.cloud.put_list([row_new])
        return {"recipe": recipe_public(row_new)}

    def recipe_remove(self, recipe_id_list):
        """recipes removed. the extracts they found stay."""
        recipe_id_list = id_list_take(recipe_id_list, "recipeIdList", self.cloud.batch_count_max())
        row_by_key = self.db.batch_get([(self.pk, sk_recipe(one)) for one in recipe_id_list])
        missing = [one for one in recipe_id_list if (self.pk, sk_recipe(one)) not in row_by_key]
        if missing:
            not_found("recipe", {"recipeIdList": missing})
        self.db.batch_delete(list(row_by_key.keys()))
        return {"recipeIdList": recipe_id_list}

    # ============================================================== extracts

    def extract_answer_list(self, row_list):
        capture_key_list = list(dict.fromkeys((self.pk, sk_capture(row["captureId"])) for row in row_list if row.get("captureId")))
        recipe_key_list = list(dict.fromkeys((self.pk, sk_recipe(row["recipeId"])) for row in row_list if row.get("recipeId")))
        found_by_key = self.db.batch_get(capture_key_list + recipe_key_list) if capture_key_list or recipe_key_list else {}
        out = []
        for row in row_list:
            capture = found_by_key.get((self.pk, sk_capture(row.get("captureId") or "")))
            recipe = found_by_key.get((self.pk, sk_recipe(row.get("recipeId") or "")))
            out.append(extract_public(
                row,
                capture and {"captureId": capture["captureId"], "title": capture.get("title") or "", "url": capture.get("url") or "",
                             "timeCaptureMs": capture.get("timeCaptureMs") or 0, "zoneMin": capture.get("zoneMin") or 0},
                recipe and {"recipeId": recipe["recipeId"], "name": recipe.get("name") or "", "targetId": recipe.get("targetId") or "", "state": recipe_state(recipe)},
            ))
        return out

    def extract_list(self, capture_id=None, cursor=None, limit=None):
        """the extracts kept, the latest made first; those of one capture when asked; a page at a time."""
        limit_max = int(self.cloud.limit["listLimitMax"])
        limit = min(int(limit or limit_max), limit_max)
        start = int(cursor or 0) if str(cursor or "0").isdigit() else refuse("cursor is what the page before answered")
        kept_list = self.extract_rows()
        row_list = kept_list
        if capture_id:
            id_take(capture_id, "captureId")
            row_list = [row for row in kept_list if row.get("captureId") == capture_id]
        row_list = sorted(row_list, key=lambda row: (-int(row.get("timeCreateMs") or 0), row["extractId"]))
        page = row_list[start:start + limit]
        after = start + len(page)
        return {
            "extractList": self.extract_answer_list(page), "total": len(row_list), "cursor": str(after) if after < len(row_list) else "",
            "countMax": self.limit("extractCountMax"), "countTotal": len(kept_list),
            "byteTotal": sum(int(row.get("sizeStoredByte") or 0) for row in kept_list),
        }

    def extract_keep(self, content, captureId=None, recipeId=None, recipeVersion=0, by=BY_RECIPE, model="", title="", note="", isCheckPassed=False, checkText="", zoneMin=0):
        """what was found on a capture kept: its content (one json, gzip in the bucket) and what is
        said of it. of a capture, or of none (a page that was never kept in the cloud)."""
        message_count = chat_take(content)
        data = json.dumps(content, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        if len(data) > self.limit("extractSizeMax"):
            limit_hit(f"an extract is kept up to {self.limit('extractSizeMax')} bytes", "extractSizeMax", self.limit("extractSizeMax"))
        if len(self.extract_rows()) >= self.limit("extractCountMax"):
            limit_hit(f"a cloud keeps {self.limit('extractCountMax')} extracts at most: remove some first", "extractCountMax", self.limit("extractCountMax"))
        by = by_take(by, "by", EXTRACT_BY_LIST)
        capture = self.capture_kept_get(captureId) if captureId else None
        recipe = self.recipe_get_row(recipeId) if recipeId else None
        if by == BY_RECIPE and recipe is None:
            refuse("an extract found by a recipe names it (recipeId)")
        if not isinstance(isCheckPassed, bool):
            refuse("isCheckPassed is true or false")
        stored = gzip.compress(data, 6, mtime=0)
        extract_id = self.cloud.id_time_make()
        zone_min = zone_min_take(zoneMin)
        row = {
            "pk": self.pk, "sk": sk_extract(extract_id), "extractId": extract_id, "kind": content["kind"],
            "captureId": capture["captureId"] if capture else "", "targetId": recipe["targetId"] if recipe else "",
            "recipeId": recipe["recipeId"] if recipe else "", "recipeVersion": count_take(recipeVersion, "recipeVersion") if recipe else 0,
            "by": by, "model": text_take(model, "model", LABEL_LENGTH_MAX),
            "title": text_take(title or content.get("title") or (capture or {}).get("title") or "", "title", TITLE_LENGTH_MAX),
            "url": text_take(content.get("url") or (capture or {}).get("url") or "", "url", URL_LENGTH_MAX),
            "timePageMs": time_ms_take(content.get("timeMs"), "content.timeMs"),
            "timeCaptureMs": int((capture or {}).get("timeCaptureMs") or 0),
            "zoneMin": zone_min, "messageCount": message_count, "sizeByte": len(data), "sizeStoredByte": len(stored),
            "isCheckPassed": isCheckPassed, "checkText": text_take(checkText, "checkText", CHECK_TEXT_LENGTH_MAX),
            "note": text_take(note, "note", NOTE_LENGTH_MAX), "timeCreateMs": self.time_ms, "timeChangeMs": self.time_ms, "revision": 1,
        }
        self.bucket.put(extract_key(self.sid, extract_id), stored, EXTRACT_CONTENT_TYPE)
        self.cloud.put_list([row])
        return {"extract": self.extract_answer_list([row])[0]}

    def extract_get(self, extract_id):
        """an extract and what it holds."""
        row = self.extract_get_row(extract_id)
        data = self.bucket.get(extract_key(self.sid, row["extractId"]))
        if data is None:
            raise ServiceError(-8, "the content of the extract is not there", {"reason": "contentMissing"})
        try:
            content = json.loads(gzip.decompress(data).decode("utf-8"))
        except (OSError, ValueError) as error:
            raise ServiceError(-8, f"the bytes kept are no gzip of a json: {error}", {"reason": "contentBroken"})
        return {"extract": self.extract_answer_list([row])[0], "content": content}

    def extract_set(self, extract_id, title=None, note=None):
        row = self.extract_get_row(extract_id)
        patch = {}
        if title is not None:
            patch["title"] = text_take(title, "title", TITLE_LENGTH_MAX)
        if note is not None:
            patch["note"] = text_take(note, "note", NOTE_LENGTH_MAX)
        row_new = self.cloud.written(row, **patch)
        self.cloud.put_list([row_new])
        return {"extract": self.extract_answer_list([row_new])[0]}

    def extract_remove(self, extract_id_list):
        extract_id_list = id_list_take(extract_id_list, "extractIdList", self.cloud.batch_count_max())
        row_by_key = self.db.batch_get([(self.pk, sk_extract(one)) for one in extract_id_list])
        missing = [one for one in extract_id_list if (self.pk, sk_extract(one)) not in row_by_key]
        if missing:
            not_found("extract", {"extractIdList": missing})
        self.bucket.delete([extract_key(self.sid, row["extractId"]) for row in row_by_key.values()])
        self.db.batch_delete(list(row_by_key.keys()))
        return {"extractIdList": extract_id_list}
