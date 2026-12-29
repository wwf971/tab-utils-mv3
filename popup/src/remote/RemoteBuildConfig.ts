// What the build knows of the cloud it was made for, embedded by popup/vite.config.ts from
// backend_aws/config_gen.yaml: the address of the backend service subsystem the tab cloud is
// registered at. Not a credential: who signs in there is asked of the subsystem (GET /status), and
// the reader may set another address in the settings of the cloud (a backend of this machine, say).

export interface RemoteBuildDefaults {
  endpointUrl: string
}

declare const __TAB_CLOUD_DEFAULTS__: RemoteBuildDefaults

export const remoteBuildDefaults = __TAB_CLOUD_DEFAULTS__
