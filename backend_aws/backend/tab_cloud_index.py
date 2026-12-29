# things of a cloud found by any part of their words: kept in an index of the infra service
# text-index (@aws_oa/_doc_page_index, its consumer contract index_contract.md), char by char
# (a word matches every text it is a part of, whatever its case or width). the cloud keeps no
# index itself.
#
#   the index     one per cloud, named tab_{sid}, at the text-index instance (the index space) the
#                 account's infra name is routed to. a document per window, tab, tag, bookmark tree
#                 and bookmark node (a snapshot is a backup and is never searched):
#                   { kind, containerId (the window of a tab, the tree of a node), isTrashed,
#                     title, url }
#                 its id {kind}:{id}, its version the revision of the row, so a write that arrives
#                 late is left out
#   following     after a write the documents of what changed are written or removed, NOT waited
#                 for. a write never fails because the index is away: the rows are the truth, and
#                 indexSync makes every document again from them
#   searching     hits are read back from the rows (a thing removed since is left out, what a hit
#                 answers is the row as it is now)
#
# text-index is a dependency the cloud may go without (isRequired false): an account without an
# index space keeps everything, and search says why it finds nothing (-4 infraUnavailable).

from service_define import ServiceError

INFRA_INDEX = "text-index"
BATCH_MAX = 500
INDEX_SCHEMA = {
    "kind": "char",
    "fieldList": [
        {"name": "kind", "type": "keyword"},
        {"name": "containerId", "type": "keyword"},
        {"name": "isTrashed", "type": "boolean"},
        {"name": "title", "type": "text"},
        {"name": "url", "type": "text"},
    ],
    "fieldGroupList": [],
}


def index_name(sid):
    return f"tab_{sid}"


def doc_id(kind, thing_id):
    return f"{kind}:{thing_id}"


def doc_id_read(value):
    kind, _sep, thing_id = str(value).partition(":")
    return kind, thing_id


def doc_build(kind, row, container_id="", is_trashed=False):
    """the document of a row: what is searched of it, and what narrows a search."""
    if kind in ("tag", "tree"):
        title = row.get("name") or ""
    else:
        title = row.get("title") or ""
    return {"kind": kind, "containerId": container_id or "", "isTrashed": bool(is_trashed), "title": title, "url": row.get("url") or ""}


class CloudIndexer:
    """the documents of one cloud. infra: the infra client of text-index (context.infra(...)), or
    None where the cloud was given none (a test of the script alone); log(level, message)."""

    def __init__(self, sid, infra, log):
        self.sid = sid
        self.infra = infra
        self.log = log
        self.name = index_name(sid)

    def ask(self, api, params):
        """one call of text-index; an index not there yet is made, and the call asked again."""
        if self.infra is None:
            raise ServiceError(-4, "this cloud is given no index", {"reason": "infraUnavailable"})
        try:
            return self.infra.call(api, params)
        except ServiceError as error:
            if error.code != -3 or api in ("search", "indexEnsure", "indexDelete"):
                raise
        self.infra.call("indexEnsure", {"name": self.name, "schema": INDEX_SCHEMA, "metadata": {"consumer": "tab-utils", "sid": self.sid}})
        return self.infra.call(api, params)

    def follow(self, put_list=(), gone_list=()):
        """documents written ({ docId, doc, version } each) and removed (doc ids), not waited for.
        never raises: the write it follows is done."""
        put_list, gone_list = list(put_list), list(gone_list)
        if self.infra is None or (not put_list and not gone_list):
            return
        try:
            for start in range(0, len(put_list), BATCH_MAX):
                self.ask("docPutBatch", {"index": self.name, "docList": put_list[start:start + BATCH_MAX], "isWaited": False})
            for start in range(0, len(gone_list), BATCH_MAX):
                self.ask("docDeleteBatch", {"index": self.name, "docIdList": gone_list[start:start + BATCH_MAX], "isWaited": False})
        except ServiceError as error:
            self.log("warn", f"the index of the cloud {self.sid} was not followed ({error.code}): {error.message}")
        except Exception as error:  # noqa: BLE001  the rows are the truth: their write is done
            self.log("warn", f"the index of the cloud {self.sid} was not followed: {type(error).__name__}: {error}")

    def search(self, query, kind_list, is_trash_included, limit, offset):
        """-> { total, hitList: [{ kind, id, containerId, score, matchList }] }, from the index
        alone (the cloud reads the rows back)."""
        params = {"index": self.name, "query": query, "fieldList": ["title", "url"], "limit": int(limit), "offset": int(offset), "sourceFieldList": ["containerId"]}
        filter_dict = {"kind": list(kind_list)}
        if not is_trash_included:
            filter_dict["isTrashed"] = False
        params["filter"] = filter_dict
        try:
            found = self.ask("search", params)
        except ServiceError as error:
            if error.code == -3:
                return {"total": 0, "hitList": []}
            raise
        hit_list = []
        for hit in found.get("hitList") or []:
            kind, thing_id = doc_id_read(hit.get("docId"))
            hit_list.append({
                "kind": kind, "id": thing_id, "containerId": ((hit.get("source") or {}).get("containerId")) or "",
                "score": hit.get("score"), "matchList": hit.get("matchList") or [],
            })
        return {"total": int(found.get("total") or 0), "hitList": hit_list}

    def rebuild(self, put_list):
        """the index made again, empty, then every document written and waited for -> count."""
        self.ask("indexRecreate", {"name": self.name, "schema": INDEX_SCHEMA, "metadata": {"consumer": "tab-utils", "sid": self.sid}})
        for start in range(0, len(put_list), BATCH_MAX):
            self.ask("docPutBatch", {"index": self.name, "docList": put_list[start:start + BATCH_MAX], "isWaited": True})
        return len(put_list)

    def remove(self):
        """the index of the cloud removed (the cloud is being removed)."""
        if self.infra is None:
            return
        try:
            self.infra.call("indexDelete", {"name": self.name})
        except ServiceError as error:
            if error.code != -3:
                self.log("warn", f"the index of the cloud {self.sid} was not removed ({error.code}): {error.message}")
        except Exception as error:  # noqa: BLE001
            self.log("warn", f"the index of the cloud {self.sid} was not removed: {type(error).__name__}: {error}")
