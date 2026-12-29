# where the repository of the deployment lies (aws_oa: its shared modules aws_utils, its account
# config, the generated config of the sub-projects this backend stands on), which this backend is a
# provider of. ONE pointer, never a path written into a script:
#
#   the environment variable AWS_OA_DIR          (launch-dev sets it)
#   aws_oa_dir of config.0.yaml beside this file  (git-ignored: what is of this desk), relative to this folder
#
# importing this module puts the repository on the path of python, so `import aws_utils` and the
# scripts of the sub-projects are found as if this folder lay inside it. every script of this folder
# imports it first:
#
#   from aws_oa_dir import DIR_AWS_OA

import os
import sys
from pathlib import Path

import yaml

DIR_SELF = Path(__file__).resolve().parent
ENV_NAME = "AWS_OA_DIR"
CONFIG_KEY_DIR = "aws_oa_dir"


def aws_oa_dir_get():
    given, source = os.environ.get(ENV_NAME, "").strip(), f"the environment variable {ENV_NAME}"
    if not given:
        path_config = DIR_SELF / "config.0.yaml"
        held = (yaml.safe_load(path_config.read_text(encoding="utf-8")) or {}) if path_config.is_file() else {}
        given, source = str(held.get(CONFIG_KEY_DIR) or "").strip(), f"{CONFIG_KEY_DIR} of {path_config}"
    if not given:
        raise SystemExit(f"where the repository of the deployment (aws_oa) lies is not said: {ENV_NAME}, or {CONFIG_KEY_DIR} in config.0.yaml beside {__file__} (git-ignored)")
    path = Path(given)
    path = (path if path.is_absolute() else DIR_SELF / path).resolve()
    if not (path / "aws_utils" / "__init__.py").is_file():
        raise SystemExit(f"{path} ({source}) is no repository of the deployment: it has no aws_utils/")
    return path


DIR_AWS_OA = aws_oa_dir_get()
if str(DIR_AWS_OA) not in sys.path:
    sys.path.insert(0, str(DIR_AWS_OA))
