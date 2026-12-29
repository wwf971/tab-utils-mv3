# the template "tab-utils" registered at the backend service subsystem of the deployment
# (@aws_oa/_doc_page_service; @react-doc/backend_remote/service/doc/README.md#what-is-registered).
# an app template, one instance per account (expose.instance.mode single): its cloud. a doc page
# relies on it by its name in .doc-page/service.yaml (requireList); the extension names it in every call.
#
#   python3 service_register.py                  registered, or registered again (a new version when the script changed)
#   python3 service_register.py --show           the template as the subsystem holds it
#   python3 service_register.py --pause [--note] every call of its instances refused, nothing removed
#   python3 service_register.py --resume         active again
#   python3 service_register.py --terminate      every cloud of every account let go, the template removed
#   python3 service_register.py --remove         the template out of the registry; its instances stay listed
#
# registering does three things, each an ensure:
#   - the roles of the subsystem may invoke the provider function, and the provider role may invoke
#     the functions of the subsystem (the door between subsystems: text-index for its account)
#   - the subsystem asks the provider what it exposes and keeps the answer: the declaration is never
#     typed here. a declaration that changed is a new version of the template
#   - the first time: who may hold a cloud (config.yaml: tab_utils.use). afterwards that is the
#     subsystem's to keep, and this script never overwrites it
#
# run ensure_architect.py first (the provider function must be there), and the ensure script of
# @aws_oa/_doc_page_service before that.

import argparse
import json
import sys
from pathlib import Path

DIR_SELF = Path(__file__).resolve().parent
sys.path.insert(0, str(DIR_SELF))
from aws_oa_dir import DIR_AWS_OA  # noqa: E402,F401  the repository of the deployment, on the path of python

from aws_utils.service_register_util import template_get, template_register, template_remove, template_state_set, template_terminate  # noqa: E402
from config_gen import CONFIG_KEY, config_gen_load, config_load, subsystem_gen_load, use_build  # noqa: E402
from store_local import TEMPLATE_DESCRIPTION  # noqa: E402


def main():
    parser = argparse.ArgumentParser(description="register the template of the tab cloud at the backend service subsystem")
    parser.add_argument("--show", action="store_true", help="print the template as the subsystem holds it")
    parser.add_argument("--pause", action="store_true", help="refuse every call of its instances; nothing is removed")
    parser.add_argument("--resume", action="store_true", help="active again")
    parser.add_argument("--terminate", action="store_true", help="let every cloud of every account go, remove the template")
    parser.add_argument("--force", action="store_true", help="with --terminate: remove an instance whatever its provider says")
    parser.add_argument("--remove", action="store_true", help="take the template out of the subsystem; its instances stay listed")
    parser.add_argument("--note", default="", help="what changed (a new version), or why it is paused")
    args = parser.parse_args()
    config = config_load()
    subsystem_gen = subsystem_gen_load()
    gen = config_gen_load().get(CONFIG_KEY) or {}
    template_name = config[CONFIG_KEY]["template_name"]
    if args.show:
        print(json.dumps(template_get(config, subsystem_gen, template_name), indent=2, ensure_ascii=False))
        return 0
    if args.pause or args.resume:
        template_state_set(config, subsystem_gen, template_name, "paused" if args.pause else "active", args.note)
        return 0
    if args.terminate:
        template_terminate(config, subsystem_gen, template_name, is_forced=args.force, provider_function_name=gen.get("provider_function"), provider_role_arn_or_none=gen.get("provider_role_arn"))
        return 0
    if args.remove:
        template_remove(config, subsystem_gen, template_name, gen.get("provider_function"), gen.get("provider_role_arn"))
        return 0
    if not gen.get("provider_function_arn"):
        raise SystemExit("config_gen.yaml has no provider function: run ensure_architect.py first")
    template = {"name": template_name, "kind": "app", "description": TEMPLATE_DESCRIPTION, "config": {}, "note": args.note}
    template_register(config, subsystem_gen, gen["provider_function"], gen.get("provider_role_arn"), template, use_build(config))
    return 0


if __name__ == "__main__":
    sys.exit(main())
