import { useEffect, useRef, useState, type RefObject } from 'react'

// A list panel that fills the fixed popup height (refer to
// /doc/popup_size.md): first fill down to the popup bottom, then shave off
// exactly the overflow the scrolling ancestor still reports. The same
// approach as the Restore tab, measured when the panel is enabled. Used by
// the 'All Windows' and 'Selected Tabs' modes of the Search tab and by the
// Duplicates tab.
export function useResultsHeightFit(
  resultsRef: RefObject<HTMLDivElement>,
  isEnabled: boolean
) {
  const [heightPx, setHeightPx] = useState<number | null>(null)
  const isOverflowCheckedRef = useRef(false)
  useEffect(() => {
    if (!isEnabled) {
      setHeightPx(null)
      isOverflowCheckedRef.current = false
      return
    }
    const resultsEl = resultsRef.current
    if (!resultsEl) return
    const scrollerEl = resultsEl.closest('.popup-config-panel') as HTMLElement | null
    if (heightPx === null) {
      if (scrollerEl) scrollerEl.scrollTop = 0
      const top = resultsEl.getBoundingClientRect().top
      setHeightPx(Math.max(200, Math.floor(document.documentElement.clientHeight - top)))
      return
    }
    if (isOverflowCheckedRef.current || !scrollerEl) return
    isOverflowCheckedRef.current = true
    const overflow = scrollerEl.scrollHeight - scrollerEl.clientHeight
    if (overflow > 0) {
      setHeightPx((heightCurrent) => Math.max(200, (heightCurrent ?? 260) - overflow))
    }
  }, [isEnabled, heightPx, resultsRef])
  return heightPx
}
