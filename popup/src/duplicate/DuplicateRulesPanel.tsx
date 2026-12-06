import { useRef } from 'react'
import { observer } from 'mobx-react-lite'
import { FolderView, SpinningCircle } from '@wwf971/react-comp-misc'
import { ControlBar } from '@wwf971/tab-manage-frontend-common'
import { useResultsHeightFit } from '../popupHeightFit'
import {
  countText,
  duplicateMatchModeList,
  type DuplicateMatchMode,
  type DuplicateStore
} from './DuplicateStore'
import { DuplicateConfirmPanel } from './DuplicateConfirmPanel'
import { DuplicateRuleEditor } from './DuplicateRuleEditor'
import './DuplicatePanel.css'

// The key rules in their order: the first enabled rule whose URL pattern
// matches a tab gives its key (or leaves it out). A rule is edited in a
// dialog; a built-in rule can be edited or deleted and is restored by
// Restore Built-in Rules.
export const DuplicateRulesPanel = observer(function DuplicateRulesPanel({
  store
}: {
  store: DuplicateStore
}) {
  const listRef = useRef<HTMLDivElement>(null)
  const listHeightPx = useResultsHeightFit(listRef, true) ?? 260
  const isBusy = store.isBusy
  const rule = store.ruleSelected
  const index = store.ruleSelectedIndex
  const { countAdded, countReset } = store.builtinRestoreCounts
  const countEnabled = store.rules.filter((item) => item.isEnabled).length
  const whySelect = 'Select a rule in the list first'

  const rows = store.rules.map((item) => ({
    id: item.ruleId,
    rowClassName: item.isEnabled ? '' : 'duplicate-rule-row-off',
    data: {
      isEnabled: { ruleId: item.ruleId, isEnabled: item.isEnabled, isLocked: isBusy },
      name: {
        name: item.name,
        markText: item.builtinId
          ? store.isRuleEdited(item) ? 'built-in, edited' : 'built-in'
          : ''
      },
      urlPattern: { text: item.urlPattern, isMuted: false },
      keyTemplate: item.ruleAction === 'skip'
        ? { text: 'skip the tab', isMuted: true }
        : { text: item.keyTemplate, isMuted: false }
    }
  }))

  return (
    <div className="tab-search-panel duplicate-panel">
      <ControlBar
        data={{
          buttons: [
            {
              id: 'rule-new',
              labelText: 'New Rule',
              isDisabled: isBusy || !store.isRulesLoaded,
              titleText: rule
                ? `Make a rule placed above "${rule.name}"`
                : 'Make a rule placed first (select a rule to place it above that rule)',
              onClick: () => { void store.openRuleEditor(null) }
            },
            {
              id: 'rule-edit',
              labelText: 'Edit',
              isDisabled: isBusy || !rule,
              titleText: rule ? `Edit "${rule.name}" (or double-click it)` : whySelect,
              onClick: () => { if (rule) void store.openRuleEditor(rule.ruleId) }
            },
            {
              id: 'rule-up',
              labelText: 'Move Up',
              isDisabled: isBusy || !rule || index <= 0,
              titleText: !rule ? whySelect : index <= 0 ? 'This rule is already first' : 'Try this rule earlier',
              onClick: () => { void store.moveRuleSelected(-1) }
            },
            {
              id: 'rule-down',
              labelText: 'Move Down',
              isDisabled: isBusy || !rule || index >= store.rules.length - 1,
              titleText: !rule
                ? whySelect
                : index >= store.rules.length - 1 ? 'This rule is already last' : 'Try this rule later',
              onClick: () => { void store.moveRuleSelected(1) }
            },
            {
              id: 'rule-delete',
              labelText: 'Delete',
              className: 'control-bar-button-danger',
              isDisabled: isBusy || !rule,
              titleText: rule ? `Delete "${rule.name}" (asks first)` : whySelect,
              onClick: () => store.openConfirmDeleteRule()
            },
            {
              id: 'rule-restore-builtin',
              labelText: 'Restore Built-in Rules',
              isDisabled: isBusy || countAdded + countReset === 0,
              titleText: countAdded + countReset === 0
                ? 'Every built-in rule is present and as shipped'
                : 'Bring back deleted built-in rules and reset changed ones; your own rules stay (asks first)',
              onClick: () => store.openConfirmRestoreBuiltin()
            }
          ]
        }}
      />

      <div className={`tab-search-message tab-search-message-${store.messageStatus}`}>
        {store.messageText || (
          `${countText(store.rules.length, 'rule')}, ${countEnabled} on. ` +
          (store.matchMode === 'rules'
            ? 'Tried from the top: the first rule whose pattern matches gives the key. Same key = duplicates.'
            : `Not in use now (Same: ${matchModeLabelText(store.matchMode)}). Choose Same: Key Rules to use them.`)
        )}
      </div>

      <div className="duplicate-rule-list" ref={listRef}>
        {!store.isRulesLoaded ? (
          <div className="tab-search-results-loading" style={{ height: listHeightPx }}>
            <SpinningCircle width={20} height={20} />
          </div>
        ) : (
          <FolderView
            data={{
              columns: {
                isEnabled: { data: 'On', align: 'center' as const },
                name: { data: 'Name', align: 'left' as const },
                urlPattern: { data: 'When the URL matches', align: 'left' as const },
                keyTemplate: { data: 'Key', align: 'left' as const }
              },
              colsOrder: ['isEnabled', 'name', 'urlPattern', 'keyTemplate'],
              rows,
              rowIdsSelected: store.ruleIdSelected ? [store.ruleIdSelected] : [],
              viewCurrent: 'list',
              statusBar: { itemCount: rows.length, messageState: null }
            }}
            config={{
              bodyHeight: listHeightPx,
              colSizeById: {
                isEnabled: { width: 30, minWidth: 30, resizable: false },
                name: { width: 175, minWidth: 80, resizable: true },
                urlPattern: { width: 205, minWidth: 100, resizable: true },
                keyTemplate: { width: 140, minWidth: 80, resizable: true }
              },
              colWidthById: store.ruleColWidthById,
              isLastColFilled: true,
              isListOnly: true,
              isStatusBarVisible: false,
              isLocked: isBusy,
              isRowReorderAllowed: false,
              selectionMode: 'single',
              compBodyByColId: (colId: string) => {
                if (colId === 'isEnabled') return RuleEnabledCell
                if (colId === 'name') return RuleNameCell
                return RuleTextCell
              }
            }}
            onEvent={(eventType, eventData) => {
              if (eventType === 'rowInteraction' && eventData.type === 'click') {
                store.setRuleIdSelected(String(eventData.rowId))
              }
              if (eventType === 'rowIdsSelectedChange') {
                const rowIds = (eventData.rowIdsSelected as string[] | undefined) ?? []
                if (rowIds.length === 0) store.setRuleIdSelected(null)
              }
              if (eventType === 'rowDoubleClick' && !isBusy) {
                void store.openRuleEditor(String(eventData.rowId))
              }
              if (eventType === 'ruleEnabledToggleAttempt' && !isBusy) {
                void store.toggleRuleEnabled(String(eventData.ruleId))
              }
              if (eventType === 'colResize') {
                store.setRuleColWidthById(eventData.colWidthByIdNext as Record<string, number>)
              }
              return { code: 0 }
            }}
          />
        )}
      </div>

      {store.ruleEditor ? (
        <DuplicateRuleEditor store={store} key={store.ruleEditorOpenCount} />
      ) : null}
      <DuplicateConfirmPanel store={store} />
    </div>
  )
})

