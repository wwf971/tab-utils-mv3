import { observer } from 'mobx-react-lite'
import { SegmentedControl } from '@wwf971/react-comp-misc'
import { countText, type DuplicateRuleEditor as RuleEditorState, type DuplicateStore } from './DuplicateStore'
import '../PopupDialog.css'

// Dialog editing one key rule, new or existing. Every change is tried at
// once by the background: the result for the test URL, and what the rule
// alone does to the open tabs. Save stays greyed with its reason until the
// rule is valid. Clicking the backdrop cancels.
export const DuplicateRuleEditor = observer(function DuplicateRuleEditor({
  store
}: {
  store: DuplicateStore
}) {
  const editor = store.ruleEditor
  if (!editor) return null
  const draft = editor.draft
  const test = editor.test
  const builtin = store.getRuleBuiltin(draft.builtinId)
  const isBuiltinEdited = builtin !== null && (
    draft.name !== builtin.name ||
    draft.urlPattern !== builtin.urlPattern ||
    draft.ruleAction !== builtin.ruleAction ||
    draft.keyTemplate !== builtin.keyTemplate
  )
  const isLocked = editor.isSaving
  const saveWhy = store.ruleEditorSaveWhy
  const errorField = test?.errorField ?? null
  const errorText = test?.errorText ?? null

  return (
    <div className="popup-dialog-backdrop" onClick={() => store.closeRuleEditor()}>
      <div className="popup-dialog" onClick={(event) => event.stopPropagation()}>
        <div className="popup-dialog-title">
          {editor.ruleIdEditing === null ? 'New key rule' : 'Edit key rule'}
          {builtin ? (
            <span className="popup-dialog-mark">{isBuiltinEdited ? 'built-in, edited' : 'built-in'}</span>
          ) : null}
          {isBuiltinEdited ? (
            <button
              type="button"
              className="control-bar-button"
              disabled={isLocked}
              title="Put the shipped definition of this rule back into the form"
              onClick={() => store.restoreRuleDraftBuiltin()}
            >
              Restore Original
            </button>
          ) : null}
        </div>

        <div className="popup-dialog-text">
          A tab whose address matches the pattern gets the key. Tabs with the same key are
          duplicates. The rules are tried from the top; the first match decides.
        </div>

        <div className="popup-dialog-form">
          <label className="popup-dialog-label" htmlFor="duplicate-rule-name">Name</label>
          <input
            id="duplicate-rule-name"
            className="popup-dialog-input"
            value={draft.name}
            placeholder={editor.nameDefault}
            disabled={isLocked}
            spellCheck={false}
            onChange={(event) => store.setRuleDraft({ name: event.target.value })}
          />

          <label className="popup-dialog-label" htmlFor="duplicate-rule-pattern">URL pattern</label>
          <input
            id="duplicate-rule-pattern"
            className={`popup-dialog-input ${errorField === 'urlPattern' ? 'popup-dialog-input-error' : ''}`}
            value={draft.urlPattern}
            placeholder="^https?://(?:www\.)?example\.com/item/(\d+)"
            disabled={isLocked}
            spellCheck={false}
            autoFocus={editor.ruleIdEditing === null}
            onChange={(event) => store.setRuleDraft({ urlPattern: event.target.value })}
          />
          {errorField === 'urlPattern' ? (
            <div className="popup-dialog-error">{errorText}</div>
          ) : (
            <div className="popup-dialog-hint">
              A regular expression tried on the whole address; each ( ) captures a part
            </div>
          )}

          <span className="popup-dialog-label">Then</span>
          <div>
            <SegmentedControl
              data={{
                valueSelected: draft.ruleAction,
                segList: [
                  { value: 'key', labelText: 'Use a key' },
                  { value: 'skip', labelText: 'Skip the tab' }
                ]
              }}
              config={{ isDisabled: isLocked }}
              onEvent={(eventType: string, eventData: Record<string, unknown>) => {
                if (eventType === 'valueSelectedChange') {
                  store.setRuleDraft({ ruleAction: eventData.valueSelected === 'skip' ? 'skip' : 'key' })
                }
              }}
            />
          </div>

          {draft.ruleAction === 'key' ? (
            <>
              <label className="popup-dialog-label" htmlFor="duplicate-rule-key">Key</label>
              <input
                id="duplicate-rule-key"
                className={`popup-dialog-input ${errorField === 'keyTemplate' ? 'popup-dialog-input-error' : ''}`}
                value={draft.keyTemplate}
                placeholder="example:{1}"
                disabled={isLocked}
                spellCheck={false}
                onChange={(event) => store.setRuleDraft({ keyTemplate: event.target.value })}
              />
              {errorField === 'keyTemplate' ? (
                <div className="popup-dialog-error popup-dialog-note-two-line">{errorText}</div>
              ) : (
                <div className="popup-dialog-hint popup-dialog-note-two-line">
                  {'{1} {name}: captured parts · {host} {path} {query.v}: parts of the address · '}
                  {'{query.p|1}: 1 when missing'}
                </div>
              )}
            </>
          ) : (
            <div className="popup-dialog-hint">
              Matched tabs are left out: they are never duplicates, and later rules are not tried
            </div>
          )}

          <label className="popup-dialog-label" htmlFor="duplicate-rule-url">Test address</label>
          <input
            id="duplicate-rule-url"
            className="popup-dialog-input"
            value={editor.urlTest}
            placeholder="https://..."
            disabled={isLocked}
            spellCheck={false}
            onChange={(event) => store.setRuleUrlTest(event.target.value)}
          />

          <span className="popup-dialog-label">Result</span>
          <RuleTestResult editor={editor} />

          <span className="popup-dialog-label">Open tabs</span>
          <span className="popup-dialog-value popup-dialog-value-muted">
            {getOpenTabsText(editor)}
          </span>
        </div>

        {errorField === null && errorText ? (
          <div className="popup-dialog-error">{errorText}</div>
        ) : null}

        <div className="popup-dialog-actions">
          <button
            type="button"
            className="control-bar-button"
            disabled={isLocked}
            onClick={() => store.closeRuleEditor()}
          >
            Cancel
          </button>
          {/* a disabled button gets no mouse events, so its reason sits on a wrapper */}
          <span title={saveWhy ?? undefined}>
            <button
              type="button"
              className="control-bar-button control-bar-button-primary"
              disabled={saveWhy !== null}
              onClick={() => { void store.saveRuleEditor() }}
            >
              {editor.ruleIdEditing === null ? 'Add Rule' : 'Save Rule'}
            </button>
          </span>
        </div>
      </div>
    </div>
  )
})

