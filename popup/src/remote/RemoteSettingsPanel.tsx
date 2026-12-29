import { useState } from 'react'
import { observer } from 'mobx-react-lite'
import { ConfigPanel, CrossIcon, type ConfigCustomControlProps } from '@wwf971/react-comp-misc'
import { RemoteStore } from './RemoteStore'
import { remoteBuildDefaults } from './RemoteBuildConfig'
import { CHALLENGE_MFA } from './CognitoAuth'

// Settings of the tab cloud (opened from the Common tab, RemoteAccountPanel.tsx): where the cloud is (the address of the backend service subsystem it
// is kept at), who is signed in there (a user name and a password, then the code of an
// authenticator app when the account has one), what the cloud holds, and whether search is on.
// Built from the config-panel series; every state lives in RemoteStore.
export const RemoteSettingsPanel = observer(function RemoteSettingsPanel({
  store
}: {
  store: RemoteStore
}) {
  const settings = {
    remote_cloud_endpoint_url: store.endpointUrl,
    endpointDefaultControl: store,
    loginControl: store,
    cloudStatus: store
  }
  const [configStruct] = useState(() => ({
    items: [
      {
        id: 'remote_account_group',
        label: 'Account',
        type: 'group',
        children: [
          { id: 'loginControl', label: 'Signed in', type: 'custom', compName: 'loginControl', isFullWidth: true, defaultValue: null }
        ]
      },
      {
        id: 'remote_cloud_group',
        label: 'The cloud',
        type: 'group',
        children: [
          { id: 'cloudStatus', label: 'What it holds', type: 'custom', compName: 'cloudStatus', isFullWidth: true, defaultValue: null }
        ]
      },
      {
        id: 'remote_endpoint_group',
        label: 'Where the cloud is',
        type: 'group',
        children: [
          {
            id: 'remote_cloud_endpoint_url',
            label: 'Address',
            description: 'The backend service subsystem the cloud is kept at (http://127.0.0.1:45261 for a backend of this machine)',
            type: 'string',
            defaultValue: remoteBuildDefaults.endpointUrl
          },
          { id: 'endpointDefaultControl', label: 'Default', type: 'custom', compName: 'endpointDefaultControl', isFullWidth: true, defaultValue: null }
        ]
      }
    ],
    getComp: (compName: string) => {
      if (compName === 'loginControl') return RemoteLoginControl
      if (compName === 'endpointDefaultControl') return RemoteEndpointDefaultControl
      if (compName === 'cloudStatus') return RemoteCloudStatusControl
      return null
    }
  }))

  return (
    <div className="remote-settings-backdrop" onClick={() => store.setSettingsOpen(false)}>
      <div className="remote-settings-panel" onClick={(event) => event.stopPropagation()}>
        <div className="remote-settings-title">
          <span>Tab Cloud Settings</span>
          <button type="button" className="control-bar-button" onClick={() => store.setSettingsOpen(false)}>
            Close
          </button>
        </div>
        <div className={`remote-settings-message tab-search-message-${store.settingsMessageStatus}`}>
          {store.settingsMessageText || 'Sign in to keep windows, tabs, bookmarks and snapshots in the cloud'}
        </div>
        <ConfigPanel
          data={settings}
          config={configStruct}
          onEvent={(eventType: string, eventData: Record<string, unknown>) => {
            if (eventType !== 'valueChangeAttempt' && eventType !== 'valueDefaultSetAttempt') return undefined
            const valueId = String(eventData.valueId ?? '')
            if (valueId === 'remote_cloud_endpoint_url') return store.updateEndpointUrl(String(eventData.value ?? ''))
            return { code: 0 }
          }}
        />
      </div>
    </div>
  )
})

// The dialogs of the account and the cloud, over whichever tab is shown: signing in is asked for
// from several of them (SignInHint.tsx).
export const RemoteDialogs = observer(function RemoteDialogs({ store }: { store: RemoteStore }) {
  return (
    <>
      {store.isSettingsOpen ? <RemoteSettingsPanel store={store} /> : null}
      {store.isLoginOpen ? <RemoteLoginPopup store={store} /> : null}
    </>
  )
})

const RemoteEndpointDefaultControl = observer(function RemoteEndpointDefaultControl({ value }: ConfigCustomControlProps) {
  const store = value as RemoteStore | null
  if (!store) return null
  return (
    <div className="remote-login-control">
      <div className="remote-login-state">
        {remoteBuildDefaults.endpointUrl ? `The cloud this build was made for: ${remoteBuildDefaults.endpointUrl}` : 'This build names no cloud: type its address above'}
      </div>
      {remoteBuildDefaults.endpointUrl ? (
        <div className="remote-login-buttons">
          <button
            type="button"
            className="control-bar-button"
            disabled={store.settingsAction !== null || store.isEndpointDefault}
            title={store.isEndpointDefault ? 'The address is the default already' : ''}
            onClick={() => void store.restoreBuildDefaults()}
          >
            Use the Default
          </button>
        </div>
      ) : null}
    </div>
  )
})

const RemoteLoginControl = observer(function RemoteLoginControl({ value }: ConfigCustomControlProps) {
  const store = value as RemoteStore | null
  if (!store) return null
  const isBusy = store.settingsAction !== null
  let stateText = 'Not signed in'
  if (!store.authInfo) stateText = 'The cloud was not reached: check its address below'
  else if (store.isAuthNone) stateText = 'A backend of this machine: nobody signs in'
  else if (store.isLoggedIn) stateText = `Signed in as ${store.loginDisplayName}`
  return (
    <div className="remote-login-control">
      <div className="remote-login-state">{stateText}</div>
      {store.authInfo && !store.isAuthNone ? (
        <div className="remote-login-buttons">
          {store.isLoggedIn ? (
            <button type="button" className="control-bar-button" disabled={isBusy} onClick={() => void store.logout()}>Sign Out</button>
          ) : (
            <button type="button" className="control-bar-button" disabled={isBusy} onClick={() => store.setLoginOpen(true)}>Sign In</button>
          )}
        </div>
      ) : null}
    </div>
  )
})

