# the role that may hold a cloud given to an account of the user pool that exists already (an account
# that registers at the product is given it by the sign-up policy of the product instead). an ensure:
# the role is added when the account lacks it, nothing else of the account changes.
#
#   python3 account_role_give.py --user NAME          the roles of config.yaml (tab_utils.use.role_list)
#   python3 account_role_give.py --user NAME --show   what roles the account holds, nothing changed
#
# NAME is the user name of the account in the pool (wwf971). run ensure_architect.py first: it makes
# the roles (groups of the pool).

import argparse
import sys
from pathlib import Path

DIR_SELF = Path(__file__).resolve().parent
sys.path.insert(0, str(DIR_SELF))
from aws_oa_dir import DIR_AWS_OA  # noqa: E402,F401  the repository of the deployment, on the path of python

from config_gen import CONFIG_KEY, SUB_NAME_AUTH, aws_client_make, config_load, sub_gen_load  # noqa: E402


def group_list_get(cognito, pool_id, user_name):
    return sorted(group["GroupName"] for group in cognito.admin_list_groups_for_user(UserPoolId=pool_id, Username=user_name, Limit=60)["Groups"])


def main():
    parser = argparse.ArgumentParser(description="give the role of the tab cloud to an account of the user pool")
    parser.add_argument("--user", required=True, help="the user name of the account")
    parser.add_argument("--show", action="store_true", help="what roles it holds, nothing changed")
    args = parser.parse_args()
    config = config_load()
    cognito = aws_client_make(config, "cognito-idp")
    pool_id = sub_gen_load(SUB_NAME_AUTH, "cognito")["user_pool_id"]
    held = group_list_get(cognito, pool_id, args.user)
    if args.show:
        print(f"{args.user} holds: {', '.join(held) or '(no role)'}")
        return 0
    for role in config[CONFIG_KEY]["use"].get("role_list") or []:
        if role in held:
            print(f"{args.user} holds {role} already")
            continue
        cognito.admin_add_user_to_group(UserPoolId=pool_id, Username=args.user, GroupName=role)
        print(f"{args.user} is given {role}")
    print(f"{args.user} holds: {', '.join(group_list_get(cognito, pool_id, args.user))}")
    print("a session started before keeps the roles it was given: sign in again (or wait for the next refresh of the session)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
