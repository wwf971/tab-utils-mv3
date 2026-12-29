// contentEditable search fields must stay single-line plain text.
// The snapshot detail bar uses the same helpers.

import { useLayoutEffect, type RefObject } from 'react'

// The field holds its own text (React does not write it), and is made anew each time its tab is
// shown: the text the store still searches by is put back in it, so the field never stands empty
// over results that are filtered.
export function useSearchFieldText(fieldRef: RefObject<HTMLDivElement>, text: string) {
  useLayoutEffect(() => {
    const field = fieldRef.current
    if (field && text && !field.textContent) field.textContent = text
    // once, when the field is made: from then on the field is where the text comes from
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fieldRef])
}

export {
  getSearchFieldText,
  handleSearchFieldKeyDown,
  handleSearchFieldPaste
} from '@wwf971/tab-manage-frontend-common'
