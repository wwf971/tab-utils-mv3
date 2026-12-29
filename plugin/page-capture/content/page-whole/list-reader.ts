// Reads a list that draws only the part of itself on the screen, whole: it is scrolled from its
// start to its end as a reader would, each part is copied while it is there, and at the end the
// whole list, made of the copies, stands in the place of the part.
//
//   which element is the list    the one that loses the most when the box is scrolled from one end
//                                to the other
//   which part is which          by an attribute that names it (data-turn-key, data-index,
//                                aria-posinset), else by the element itself: the list is read in
//                                one direction, so a part comes once
//   when a part is whole         when it holds the same for a moment: parts are drawn a little
//                                after they are put in, some in a closed shadow root
//
// The list of the page is not touched beyond being hidden: the whole list is another element
// beside it. A script of the page that goes on drawing its own list draws the hidden one.

import { PageCopier, shadowRootOf } from './page-copy'
import { isMedia, isSkipped, isTextIn, type ScrollBox } from './scroll-box'

// the part of the seen height one step goes on by: what was at the end is still there
const stepRatio = 0.75
const pollMs = 50
// a part that holds the same this long is drawn
const steadyMs = 100
const drawWaitMaxMs = 3000
const olderWaitMs = 900
const timeMaxMs = 3 * 60 * 1000
// the class of what SingleFile puts into a page for itself, and leaves out of the file
const classLeftOut = 'single-file-ui-element'

const keyAttributePattern = /^(data-(.*-)?(key|index|idx|id)|aria-posinset|aria-rowindex|id)$/
// an id a script made up as it drew the element: another one the next time
const idMadeUpPattern = /radix|:r|_r_|react-aria|headlessui/i

interface Part {
  copy: Element
  sign: string
  top: number
  bottom: number
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const frame = () => new Promise<void>((resolve) => {
  const timeoutId = setTimeout(resolve, 120)
  requestAnimationFrame(() => {
    clearTimeout(timeoutId)
    resolve()
  })
})

// what an element holds, its shadow roots with it: how much text, how many elements, any picture
function holdingOf(top: Element | ShadowRoot): { text: number, element: number, media: number } {
  const held = { text: 0, element: 0, media: 0 }
  const add = (root: Element | ShadowRoot) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) => (
      node.nodeType === Node.ELEMENT_NODE && isSkipped(node as Element) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
    ))
    let node: Node | null = root
    while (node) {
      if (node.nodeType === Node.TEXT_NODE) held.text += node.nodeValue?.trim().length ?? 0
      else if (node.nodeType === Node.ELEMENT_NODE) {
        held.element += 1
        if (isMedia(node as Element)) held.media += 1
        const shadow = shadowRootOf(node as Element)
        if (shadow) add(shadow)
      }
      node = walker.nextNode()
    }
  }
  add(top)
  return held
}

export class ListReader {
  box: ScrollBox
  onProgress: (text: string) => void
  isGone: () => boolean
  copier = new PageCopier()
  list: HTMLElement | null = null
  keyAttribute: { name: string, depth: number } | null = null
  keyByElement = new WeakMap<Element, { key: string, name: string, text: number, top: number }>()
  keyCountMade = 0
  partByKey = new Map<string, Part>()
  // the keys of the parts, in the order of the list
  order: string[] = []
  isHoleLeft = false
  isCut = false
  timeEnd = Date.now() + timeMaxMs
  // where the reader was
  startTop = 0
  isStartAtEnd = false
  startChain: Array<{ element: Element, offset: number }> = []
  whole: Element | null = null
  heldStyleList: Array<{ element: HTMLElement, name: string, value: string, before: string, priority: string }> = []
  holdObserver: MutationObserver | null = null

  constructor(box: ScrollBox, onProgress: (text: string) => void, isGone: () => boolean) {
    this.box = box
    this.onProgress = onProgress
    this.isGone = isGone
  }