const RemoteLoginPopup = observer(function RemoteLoginPopup({ store }: { store: RemoteStore }) {
  const isBusy = store.settingsAction !== null
  const challenge = store.settingsChallenge
  return (
    <div className="remote-login-backdrop">
      <form
        className="remote-login-popup"
        onSubmit={(event) => {
          event.preventDefault()
          void (challenge ? store.loginChallengeAnswer() : store.login())
        }}
      >
        <div className="remote-login-popup-title">
          <span>{challenge ? 'One more step' : 'Sign in to the cloud'}</span>
          <button type="button" className="remote-login-popup-close" onClick={() => store.setLoginOpen(false)}>
            <CrossIcon />
          </button>
        </div>
        {challenge ? (
          challenge.name === CHALLENGE_MFA ? (
            <label className="remote-login-field">
              <span>Code of your authenticator app</span>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                className="remote-login-input"
                value={store.settingsCode}
                disabled={isBusy}
                autoFocus
                onChange={(event) => store.setSettingsCode(event.currentTarget.value)}
              />
            </label>
          ) : (
            <label className="remote-login-field">
              <span>A new password for {challenge.userName}</span>
              <input
                type="password"
                autoComplete="new-password"
                className="remote-login-input"
                value={store.settingsPasswordNew}
                disabled={isBusy}
                autoFocus
                onChange={(event) => store.setSettingsPasswordNew(event.currentTarget.value)}
              />
            </label>
          )
        ) : (
          <>
            <label className="remote-login-field">
              <span>User name</span>
              <input
                type="text"
                autoComplete="username"
                className="remote-login-input"
                value={store.settingsUsername}
                disabled={isBusy}
                autoFocus
                onChange={(event) => store.setSettingsUsername(event.currentTarget.value)}
              />
            </label>
            <label className="remote-login-field">
              <span>Password</span>
              <input
                type="password"
                autoComplete="current-password"
                className="remote-login-input"
                value={store.settingsPassword}
                disabled={isBusy}
                onChange={(event) => store.setSettingsPassword(event.currentTarget.value)}
              />
            </label>
          </>
        )}
        <div className="remote-login-buttons">
          <button
            type="submit"
            className="control-bar-button control-bar-button-primary"
            disabled={isBusy || (challenge
              ? (challenge.name === CHALLENGE_MFA ? store.settingsCode.length !== 6 : !store.settingsPasswordNew)
              : (!store.settingsUsername || !store.settingsPassword))}
          >
            {challenge ? 'Continue' : 'Sign In'}
          </button>
        </div>
        {store.settingsMessageText ? (
          <div className={`remote-login-message tab-search-message-${store.settingsMessageStatus}`}>{store.settingsMessageText}</div>
        ) : null}
      </form>
    </div>
  )
})

const RemoteCloudStatusControl = observer(function RemoteCloudStatusControl({ value }: ConfigCustomControlProps) {
  const store = value as RemoteStore | null
  if (!store) return null
  const isBusy = store.settingsAction !== null
  const count = store.cloudCount
  const rowList: Array<[string, string]> = count ? [
    ['Windows', `${count.window}${count.windowTrashed ? ` (${count.windowTrashed} in the trash)` : ''}`],
    ['Tabs', `${count.tab}${count.tabTrashed ? ` (${count.tabTrashed} in the trash)` : ''}`],
    ['Tags', String(count.tag)],
    ['Bookmark trees', `${count.tree} (${count.node} folders and bookmarks)`],
    ['Snapshots', `${count.snapshot} (${sizeText(count.snapshotByte)})`]
  ] : []
  return (
    <div className="remote-aws-status">
      {count ? null : <div className="remote-cloud-empty">{store.isLoggedIn ? 'Not read yet' : 'Sign in to see what the cloud holds'}</div>}
      <div className="remote-aws-table remote-cloud-count">
        {rowList.map(([label, text]) => (
          <div className="remote-aws-table-row" key={label}>
            <span>{label}</span>
            <span>{text}</span>
          </div>
        ))}
        <div className="remote-aws-table-row">
          <span>Search</span>
          <span className={store.searchState === 'on' ? 'remote-aws-ok' : store.searchState === 'unknown' ? '' : 'remote-aws-bad'}>
            {store.searchState === 'unknown' ? 'not asked yet' : store.searchStateText}
          </span>
        </div>
      </div>
      <div className="remote-login-buttons">
        <button type="button" className="control-bar-button" disabled={isBusy || !store.isLoggedIn} onClick={() => void store.statusFetch()}>
          Read Again
        </button>
        {store.searchState === 'off' ? (
          <button type="button" className="control-bar-button control-bar-button-primary" disabled={isBusy} onClick={() => void store.searchTurnOn()}>
            Turn Search On
          </button>
        ) : (
          <button
            type="button"
            className="control-bar-button"
            disabled={isBusy || store.searchState !== 'on'}
            title="Index everything the cloud holds again (after the index was away for long)"
            onClick={() => void store.indexRebuild()}
          >
            Index Again
          </button>
        )}
      </div>
    </div>
  )
})

function sizeText(byte: number) {
  if (byte < 1024) return `${byte} B`
  if (byte < 1024 * 1024) return `${(byte / 1024).toFixed(1)} KB`
  return `${(byte / 1024 / 1024).toFixed(1)} MB`
}
