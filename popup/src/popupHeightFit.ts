import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'

// The boxes above an element that scroll up and down, nearest first. In the popup that is the
// content area of the config panel: the frame around it never scrolls (refer to
// /doc/popup_size.md).
export function scrollerListOf(el: HTMLElement): HTMLElement[] {
  const scrollerList: HTMLElement[] = []
  for (let one = el.parentElement; one; one = one.parentElement) {
    const overflowY = getComputedStyle(one).overflowY
    if (overflowY === 'auto' || overflowY === 'scroll') scrollerList.push(one)
  }
  return scrollerList
}

// How far the content around an element runs past the box that scrolls it: 0 when everything fits.
export function scrollerOverflowOf(el: HTMLElement): number {
  for (const scroller of scrollerListOf(el)) {
    const overflow = scroller.scrollHeight - scroller.clientHeight
    if (overflow > 0) return overflow
  }
  return 0
}

// The height down to the bottom of the window, from the top of an element as it stands with every
// box above it scrolled to its start. The first of the two steps of a fit: the second takes off
// what the scrolling box still reports as too much (scrollerOverflowOf).
export function heightToWindowBottom(el: HTMLElement, heightMin: number): number {
  for (const scroller of scrollerListOf(el)) scroller.scrollTop = 0
  return Math.max(heightMin, Math.floor(document.documentElement.clientHeight - el.getBoundingClientRect().top))
}

// A list panel that fills the fixed popup height (refer to /doc/popup_size.md): first down to the
// bottom of the window, then less exactly what the scrolling box still reports as too much (what
// stands under the list, the head and the status line of the list itself, the padding of the box).
// Measured when the panel is enabled, again when what stands around the list changes (aroundKey: a
// line over it or a button under it that comes and goes), and when the window changes its size (the
// page in a tab of its own). Both steps run before the browser paints, so no in-between height is
// seen. Used by the lists of the Search, Duplicates, Remote and Bookmarks tabs.
export function useResultsHeightFit(
  resultsRef: RefObject<HTMLDivElement>,
  isEnabled: boolean,
  aroundKey = ''
) {
  const [heightPx, setHeightPx] = useState<number | null>(null)
  const isOverflowCheckedRef = useRef(false)
  const aroundKeyRef = useRef(aroundKey)
  useLayoutEffect(() => {
    if (!isEnabled) {
      setHeightPx(null)
      isOverflowCheckedRef.current = false
      return
    }
    const resultsEl = resultsRef.current
    if (!resultsEl) return
    if (aroundKeyRef.current !== aroundKey) {
      aroundKeyRef.current = aroundKey
      if (heightPx !== null) {
        setHeightPx(null)
        return
      }
    }
    if (heightPx === null) {
      isOverflowCheckedRef.current = false
      setHeightPx(heightToWindowBottom(resultsEl, 200))
      return
    }
    if (isOverflowCheckedRef.current) return
    isOverflowCheckedRef.current = true
    const overflow = scrollerOverflowOf(resultsEl)
    if (overflow > 0) {
      setHeightPx((heightCurrent) => Math.max(200, (heightCurrent ?? 260) - overflow))
    }
  }, [isEnabled, heightPx, resultsRef, aroundKey])
  useEffect(() => {
    if (!isEnabled) return undefined
    let frame = 0
    const measureAgain = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => setHeightPx(null))
    }
    window.addEventListener('resize', measureAgain)
    return () => {
      window.removeEventListener('resize', measureAgain)
      cancelAnimationFrame(frame)
    }
  }, [isEnabled])
  return heightPx
}