function RuleEnabledCell({
  data,
  onEvent
}: {
  data?: { ruleId: string, isEnabled: boolean, isLocked: boolean }
  onEvent?: (eventType: string, eventData: Record<string, unknown>) => unknown
}) {
  if (!data) return null
  return (
    <span
      className={`duplicate-rule-check ${data.isLocked ? 'duplicate-rule-check-locked' : ''}`}
      title={data.isEnabled ? 'On: click to switch this rule off' : 'Off: click to switch this rule on'}
      onClick={(event) => {
        event.stopPropagation()
        if (!data.isLocked) onEvent?.('ruleEnabledToggleAttempt', { ruleId: data.ruleId })
      }}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <span className={`tab-bring-check ${data.isEnabled ? 'tab-bring-check-checked' : ''}`}>
        {data.isEnabled ? (
          <svg viewBox="0 0 10 10" aria-hidden="true">
            <path
              d="M1.5 5.5L4 8L8.5 2.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ) : null}
      </span>
    </span>
  )
}

function RuleNameCell({ data }: { data?: { name: string, markText: string } }) {
  if (!data) return null
  return (
    <span className="duplicate-rule-name" title={data.name}>
      <span className="duplicate-rule-text">{data.name}</span>
      {data.markText ? <span className="duplicate-rule-mark">{data.markText}</span> : null}
    </span>
  )
}

function RuleTextCell({ data }: { data?: { text: string, isMuted: boolean } }) {
  if (!data) return null
  return (
    <span
      className={`duplicate-rule-text ${data.isMuted ? 'duplicate-rule-text-muted' : ''}`}
      title={data.text}
    >
      {data.text}
    </span>
  )
}

function matchModeLabelText(matchMode: DuplicateMatchMode) {
  return duplicateMatchModeList.find((item) => item.value === matchMode)?.labelText ?? ''
}
