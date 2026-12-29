# the provider of the tab cloud on this machine, without aws: the script behind the frame of a
# provider, on a table and a bucket in memory. what test.py runs and local_serve.py serves, and the
# proof that the script needs nothing of aws.
#
#   provider_local_make(config=None, config_patch=None, time_ms_get=None, subsystem_call=None, bucket_url_base="")
#     -> (provider, resource)
#        provider        aws_utils.service_provider_util.ServiceProvider over the script
#        resource        what the script is handed: db (LocalDb), bucket (LocalBucket), config
#        subsystem_call  how the script reaches the subsystem at the door between subsystems
#                        (text-index): subsystem_call_local_make(subsystem) of
#                        @aws_oa/_doc_page_service/service_store_local.py; None: no index
#   template_local_build(config=None) -> (template name, template, use)
#        what the template is registered with at a subsystem of this machine (audience account)
#   index_local_add(store, subsystem, time_ms_get=None) -> subsystem_call
#        the index service of @aws_oa/_doc_page_index in memory, registered at a subsystem of this
#        machine with an engine in memory: what the cloud finds things with
#   path_local_add(config)      the modules of the provider importable by their top level names, as
#                               its lambda has them

import sys
import time
from pathlib import Path

DIR_SELF = Path(__file__).resolve().parent
sys.path.insert(0, str(DIR_SELF))
from aws_oa_dir import DIR_AWS_OA  # noqa: E402  the repository of the deployment, on the path of python

from config_gen import CONFIG_KEY, DIR_BACKEND, config_load, service_config_build, service_define_path_get, use_build  # noqa: E402

TEMPLATE_DESCRIPTION = "The tab cloud of the browser extension Tab Utils: windows of tabs, tags, bookmark trees, snapshots of the browser"
DIR_INDEX = DIR_AWS_OA / "_doc_page_index"


def path_local_add(config=None):
    """the backend of this project, the standalone modules of aws_utils and the table and bucket of
    the doc storage service (remote_local_util puts those on the path), and service_define.py of
    react-doc as the module "service_define", by their top level names."""
    import aws_utils.remote_local_util  # noqa: F401  for what it puts on the path
    from aws_utils.service_register_util import service_define_load

    if str(DIR_BACKEND) not in sys.path:
        sys.path.insert(0, str(DIR_BACKEND))
    service_define_load(service_define_path_get(config or config_load()).parents[2])


def provider_local_make(config=None, config_patch=None, time_ms_get=None, subsystem_call=None, bucket_url_base=""):
    config = config or config_load()
    path_local_add(config)
    from aws_utils import dict_update_deep
    from aws_utils.remote_local_util import LocalBucket, LocalDb
    from service_provider_util import ServiceProvider
    from tab_cloud_service import TabCloudService

    service_config = service_config_build(config)
    dict_update_deep(service_config, config_patch or {})
    resource = {"db": LocalDb(), "bucket": LocalBucket(bucket_url_base, "content"), "config": service_config}
    return ServiceProvider(TabCloudService, lambda: resource, subsystem_call, time_ms_get or (lambda: int(time.time() * 1000))), resource


def template_local_build(config=None):
    config = config or config_load()
    use = dict(use_build(config), audience="account", nameList=[], roleList=[])
    return config[CONFIG_KEY]["template_name"], {"kind": "app", "description": TEMPLATE_DESCRIPTION, "config": {}}, use


def index_local_add(store, subsystem, time_ms_get=None):
    """the index service in memory beside the cloud: its template registered at the subsystem (any
    account may hold an index space, provided as it is asked for), one engine in memory."""
    from aws_utils.remote_local_util import sub_module_load

    index_local = sub_module_load(DIR_INDEX, "index_store_local")
    index_provider, index_resource = index_local.provider_local_make(time_ms_get=time_ms_get)
    from index_engine_memory import EngineMemory  # importable once the index service was made

    name, template, use = index_local.template_local_build()
    store.template_register_local(subsystem, name, index_provider.handle, template, use)
    index_local.engine_register_local(index_resource, "memory", EngineMemory())
    return store.subsystem_call_local_make(subsystem)