const RuleTestResult = observer(function RuleTestResult({ editor }: { editor: RuleEditorState }) {
  const test = editor.test
  if (test === null) return <span className="popup-dialog-value popup-dialog-value-muted">Checking...</span>
  if (test.errorText) {
    return <span className="popup-dialog-value popup-dialog-value-muted">Fix the rule to see a result</span>
  }
  if (!editor.urlTest) {
    return <span className="popup-dialog-value popup-dialog-value-muted">Enter an address to try the rule</span>
  }
  const urlResult = test.urlResult ?? null
  if (urlResult === null) {
    return (
      <span className="popup-dialog-value popup-dialog-value-muted">
        No match: a later rule decides
      </span>
    )
  }
  if (urlResult.action === 'skip') {
    return <span className="popup-dialog-value">Skipped: never a duplicate</span>
  }
  return <span className="popup-dialog-value">Key {urlResult.key}</span>
})

function getOpenTabsText(editor: RuleEditorState) {
  const test = editor.test
  if (test === null || test.errorText || test.tabCountMatched === undefined) return '-'
  const matchedText = `This rule alone matches ${countText(test.tabCountMatched, 'open tab')}`
  if (editor.draft.ruleAction === 'skip' || test.tabCountMatched === 0) return matchedText
  const groupCount = test.groupCount ?? 0
  if (groupCount === 0) return `${matchedText}, no two with the same key`
  return `${matchedText}: ${countText(groupCount, 'key')} shared, ${countText(test.tabCountExtra ?? 0, 'extra tab')}`
}
