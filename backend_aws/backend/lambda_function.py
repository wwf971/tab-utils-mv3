# the provider of the tab cloud in lambda: the script (tab_cloud_service.TabCloudService) behind
# the frame of a provider (@aws_oa/aws_utils/service_provider_util.py, zipped in beside this file),
# handed the table and the bucket of aws.
#
# its events are those of the backend service subsystem alone:
#   { kind: "service", op, ... }   what the template exposes, a hook of an instance (a cloud made,
#                                  removed), an api call, its health
#
# the function has no address of its own: it is invoked by the subsystem (its roles are let in by a
# permission on this function: ../service_register.py). it asks text-index for its account at the
# door between subsystems, by the functions of the subsystem its environment names.
#
# environment (../ensure_architect.py):
#   TABLE_DATA                the one table
#   BUCKET_CONTENT            the bucket of snapshots
#   SERVICE_CONFIG            json: the limits, how long a signed address holds (config_gen.service_config_build)
#   FUNCTION_SUBSYSTEM        the subsystem's api function, FUNCTION_SUBSYSTEM_LONG its worker:
#                             the door between subsystems (text-index)

import json
import os

from service_provider_util import provider_build
from tab_cloud_service import TabCloudService


def resource_make():
    """what the script is handed as context.resource."""
    import boto3
    from botocore.config import Config

    from storage_db import Db
    from storage_s3 import Bucket

    region = os.environ["AWS_REGION"]
    session = boto3.Session(region_name=region)
    # a signed address of s3 that works: signature v4, the regional endpoint
    s3 = session.client("s3", region_name=region, endpoint_url=f"https://s3.{region}.amazonaws.com", config=Config(signature_version="s3v4", s3={"addressing_style": "virtual"}))
    return {
        "db": Db(session.resource("dynamodb", config=Config(max_pool_connections=40)).meta.client, os.environ["TABLE_DATA"]),
        "bucket": Bucket(s3, os.environ["BUCKET_CONTENT"]),
        "config": json.loads(os.environ["SERVICE_CONFIG"]),
    }


lambda_handler = provider_build(TabCloudService, resource_make)
