# The backend on AWS

The tab cloud is a **provider** of the backend service subsystem of the deployment (`@aws_oa/_doc_page_service`): one Lambda function running a service script of react-doc (`Service`, `@api` of `service_define.py`). It has no address of its own. The extension and the console ask the subsystem, the subsystem checks who asks and hands the call to the function as the cloud of that account. What the cloud keeps: [What the cloud keeps](./tab-cloud-data.md).

It is a sub-project of the deployment that lives in this repository (`backend_aws/`), not in aws_oa: it finds aws_oa by `AWS_OA_DIR`, or `aws_oa_dir` of the git-ignored `backend_aws/config.0.yaml` (`aws_oa_dir.py`), and is named, configured and deployed by aws_oa's rules. It stands on aws_oa as it is: its shared modules (`aws_utils`), the table and bucket adapters of the doc storage service (`storage_db.py`, `storage_s3.py`, zipped into the function), the generated config of the subsystem and of the user pool.

## What is made

Every name is `{prefix}--{resource}`; the prefix is `name_prefix` of `config.0.yaml`.

| resource | name | what for |
| --- | --- | --- |
| a table | `--data` | every cloud: windows, tabs, tags, trees and their nodes, snapshots, captures |
| a bucket | `--content` | `snapshot/{cloud}/{snapshot}.json.gz`, `capture/{cloud}/{capture}.gz`. Private; read and written only by signed addresses (CORS GET, PUT from any origin) |
| a function, its role | `--provider`, `--provider-role` | the provider. Its role reaches the table, the bucket, and logs |
| a group of the user pool | `product-tab-utils` | who may hold a cloud (the audience of the template) |

Nothing costs while nobody asks: a table billed per request, a bucket, a function.

**Search** is the index service of each account (`@aws_oa/_doc_page_index`, template `text-index`). The provider declares it as a dependency it may go without (`dependencyList`), and asks it at the door between subsystems: its environment names the functions of the subsystem (`FUNCTION_SUBSYSTEM`, `FUNCTION_SUBSYSTEM_LONG`), and registering lets its role invoke them. Nothing of the subsystem's own config changes.

## Scripts

```sh
cd backend_aws                       # every script: AWS_OA_DIR, or aws_oa_dir in config.0.yaml
python3 ensure_architect.py          # the group, the table, the bucket, the role, the function
python3 service_register.py          # the template registered (again: a new version when the declaration changed)
python3 account_role_give.py --user NAME   # an account that exists given the role (--show: what it holds)
python3 check_deploy.py              # the function asked directly: windows, trash, bookmarks, a snapshot and a capture over https
python3 check_deploy.py flow         # a throwaway account the way a page goes, search through its index space
python3 test.py                      # everything on this machine, in memory (the subsystem, text-index)
python3 local_serve.py --seed        # the subsystem in memory with the template, on 127.0.0.1:45261
```

Deploy order from nothing: the ensure scripts of `_0_auth_cognito` and `_doc_page_service` (and `_doc_page_index` for search), then `ensure_architect.py`, then `service_register.py`. A change of the script: `ensure_architect.py` (the code), then `service_register.py` (the declaration, a new version). The python of the deployment scripts is the conda env of aws_oa (Python 3.8, boto3).

**Who may hold a cloud** is said once, as the template is first registered (`tab_utils.use` of `config.yaml`: audience `member`, role `product-tab-utils`); afterwards it is the subsystem's to keep. An account that registers at the product is given the role by the product's sign-up policy; an account that exists is given it by `account_role_give.py`. Never by a full run of `_0_auth_cognito/ensure_cognito.py`: it sets the groups of the configured users to their config list.

## The extension

The extension knows the address of the subsystem from its build (`popup/vite.config.ts` reads `tab_utils.subsystem_api_endpoint` of `backend_aws/config_gen.yaml`); the reader may set another in the settings of the cloud (Common tab) (`http://127.0.0.1:45261` for the local stack, where nobody signs in). It signs in with an app client the subsystem names in its status, keeps the refresh token in `storage.local`, and sends the access token with every call.

## Tests

- `test.py`: the script behind the frame of a provider, registered at the subsystem in memory, with text-index in memory beside it: who may hold a cloud (one per account, the role), another account reaches nothing, the cloud removed with its instance; windows and tabs, groups, order, tags, the trash; bookmark trees, imports in parts, moves (not into itself, into another tree), removal; snapshots by signed addresses, kept, read back, the oldest removed beyond the count; captures by signed addresses, of a tab or of none, given to another tab, kept when their tab is removed for good, removed with their bytes; search by any part, the trash left out, an account without an index space, the index made again.
- `check_deploy.py` and `check_deploy.py flow`: the deployed function and the way a page goes, removing everything they make.
