# the binding of the shared config utilities of the repository of the deployment (aws_oa:
# aws_utils/, found by aws_oa_dir.py): the functions here fix dir_sub to THIS folder, so scripts call
# config_load() etc. without arguments. also holds the names of the aws resource instances, the
# readers of the generated config of the sub-projects this one stands on, what the provider is
# zipped with, and what its script is told of the deployment.

import os
import sys
from pathlib import Path

import yaml

DIR_SELF = Path(__file__).resolve().parent
sys.path.insert(0, str(DIR_SELF))
from aws_oa_dir import DIR_AWS_OA  # noqa: E402  the repository of the deployment, on the path of python

import aws_utils  # noqa: E402
from aws_utils import PROVIDER_FRAME_PATH_LIST, aws_client_make  # noqa: E402,F401  aws_client_make is re-exported for scripts

CONFIG_KEY = "tab_utils"
DIR_PROJECT = DIR_SELF.parent
DIR_BACKEND = DIR_SELF / "backend"
PATH_PRODUCT_LOCAL = DIR_PROJECT / "product.0.yaml"

# the table and the bucket adapters of the doc storage service, which this backend stands on as it is
# (zipped in beside its own modules)
DIR_STORAGE_BACKEND = DIR_AWS_OA / "_doc_page_storage" / "backend"
PATH_STORAGE_DB = DIR_STORAGE_BACKEND / "storage_db.py"
PATH_STORAGE_S3 = DIR_STORAGE_BACKEND / "storage_s3.py"

# the sub-projects this one stands on, each with the key of its config_gen.yaml
SUB_NAME_SUBSYSTEM = "_doc_page_service"
CONFIG_KEY_SUBSYSTEM = "doc_page_service"
SUB_NAME_AUTH = "_0_auth_cognito"


def config_load():
    return aws_utils.config_load(DIR_SELF)


def config_gen_load():
    return aws_utils.config_gen_load(DIR_SELF)


def config_gen_save(config_gen):
    aws_utils.config_gen_save(DIR_SELF, config_gen)


def sub_gen_load(sub_name, key):
    """what the ensure script of another sub-project recorded under key, or SystemExit naming the
    script to run first."""
    path = DIR_AWS_OA / sub_name / "config_gen.yaml"
    value = ((yaml.safe_load(path.read_text()) or {}) if path.exists() else {}).get(key)
    if not value:
        raise SystemExit(f"{path} has no {key}: run the ensure scripts of {sub_name} first")
    return value


def subsystem_gen_load():
    """the backend service subsystem of the deployment: its api endpoint, its functions, its roles."""
    return sub_gen_load(SUB_NAME_SUBSYSTEM, CONFIG_KEY_SUBSYSTEM)


def names_build(config):
    """names of the aws resource instances of the sub-project: {prefix}--{resource-name}
    (@aws_oa/doc/aws_oa.md#sub-project-namespace). a bucket name holds no '_', which the time stamp
    of a test prefix has, so the bucket name writes it as '-'."""
    prefix = config["name_prefix"]
    return {
        "prefix": prefix,
        "table_data": f"{prefix}--data",
        "bucket_content": f"{prefix}--content".replace("_", "-").lower(),
        "provider_role": f"{prefix}--provider-role",
        "provider_function": f"{prefix}--provider",
    }


def react_doc_dir_get(config):
    """the react-doc checkout whose service_define.py the provider is declared with: react_doc_dir
    of config.0.yaml (relative to this folder), else REACT_DOC_DIR."""
    given = str(config[CONFIG_KEY].get("react_doc_dir") or "") or os.environ.get("REACT_DOC_DIR", "")
    if not given:
        raise SystemExit("where react-doc lies is not said: tab_utils.react_doc_dir of config.0.yaml, or REACT_DOC_DIR")
    path = Path(given)
    return (path if path.is_absolute() else DIR_SELF / path).resolve()


def service_define_path_get(config):
    """service_define.py of react-doc: what a service script is declared with (Service, @api)."""
    return react_doc_dir_get(config) / "main" / "service-backend" / "service_define.py"


def module_shared_list_get(config):
    """the files zipped into the provider beside backend/*.py, and put on the path of a script that
    runs the service on this machine."""
    return list(PROVIDER_FRAME_PATH_LIST) + [service_define_path_get(config), PATH_STORAGE_DB, PATH_STORAGE_S3]


def use_build(config):
    """who may hold a cloud, as the template is first registered."""
    use = config[CONFIG_KEY]["use"]
    return {
        "audience": use["audience"],
        "nameList": list(use.get("name_list") or []),
        "roleList": list(use.get("role_list") or []),
        "instanceCountMax": int(use["instance_count_max"]),
    }


def service_config_build(config):
    """what the script is told of the deployment, as one json value (context.resource["config"]).
    keys are in the camelCase of the contract."""
    service = config[CONFIG_KEY]
    limit = service["limit"]
    return {
        "limit": {
            "windowCountMax": int(limit["window_count_max"]),
            "tabCountMax": int(limit["tab_count_max"]),
            "tagCountMax": int(limit["tag_count_max"]),
            "treeCountMax": int(limit["tree_count_max"]),
            "nodeCountMax": int(limit["node_count_max"]),
            "batchCountMax": int(limit["batch_count_max"]),
            "listLimitMax": int(limit["list_limit_max"]),
            "nodeListLimitMax": int(limit["node_list_limit_max"]),
            "searchLimitMax": int(limit["search_limit_max"]),
            "snapshotKeepCount": int(limit["snapshot_keep_count"]),
            "snapshotSizeMax": int(limit["snapshot_size_max"]),
            "snapshotReadMax": int(limit["snapshot_read_max"]),
            "captureCountMax": int(limit["capture_count_max"]),
            "captureSizeMax": int(limit["capture_size_max"]),
            "targetCountMax": int(limit.get("target_count_max") or 200),
            "recipeCountMax": int(limit.get("recipe_count_max") or 2000),
            "recipeSizeMax": int(limit.get("recipe_size_max") or 65536),
            "extractCountMax": int(limit.get("extract_count_max") or 20000),
            "extractSizeMax": int(limit.get("extract_size_max") or 3145728),
        },
        "url": {"expireSec": int(service["url"]["expire_sec"])},
    }


def operator_user_id_get():
    """the operator account of this deployment: operator.userId of ../product.0.yaml (git-ignored),
    '' when it is not said."""
    if not PATH_PRODUCT_LOCAL.is_file():
        return ""
    held = yaml.safe_load(PATH_PRODUCT_LOCAL.read_text(encoding="utf-8")) or {}
    return str((held.get("operator") or {}).get("userId") or "")
