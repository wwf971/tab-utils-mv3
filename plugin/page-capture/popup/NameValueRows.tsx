import { useState } from 'react'
import { MetadataKeyValues } from '@wwf971/react-comp-misc'

// A list of names and values a reader edits (the fields and the headers of an endpoint, the
// options handed to the engine): edited by rows, a cell at a time, never typed as source. A row
// that cannot be kept (no name, a name taken) is refused with the reason, and the list stays as
// it was. It is the popup's key/value editor (MetadataKeyValues), as the cleaning policy uses it.

export interface NameValueRow {
  id: string
  name: string
  value: string
}

interface EditResult {
  code: number
  message: string
}

let rowIdLast = 0

export function rowIdMake() {
  rowIdLast += 1
  return `row-${Date.now().toString(36)}-${rowIdLast}`
}

export function rowsOf(list: Array<{ name: string, value: string }>): NameValueRow[] {
  return list.map((one) => ({ id: rowIdMake(), name: one.name, value: one.value }))
}

// a name no row has yet: "field", "field 2", ...
function nameNew(rows: NameValueRow[], nameBase: string) {
  const nameSet = new Set(rows.map((row) => row.name))
  if (!nameSet.has(nameBase)) return nameBase
  let count = 2
  while (nameSet.has(`${nameBase} ${count}`)) count += 1
  return `${nameBase} ${count}`
}

export function NameValueRows({
  rows,
  headerNameText,
  headerValueText,
  nameBase,
  isLocked = false,
  isNameUnique = false,
  nameColWidth = '130px',
  onChange
}: {
  rows: NameValueRow[]
  headerNameText: string
  headerValueText: string
  // what a new row is named until the reader names it
  nameBase: string
  isLocked?: boolean
  isNameUnique?: boolean
  nameColWidth?: string
  // the list as it would be: kept (code 0) or refused with why
  onChange: (rows: NameValueRow[]) => Promise<EditResult> | EditResult
}) {
  const [rowIdSelected, setRowIdSelected] = useState<string | null>(null)

  const insertAt = async (index: number) => {
    const row: NameValueRow = { id: rowIdMake(), name: nameNew(rows, nameBase), value: '' }
    const result = await onChange([...rows.slice(0, index), row, ...rows.slice(index)])
    if (result.code === 0) setRowIdSelected(row.id)
    return result
  }

  return (
    <MetadataKeyValues
      data={{
        headerKeyText: headerNameText,
        headerValueText,
        rows: rows.map((row) => ({ id: row.id, key: row.name, value: row.value })),
        selectedRowId: rowIdSelected
      }}
      config={{
        isLocked,
        isTitleVisible: false,
        isMessageVisible: false,
        isMoveVisible: false,
        labelTextByButtonId: { addAtEnd: 'Add' },
        keyColWidth: nameColWidth
      }}
      onEvent={(eventType: string, eventData: Record<string, unknown>) => {
        if (eventType === 'selectedRowIdChange') {
          setRowIdSelected((eventData.selectedRowId as string | null) ?? null)
          return undefined
        }
        const index = rows.findIndex((row) => row.id === (eventData.rowId ?? eventData.selectedRowId))
        if (eventType === 'cellUpdate') {
          if (index < 0) return { code: -1, message: 'The row is no more' }
          const text = String(eventData.nextValue ?? '')
          if (eventData.field === 'key') {
            const name = text.trim()
            if (!name) return { code: -1, message: 'A row has a name' }
            if (isNameUnique && rows.some((row, at) => at !== index && row.name === name)) {
              return { code: -1, message: `Another row is already named ${name}` }
            }
            return onChange(rows.map((row, at) => (at === index ? { ...row, name } : row)))
          }
          return onChange(rows.map((row, at) => (at === index ? { ...row, value: text } : row)))
        }
        if (eventType === 'addAtEnd') return insertAt(rows.length)
        if (eventType === 'addAbove') return index < 0 ? { code: -1, message: 'Select a row first' } : insertAt(index)
        if (eventType === 'addBelow') return index < 0 ? { code: -1, message: 'Select a row first' } : insertAt(index + 1)
        if (eventType === 'delete') {
          if (index < 0) return { code: -1, message: 'Select a row first' }
          setRowIdSelected(null)
          return onChange(rows.filter((_row, at) => at !== index))
        }
        return undefined
      }}
    />
  )
}
