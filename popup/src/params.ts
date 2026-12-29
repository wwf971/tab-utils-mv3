// Centralized tunable parameters of the popup (pagination sizes etc.);
// future parameters of this kind belong here too. What the cloud itself allows
// is its own (backend_aws/config.yaml: limit).

// one page of the tabs of the cloud (search, tabList)
export const REMOTE_SEARCH_PAGE_SIZE = 100

// one page of the remote tag selector's dropdown list (no more used: the
// cloud keeps few tags, listed at once)
export const REMOTE_TAG_PAGE_SIZE = 50