  // reads the list to its end. false: the page has none (it draws late, but takes nothing away),
  // and it was scrolled through all the same
  async read() {
    this.startNote()
    this.onProgress('Going to the start of the page')
    await this.startGo()
    await this.listFind()
    await this.startGo()
    await this.throughGo()
    if (this.isGone()) return false
    this.box.scrollTo(0)
    await this.steadyWait()
    return this.list !== null && this.order.length > 0
  }

  startNote() {
    this.startTop = this.box.top
    this.isStartAtEnd = this.box.isAtEnd
    const viewTop = this.box.viewTop
    const x = this.box.isDocument ? globalThis.innerWidth / 2 : this.box.element.getBoundingClientRect().left + this.box.element.clientWidth / 2
    let element = document.elementFromPoint(x, viewTop + this.box.viewHeight / 2)
    while (element && element !== this.box.element) {
      this.startChain.push({ element, offset: element.getBoundingClientRect().top - viewTop })
      element = element.parentElement
    }
  }

  // the start of the list. a list may ask its site for what is older once its start is near: it is
  // the start when nothing more came for a while
  async startGo() {
    let height = -1
    let timeSame = Date.now()
    while (!this.isGone() && Date.now() < this.timeEnd) {
      if (this.box.top > 1 || this.box.height !== height) {
        height = this.box.height
        timeSame = Date.now()
        this.box.scrollTo(0)
      }
      await frame()
      await sleep(pollMs)
      if (Date.now() - timeSame > olderWaitMs) break
    }
    await this.steadyWait()
  }

  // the element that loses the most of what it holds when the box goes from its start to its end
  async listFind() {
    const heightByElement = new Map<Element, { parent: Element, height: number }>()
    const walker = document.createTreeWalker(this.box.element, NodeFilter.SHOW_ELEMENT)
    while (walker.nextNode()) {
      const element = walker.currentNode as Element
      const height = element.getBoundingClientRect().height
      if (height >= 8 && element.parentElement) heightByElement.set(element, { parent: element.parentElement, height })
    }
    this.box.scrollTo(this.box.height)
    await frame()
    await this.steadyWait()
    const lostByParent = new Map<Element, number>()
    for (const [element, { parent, height }] of heightByElement) {
      // the top of what was taken away: its parent is still there
      if (element.isConnected || !parent.isConnected) continue
      lostByParent.set(parent, (lostByParent.get(parent) ?? 0) + height)
    }
    const found = [...lostByParent].sort((one, other) => other[1] - one[1])[0]
    // a button that goes when the page is scrolled is no list
    if (found && found[1] >= Math.min(200, this.box.viewHeight / 4) && found[0] instanceof HTMLElement) this.list = found[0]
  }

  // from the start to the end, a step at a time
  async throughGo() {
    let topMax = -1
    let countStill = 0
    let countHole = 0
    let endHeight = -1
    while (!this.isGone()) {
      const isDrawn = await this.steadyWait()
      const isJoined = this.gather()
      if (!isJoined && countHole < 3) {
        // the page went on by more than was asked: back to the last part known, in smaller steps
        countHole += 1
        this.wheelSay(-1)
        this.box.scrollTo(this.bottomKnown - this.box.viewHeight * 0.6)
        continue
      }
      if (!isJoined || !isDrawn) this.isHoleLeft = true
      if (isJoined) countHole = 0
      const percent = Math.min(100, Math.round((this.box.top + this.box.viewHeight) / Math.max(1, this.box.height) * 100))
      this.onProgress(`Reading the page to its end: ${percent}%${this.order.length ? `, ${this.order.length} parts` : ''}`)
      if (Date.now() > this.timeEnd) {
        this.isCut = !this.box.isAtEnd
        return
      }
      if (this.box.isAtEnd) {
        // the end, unless more comes once it is reached
        if (endHeight === this.box.height) return
        endHeight = this.box.height
        await sleep(400)
        continue
      }
      // a page that puts the reader back where they were is not fought for ever
      countStill = this.box.top > topMax + 1 ? 0 : countStill + 1
      topMax = Math.max(topMax, this.box.top)
      if (countStill > 6) {
        this.isCut = true
        return
      }
      if (countStill > 1) this.wheelSay(1)
      this.box.scrollTo(this.box.top + this.box.viewHeight * stepRatio)
      await frame()
    }
  }

