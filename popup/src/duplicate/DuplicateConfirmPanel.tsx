import { observer } from 'mobx-react-lite'
import { countText, type DuplicateStore } from './DuplicateStore'
import '../PopupDialog.css'

// The question asked before an action of the Duplicates tab that cannot be
// taken back from the panel: closing every extra tab, deleting a rule,
// restoring the built-in rules. Clicking the backdrop answers no.
export const DuplicateConfirmPanel = observer(function DuplicateConfirmPanel({
  store
}: {
  store: DuplicateStore
}) {
  const confirm = store.confirm
  if (!confirm) return null
  const isBusy = store.isBusy

  let titleText = ''
  let bodyText = ''
  let actionText = ''
  let isDanger = true
  if (confirm.kind === 'closeAll') {
    titleText = `Close ${countText(confirm.tabCount, 'extra tab')}?`
    bodyText = `Every tab not marked Keep is closed, in ${countText(confirm.groupCount, 'group')}. ` +
      'One tab of each group stays open' +
      (store.isPinnedProtected ? ', and pinned tabs stay open.' : '.') +
      ' Closed tabs can be reopened from the browser history.'
    actionText = `Close ${countText(confirm.tabCount, 'Tab')}`
  }
  if (confirm.kind === 'deleteRule') {
    const rule = store.rules.find((item) => item.ruleId === confirm.ruleId)
    titleText = `Delete the rule "${rule?.name ?? ''}"?`
    bodyText = rule?.builtinId
      ? 'This is a built-in rule: Restore Built-in Rules brings it back.'
      : 'This is your own rule: it cannot be brought back.'
    actionText = 'Delete Rule'
  }
  if (confirm.kind === 'restoreBuiltin') {
    const parts = []
    if (confirm.countAdded > 0) parts.push(`brings back ${countText(confirm.countAdded, 'deleted built-in rule')}`)
    if (confirm.countReset > 0) parts.push(`resets ${countText(confirm.countReset, 'changed built-in rule')} to as shipped`)
    titleText = 'Restore the built-in rules?'
    bodyText = `This ${parts.join(' and ')}. Your own rules stay as they are.`
    actionText = 'Restore'
    isDanger = false
  }

  return (
    <div className="popup-dialog-backdrop" onClick={() => store.closeConfirm()}>
      <div
        className="popup-dialog popup-dialog-narrow"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="popup-dialog-title">{titleText}</div>
        <div className="popup-dialog-text">{bodyText}</div>
        <div className="popup-dialog-actions">
          <button
            type="button"
            className="control-bar-button"
            disabled={isBusy}
            onClick={() => store.closeConfirm()}
          >
            Cancel
          </button>
          <button
            type="button"
            className={`control-bar-button ${isDanger ? 'control-bar-button-danger' : 'control-bar-button-primary'}`}
            disabled={isBusy}
            onClick={() => { void store.applyConfirm() }}
          >
            {actionText}
          </button>
        </div>
      </div>
    </div>
  )
})
