import { observer } from 'mobx-react-lite'
import { SettingIcon } from '@wwf971/react-comp-misc'
import type { RemoteStore } from './RemoteStore'
import './SignInHint.css'

// The Tab Cloud group of the Common tab: who is signed in, signing in and out, and the settings of
// the cloud (RemoteSettingsPanel.tsx). The one place the account is; elsewhere SignInHint says that
// a sign-in comes first.
export const RemoteAccountPanel = observer(function RemoteAccountPanel({ store }: { store: RemoteStore }) {
  const state = store.signInState
  const stateText = state === 'asking' ? 'Reaching the tab cloud...'
    : state === 'down' ? 'The tab cloud was not reached'
      : state === 'signedOut' ? 'Not signed in'
        : store.isAuthNone ? 'A backend of this machine: nobody signs in' : `Signed in as ${store.loginDisplayName}`
  const isBusy = store.settingsAction !== null
  return (
    <div className="remote-account">
      <div className="remote-account-words">
        <div className={`remote-account-state remote-account-state-${state}`}>{stateText}</div>
        <div className="remote-account-says">
          {state === 'down' ? 'Check the connection, or the address of the cloud in its settings' : 'Keeps your tabs, bookmarks, snapshots and extracted pages'}
        </div>
      </div>
      <div className="remote-account-buttons">
        {state === 'signedOut' ? <button type="button" className="control-bar-button control-bar-button-primary" disabled={isBusy} onClick={() => store.setLoginOpen(true)}>Sign In...</button> : null}
        {state === 'ready' && !store.isAuthNone ? <button type="button" className="control-bar-button" disabled={isBusy} onClick={() => void store.logout()}>Sign Out</button> : null}
        {state === 'down' ? <button type="button" className="control-bar-button" onClick={() => void store.authInfoAsk()}>Try Again</button> : null}
        <button type="button" className="control-bar-button" title="What the cloud holds, its search, and its address" onClick={() => store.setSettingsOpen(true)}>
          <SettingIcon />
          Settings...
        </button>
      </div>
    </div>
  )
})