  // some pages follow only a reader's own scrolling: told as the wheel tells it
  wheelSay(direction: number) {
    this.box.element.dispatchEvent(new WheelEvent('wheel', { deltaY: direction * this.box.viewHeight * stepRatio, bubbles: true, cancelable: true }))
  }

  get bottomKnown() {
    const part = this.partByKey.get(this.order[this.order.length - 1])
    return part?.bottom ?? 0
  }

  // the parts there now. room kept by an empty element is no part
  get itemList() {
    if (!this.list) return []
    return [...this.list.children].filter((element) => (
      !isSkipped(element) && (element.childElementCount > 0 || isTextIn(element) || isMedia(element) || shadowRootOf(element) !== null)
    ))
  }

  // waits until what is on the screen is drawn and stays the same. false: it was not, in the time given
  async steadyWait() {
    await frame()
    await frame()
    const timeStart = Date.now()
    let sign = ''
    let timeSame = Date.now()
    for (;;) {
      const now = this.viewSign()
      if (now.sign !== sign) {
        sign = now.sign
        timeSame = Date.now()
      }
      const isSteady = Date.now() - timeSame >= steadyMs
      if (isSteady && now.isDrawn) return true
      // a page that never rests (a clock, a film) is taken as it is
      if (Date.now() - timeStart > drawWaitMaxMs || this.isGone()) return now.isDrawn
      await sleep(pollMs)
    }
  }

  viewSign() {
    const box = this.box
    if (!this.list) return { sign: `${box.height}:${box.element.getElementsByTagName('*').length}`, isDrawn: true }
    const viewTop = box.top
    const viewBottom = viewTop + box.viewHeight
    const listSpan = box.spanOf(this.list)
    let isDrawn = true
    const signList: string[] = [String(box.height)]
    const seenList: Array<{ top: number, bottom: number }> = []
    for (const item of this.itemList) {
      const span = box.spanOf(item)
      const held = holdingOf(item)
      signList.push(`${held.text}.${held.element}.${Math.round(span.top)}.${Math.round(span.bottom)}`)
      if (span.bottom <= viewTop || span.top >= viewBottom) continue
      seenList.push(span)
      if (span.bottom - span.top > 8 && held.text === 0 && held.media === 0) isDrawn = false
      if (item.matches('[aria-busy="true"]') || item.querySelector('[aria-busy="true"]')) isDrawn = false
    }
    // the part of the list on the screen is covered by its parts
    seenList.sort((one, other) => one.top - other.top)
    let bottom = Math.max(viewTop, listSpan.top)
    const bottomWanted = Math.min(viewBottom, listSpan.bottom)
    for (const span of seenList) {
      if (span.top - bottom > 100) isDrawn = false
      bottom = Math.max(bottom, span.bottom)
    }
    if (bottomWanted - bottom > 100 && !box.isAtEnd) isDrawn = false
    return { sign: signList.join(), isDrawn }
  }

  // ------------------------------------------------------------------ which part is which

  carrierOf(item: Element, depth: number) {
    let carrier: Element | null = item
    for (let at = 0; at < depth && carrier; at += 1) carrier = carrier.childElementCount === 1 ? carrier.firstElementChild : null
    return carrier
  }

  nameOf(item: Element) {
    if (!this.keyAttribute) return ''
    return this.carrierOf(item, this.keyAttribute.depth)?.getAttribute(this.keyAttribute.name) ?? ''
  }

