import { observer } from 'mobx-react-lite'
import type { RemoteStore } from './RemoteStore'
import './SignInHint.css'

// Said where something of the tab cloud would be shown or done while nobody is signed in: that a
// sign-in comes first, and what for, with the button that signs in right there. The account itself
// is on the Common tab (RemoteAccountPanel.tsx).
//
//   isLine   one line beside other controls; otherwise it takes the place of what is not shown
//
// Nothing is said before it is known (the session is read, the cloud asked, as the popup opens).
export const SignInHint = observer(function SignInHint({
  store, says, isLine = false
}: {
  store: RemoteStore
  // what the sign-in is for here
  says: string
  isLine?: boolean
}) {
  const state = store.signInState
  if (state === 'ready') return null
  if (state === 'asking') return isLine ? null : <div className="popup-empty sign-in-hint">Reaching the tab cloud...</div>
  const isDown = state === 'down'
  const buttonList = isDown ? (
    <>
      <button type="button" className="control-bar-button" onClick={() => void store.authInfoAsk()}>Try Again</button>
      <button type="button" className="control-bar-button" onClick={() => store.setSettingsOpen(true)}>Cloud Settings...</button>
    </>
  ) : (
    <button type="button" className="control-bar-button control-bar-button-primary" onClick={() => store.setLoginOpen(true)}>Sign In...</button>
  )
  if (isLine) {
    return (
      <div className="sign-in-line">
        <span className="sign-in-line-words">{isDown ? 'The tab cloud was not reached.' : 'You are not signed in to the tab cloud.'} {says}</span>
        {buttonList}
      </div>
    )
  }
  return (
    <div className="popup-empty sign-in-hint">
      <div className="popup-empty-title">{isDown ? 'The tab cloud was not reached' : 'You are not signed in to the tab cloud'}</div>
      <div>{isDown ? 'Check the connection, or the address of the cloud in its settings' : says}</div>
      <div className="sign-in-hint-buttons">{buttonList}</div>
      {isDown ? null : <div className="sign-in-hint-place">Your account is on the Common tab</div>}
    </div>
  )
})
