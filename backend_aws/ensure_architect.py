# ensure all aws resource instances of the tab cloud, in dependency order:
#   the role that may hold a cloud, in the user pool (a group)
#   -> the table (every cloud: windows, tabs, tags, trees and their nodes, snapshots)
#   -> the bucket (the bytes of snapshots)
#   -> the provider role -> the provider function
#
# 'ensure' means: create if missing, update if config differs, never recreate. what was made is
# saved to config_gen.yaml. what every resource is for: @doc/tab-cloud-backend.md.
#
# NOTHING here costs while nobody asks: a table billed per request, a bucket, a function.
#
# the service has no address of its own: it is asked by the backend service subsystem
# (@aws_oa/_doc_page_service) alone, which is told of it by service_register.py (run after this
# script). the provider asks text-index for its account at the door between subsystems: it is told
# the functions of the subsystem (FUNCTION_SUBSYSTEM, FUNCTION_SUBSYSTEM_LONG), and service_register.py
# lets its role invoke them.
#
# an aws call denied to the deploying iam user does not stop the script: it is recorded, the steps
# that do not depend on it go on, and the list is printed at the end with the iam statements to
# attach (exit code 2); then run again.
#
# ensure everything:            python3 ensure_architect.py
# delete everything:            python3 ensure_architect.py --delete all
# delete under an old prefix:   python3 ensure_architect.py --delete all --assume-prefix xxx

import json
import sys
from pathlib import Path

DIR_SELF = Path(__file__).resolve().parent
sys.path.insert(0, str(DIR_SELF))
from aws_oa_dir import DIR_AWS_OA  # noqa: E402,F401  the repository of the deployment, on the path of python

from aws_utils import (  # noqa: E402
    bucket_delete,
    delete_confirm,
    denied_report,
    lambda_delete,
    lambda_log_group_delete,
    lambda_role_delete,
    lambda_role_ensure,
    lambda_zip_build,
    step_try,
)
from aws_utils.service_architect_util import (  # noqa: E402
    access_group_list_ensure,
    data_bucket_ensure,
    data_table_delete,
    data_table_ensure,
    ensure_args_parse,
    function_ensure,
    policy_build,
    statement_bucket_list,
    statement_data_table,
    statement_logs,
)
from config_gen import (  # noqa: E402
    CONFIG_KEY,
    DIR_BACKEND,
    SUB_NAME_AUTH,
    aws_client_make,
    config_gen_load,
    config_gen_save,
    config_load,
    module_shared_list_get,
    names_build,
    service_config_build,
    sub_gen_load,
    subsystem_gen_load,
)

GROUP_DESCRIPTION = "A role that may hold a cloud of Tab Utils (the audience of its service template), given by the sign-up policy of its product"
# a browser (the extension, the console) puts the bytes of a snapshot to a signed address and reads them back
BUCKET_CORS_RULE_LIST = [{
    "AllowedMethods": ["GET", "PUT", "HEAD"], "AllowedOrigins": ["*"], "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag", "Content-Length", "Content-Type"], "MaxAgeSeconds": 3000,
}]


def provider_env_build(config, names, subsystem_gen):
    return {
        "TABLE_DATA": names["table_data"],
        "BUCKET_CONTENT": names["bucket_content"],
        "SERVICE_CONFIG": json.dumps(service_config_build(config), separators=(",", ":"), sort_keys=True),
        # the door between subsystems: how the provider asks text-index for its account (tab_cloud_index.py)
        "FUNCTION_SUBSYSTEM": subsystem_gen["api_function"],
        "FUNCTION_SUBSYSTEM_LONG": subsystem_gen["worker_function"],
    }


