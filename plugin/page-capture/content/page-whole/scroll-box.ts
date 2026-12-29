// The box of the page that scrolls, and whether what it scrolls through is all there.
//
// A page that draws only the part of a long list on the screen keeps the room of the rest: the box
// scrolls through a height most of which holds nothing. That blank is what is looked for, so an
// ordinary page is told apart without being scrolled.

import { shadowRootOf } from './page-copy'

const overflowScrollList = ['auto', 'scroll', 'overlay']
// a box smaller than a third of the window is a menu or a side list, not what the page is about
const boxRatioMin = 1 / 3
const mediaTagSet = new Set(['IMG', 'svg', 'CANVAS', 'VIDEO', 'IFRAME', 'INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'HR', 'OBJECT', 'EMBED', 'MATH', 'math'])
const tagSkippedSet = new Set(['STYLE', 'SCRIPT', 'TEMPLATE', 'NOSCRIPT', 'LINK', 'META'])
// what lists that draw a part of themselves call it (data-virtualized-turn, data-virtuoso-scroller)
const markPattern = /^data-.*(virtuali[sz]ed|virtuoso|virtual-(row|item|list|scroll))/

export class ScrollBox {
  element: HTMLElement
  isDocument: boolean

  constructor(element: HTMLElement, isDocument: boolean) {
    this.element = element
    this.isDocument = isDocument
  }

  get top() {
    return this.isDocument ? globalThis.scrollY : this.element.scrollTop
  }

  // how much of it is seen at once
  get viewHeight() {
    return this.isDocument ? globalThis.innerHeight : this.element.clientHeight
  }

  get height() {
    return this.element.scrollHeight
  }

  // where its seen part starts in the window
  get viewTop() {
    return this.isDocument ? 0 : this.element.getBoundingClientRect().top + this.element.clientTop
  }

  get isAtEnd() {
    return this.top + this.viewHeight >= this.height - 2
  }

  // at once, whatever the page says of smooth scrolling
  scrollTo(top: number) {
    const topMax = Math.max(0, this.height - this.viewHeight)
    const options: ScrollToOptions = { top: Math.min(Math.max(0, top), topMax), behavior: 'instant' }
    if (this.isDocument) globalThis.scrollTo(options)
    else this.element.scrollTo(options)
  }

  // the place of an element in what is scrolled through
  spanOf(element: Element) {
    const rect = element.getBoundingClientRect()
    const top = rect.top - this.viewTop + this.top
    return { top, bottom: top + rect.height }
  }
}

export function isTextIn(element: Element) {
  for (const node of element.childNodes) {
    if (node.nodeType === Node.TEXT_NODE && node.nodeValue?.trim()) return true
  }
  return false
}

export function isMedia(element: Element) {
  return mediaTagSet.has(element.tagName)
}

export function isSkipped(element: Element) {
  return tagSkippedSet.has(element.tagName)
}

function isScrolled(element: Element) {
  if (element.clientHeight === 0 || element.scrollHeight <= element.clientHeight + 2) return false
  return overflowScrollList.includes(getComputedStyle(element).overflowY)
}

// the boxes that scroll, the largest seen first
function boxListFind() {
  const heightMin = globalThis.innerHeight * boxRatioMin
  const widthMin = globalThis.innerWidth * boxRatioMin
  const boxList: ScrollBox[] = []
  const documentElement = (document.scrollingElement ?? document.documentElement) as HTMLElement
  if (documentElement.scrollHeight > globalThis.innerHeight + 2) boxList.push(new ScrollBox(documentElement, true))
  for (const element of document.body?.querySelectorAll('*') ?? []) {
    if (!(element instanceof HTMLElement) || element === documentElement) continue
    if (element.clientHeight < heightMin || element.clientWidth < widthMin) continue
    if (isScrolled(element)) boxList.push(new ScrollBox(element, false))
  }
  const areaOf = (box: ScrollBox) => (box.isDocument ? globalThis.innerWidth * globalThis.innerHeight : box.element.clientWidth * box.element.clientHeight)
  return boxList.sort((one, other) => areaOf(other) - areaOf(one))
}

// the longest stretch of the box that shows nothing, and whether its list says it draws a part
function blankOf(box: ScrollBox) {
  const spanList: Array<{ top: number, bottom: number }> = []
  let isMarked = false
  const walker = document.createTreeWalker(box.element, NodeFilter.SHOW_ELEMENT, (node) => {
    const element = node as Element
    if (isSkipped(element)) return NodeFilter.FILTER_REJECT
    if (!isMarked) isMarked = element.getAttributeNames().some((name) => markPattern.test(name))
    // a box in the box is what is seen of it, not all it scrolls through
    const isInnerBox = isScrolled(element)
    if (isInnerBox || isMedia(element) || isTextIn(element) || shadowRootOf(element)) {
      const rect = element.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        const top = rect.top - viewTop + boxTop
        spanList.push({ top, bottom: top + rect.height })
      }
    }
    return isInnerBox ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
  })
  const viewTop = box.viewTop
  const boxTop = box.top
  while (walker.nextNode()) { /* the filter above does the work */ }
  spanList.sort((one, other) => one.top - other.top)
  let blank = 0
  let bottom = 0
  for (const span of spanList) {
    blank = Math.max(blank, span.top - bottom)
    bottom = Math.max(bottom, span.bottom)
  }
  return { blank: Math.max(blank, box.height - bottom), isMarked }
}

// the box that scrolls through more than it holds; null when the page is all there
export function boxPartlyDrawnFind(): ScrollBox | null {
  for (const box of boxListFind()) {
    const { blank, isMarked } = blankOf(box)
    if (blank > (isMarked ? 100 : Math.max(300, box.viewHeight / 2))) return box
  }
  return null
}