  // an attribute every part has, each with a value of its own
  keyAttributeFind(itemList: Element[]) {
    const rankOf = (name: string) => (name === 'id' ? 3 : name.startsWith('aria-') ? 2 : /(key|index|idx)$/.test(name) ? 0 : 1)
    const foundList: Array<{ name: string, depth: number, rank: number }> = []
    for (let depth = 0; depth <= 3; depth += 1) {
      const carrierList = itemList.map((item) => this.carrierOf(item, depth))
      if (carrierList.some((carrier) => !carrier)) break
      for (const name of carrierList[0]!.getAttributeNames()) {
        if (!keyAttributePattern.test(name)) continue
        const valueList = carrierList.map((carrier) => carrier!.getAttribute(name) ?? '')
        if (valueList.some((value) => !value || (name === 'id' && idMadeUpPattern.test(value))) || new Set(valueList).size !== valueList.length) continue
        // one part alone proves nothing of an attribute whose name does not say it
        if (itemList.length > 1 || rankOf(name) === 0) foundList.push({ name, depth, rank: rankOf(name) })
      }
    }
    foundList.sort((one, other) => one.rank - other.rank || one.depth - other.depth)
    return foundList[0] ?? null
  }

  keyOf(item: Element, text: number, top: number) {
    const name = this.nameOf(item)
    const known = this.keyByElement.get(item)
    // an element used again for another part: it says another name, or holds another text elsewhere
    const isSame = known && known.name === name && (name !== '' || known.text === text || Math.abs(known.top - top) < 4)
    if (known && isSame) {
      known.text = text
      known.top = top
      return known.key
    }
    let key = name ? `name:${name}` : ''
    if (!key) {
      this.keyCountMade += 1
      key = `made:${this.keyCountMade}`
    }
    this.keyByElement.set(item, { key, name, text, top })
    return key
  }

  // copies of the parts there now, each put at its place in the order. false: none of them joins
  // what was read before, so something between was not seen
  gather() {
    const itemList = this.itemList
    if (itemList.length === 0) return true
    if (!this.keyAttribute) this.keyAttribute = this.keyAttributeFind(itemList)
    const seenList = itemList.map((item) => {
      const span = this.box.spanOf(item)
      const held = holdingOf(item)
      return { item, span, held, key: this.keyOf(item, held.text, span.top) }
    }).sort((one, other) => one.span.top - other.span.top)
    const isFirst = this.order.length === 0
    const indexKnown = seenList.findIndex((one) => this.partByKey.has(one.key))
    if (!isFirst && indexKnown < 0 && seenList[0].span.top - this.bottomKnown > 100) return false

    // those before the first one known go right before it; all go to the end when none is known
    let at = indexKnown < 0 ? this.order.length - 1 : this.order.indexOf(seenList[indexKnown].key) - 1
    for (const { item, span, held, key } of seenList) {
      const sign = `${held.text}.${held.element}.${held.media}.${Math.round(span.bottom - span.top)}`
      const known = this.partByKey.get(key)
      if (known) at = this.order.indexOf(key)
      else {
        at += 1
        this.order.splice(at, 0, key)
      }
      // copied again when it holds more than it did, never when the page has begun to empty it
      if (!known || (known.sign !== sign && held.text >= Number(known.sign.split('.')[0]))) {
        this.partByKey.set(key, { copy: this.copier.copyOf(item), sign, ...span })
      } else {
        known.top = span.top
        known.bottom = span.bottom
      }
    }
    return true
  }

  // ------------------------------------------------------------------ the whole list in its place

  async hold() {
    const list = this.list
    if (!list?.parentElement) return
    await this.copier.ready()
    const itemFirst = this.itemList[0]
    const isPlaced = Boolean(itemFirst) && ['absolute', 'fixed'].includes(getComputedStyle(itemFirst).position)
    const width = list.getBoundingClientRect().width
    const whole = this.copier.shellOf(list)
    whole.append(...this.order.map((key) => this.partByKey.get(key)!.copy))
    this.whole = whole

    // the list of the page: out of the way and out of the file, as large as it was, so the page
    // sees no change in it and draws nothing anew
    this.styleHold(list, { position: 'absolute', visibility: 'hidden', width: `${width}px`, 'pointer-events': 'none' })
    list.classList.add(classLeftOut)
    if (!isPlaced && whole instanceof HTMLElement) {
      // the whole list takes the room its parts take, not the room that was kept for them
      for (const name of ['padding-top', 'padding-bottom', 'height', 'min-height']) {
        if (whole.style.getPropertyValue(name)) whole.style.setProperty(name, name.startsWith('padding') ? '0' : 'auto', 'important')
      }
      for (let room: HTMLElement | null = list.parentElement; room && room !== this.box.element && room !== document.body; room = room.parentElement) {
        if (/px/.test(room.style.height)) this.styleHold(room, { height: 'auto' })
      }
    }
    list.after(whole)
    this.holdObserver = new MutationObserver(() => this.styleKeep())
    for (const element of new Set(this.heldStyleList.map((held) => held.element))) {
      this.holdObserver.observe(element, { attributes: true, attributeFilter: ['style', 'class'] })
    }
    await frame()
    await frame()
  }