def architecture_ensure(config, names):
    region = config["aws"]["region_name"]
    service = config[CONFIG_KEY]
    subsystem_gen = subsystem_gen_load()
    account_id = aws_client_make(config, "sts").get_caller_identity()["Account"]

    # who may hold a cloud is said by roles (config: use.role_list, kept by the subsystem once the
    # template is registered): each must be a group of the user pool, or nobody can be given it
    role_list = list(service["use"].get("role_list") or [])
    if role_list:
        pool_id = sub_gen_load(SUB_NAME_AUTH, "cognito")["user_pool_id"]
        access_group_list_ensure(aws_client_make(config, "cognito-idp"), pool_id, role_list, GROUP_DESCRIPTION)

    step_try(f"the table {names['table_data']}", data_table_ensure, aws_client_make(config, "dynamodb"), names["table_data"])
    step_try(f"the bucket {names['bucket_content']}", data_bucket_ensure, aws_client_make(config, "s3"), names["bucket_content"], region, names["prefix"], None, BUCKET_CORS_RULE_LIST)

    zip_bytes = lambda_zip_build(DIR_BACKEND, module_shared_list_get(config))
    print(f"deployment zip of the provider: {len(zip_bytes)} bytes")
    is_role_ok, provider_role_arn = step_try(
        f"the provider role {names['provider_role']}",
        lambda_role_ensure, aws_client_make(config, "iam"), names["provider_role"],
        policy_build([statement_logs(), statement_data_table(names["table_data"], region, account_id)] + statement_bucket_list(names["bucket_content"], "Content")),
    )
    provider_arn = None
    if is_role_ok:
        _is_ok, provider_arn = step_try(
            f"the provider lambda {names['provider_function']}",
            function_ensure, aws_client_make(config, "lambda"), names["provider_function"], service["lambda"]["provider"], provider_role_arn,
            provider_env_build(config, names, subsystem_gen), zip_bytes,
        )

    config_gen = config_gen_load()
    config_gen[CONFIG_KEY] = dict(config_gen.get(CONFIG_KEY) or {}, **{
        "region_name": region,
        "table_data": names["table_data"],
        "bucket_content": names["bucket_content"],
        "provider_function": names["provider_function"],
        "provider_function_arn": provider_arn,
        "provider_role": names["provider_role"],
        "provider_role_arn": provider_role_arn if is_role_ok else None,
        "subsystem_api_endpoint": subsystem_gen["api_endpoint"],
    })
    config_gen_save(config_gen)
    print("saved to config_gen.yaml")
    print("next: python3 service_register.py (the template registered at the backend service subsystem)")


def architecture_delete(config, names):
    delete_confirm(
        f"All AWS resources of the tab cloud with prefix {names['prefix']!r} will be deleted: the cloud of every account "
        "(its windows, tabs, tags, bookmark trees), the snapshots kept in the bucket. The indexes of the clouds stay in "
        "the index spaces of their accounts until those are removed. The template stays registered at the backend service "
        "subsystem until service_register.py --remove (or --terminate, which lets every instance go first). The group of "
        "the user pool stays."
    )
    iam = aws_client_make(config, "iam")
    step_try(f"delete the lambda {names['provider_function']}", lambda_delete, aws_client_make(config, "lambda"), names["provider_function"])
    step_try(f"delete the log group of the lambda {names['provider_function']}", lambda_log_group_delete, aws_client_make(config, "logs"), names["provider_function"])
    step_try(f"delete the role {names['provider_role']}", lambda_role_delete, iam, names["provider_role"])
    step_try(f"delete the bucket {names['bucket_content']} with its objects", bucket_delete, aws_client_make(config, "s3"), names["bucket_content"])
    step_try(f"delete the table {names['table_data']}", data_table_delete, aws_client_make(config, "dynamodb"), names["table_data"])


def main():
    args = ensure_args_parse("ensure or delete the architecture of the tab cloud")
    config = config_load()
    if args.assume_prefix is not None:
        config["name_prefix"] = args.assume_prefix
    names = names_build(config)
    if args.delete == "all":
        architecture_delete(config, names)
    else:
        architecture_ensure(config, names)
    if denied_report():
        raise SystemExit(2)


if __name__ == "__main__":
    main()