  styleHold(element: HTMLElement, valueByName: Record<string, string>) {
    for (const [name, value] of Object.entries(valueByName)) {
      this.heldStyleList.push({ element, name, value, before: element.style.getPropertyValue(name), priority: element.style.getPropertyPriority(name) })
      element.style.setProperty(name, value, 'important')
    }
  }

  // a script of the page wrote its own values again: they are what is given back later
  styleKeep() {
    for (const held of this.heldStyleList) {
      const { element, name, value } = held
      if (element.style.getPropertyPriority(name) === 'important' && element.style.getPropertyValue(name) !== '') continue
      held.before = element.style.getPropertyValue(name)
      held.priority = element.style.getPropertyPriority(name)
      element.style.setProperty(name, value, 'important')
    }
    if (this.list && !this.list.classList.contains(classLeftOut)) this.list.classList.add(classLeftOut)
  }

  // the page as it was, the reader where they were
  async close() {
    this.holdObserver?.disconnect()
    this.holdObserver = null
    this.whole?.remove()
    this.whole = null
    for (const { element, name, before, priority } of this.heldStyleList) {
      if (before) element.style.setProperty(name, before, priority)
      else element.style.removeProperty(name)
    }
    this.heldStyleList = []
    if (this.list) {
      this.list.classList.remove(classLeftOut)
      if (this.list.getAttribute('class') === '') this.list.removeAttribute('class')
    }
    await this.startReturn()
  }

  // The reader put back where they were: at the end, or with the part that was in the middle of the
  // screen at its place there. A list may guess its heights anew as its parts are drawn again, so
  // it is done again until nothing moves.
  async startReturn() {
    this.box.scrollTo(this.isStartAtEnd ? this.box.height : this.startTopNow())
    let countStill = 0
    for (let count = 0; count < 30 && countStill < 4; count += 1) {
      await frame()
      await sleep(pollMs)
      const topBefore = this.box.top
      if (this.isStartAtEnd) this.box.scrollTo(this.box.height)
      else {
        const shift = this.startShiftNow()
        if (Math.abs(shift) > 1) this.box.scrollTo(topBefore + shift)
      }
      countStill = Math.abs(this.box.top - topBefore) > 1 ? 0 : countStill + 1
    }
  }

  // the part that was in the middle of the screen, by its name
  get startAnchor() {
    for (const { element, offset } of this.startChain) {
      const name = this.nameOf(element)
      if (name && this.partByKey.has(`name:${name}`)) return { name, offset }
    }
    return null
  }

  // it has another place now, when parts before it were given room or came from the site
  startTopNow() {
    const anchor = this.startAnchor
    return anchor ? this.partByKey.get(`name:${anchor.name}`)!.top - anchor.offset : this.startTop
  }

  // how far it is from where it stood on the screen
  startShiftNow() {
    const anchor = this.startAnchor
    const item = anchor ? this.itemList.find((one) => this.nameOf(one) === anchor.name) : null
    return anchor && item ? item.getBoundingClientRect().top - this.box.viewTop - anchor.offset : 0
  }

  get missingText() {
    if (this.isCut) return `The page goes on: only its first ${this.order.length} parts are in the file`
    if (this.isHoleLeft) return 'A part of the page was not drawn in time: it may be missing in the file'
    return ''
  }
}
