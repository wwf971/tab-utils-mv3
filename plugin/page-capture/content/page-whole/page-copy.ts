// A copy of an element of the page that stays as it is when the page takes the element away: with
// its shadow roots (the closed ones too), the sheets a script gave them, what is drawn on its
// canvases, what was typed in its fields, and its pictures that live only in the page (blob:).
//
// The copy is made in a document of its own, where nothing loads and no script answers it.

const inert = document.implementation.createHTMLDocument('')

interface DomScope {
  chrome?: { dom?: { openOrClosedShadowRoot?: (element: Element) => ShadowRoot | null } }
}

export function shadowRootOf(element: Element): ShadowRoot | null {
  // Firefox
  const own = (element as unknown as { openOrClosedShadowRoot?: ShadowRoot | null }).openOrClosedShadowRoot
  if (own !== undefined) return own
  try {
    return (globalThis as unknown as DomScope).chrome?.dom?.openOrClosedShadowRoot?.(element) ?? element.shadowRoot
  } catch {
    // an element that can have none (svg)
    return element.shadowRoot
  }
}

function sheetTextOf(root: ShadowRoot) {
  const textList: string[] = []
  try {
    for (const sheet of root.adoptedStyleSheets ?? []) {
      try {
        textList.push([...sheet.cssRules].map((rule) => rule.cssText).join('\n'))
      } catch {
        // a sheet of another site
      }
    }
  } catch {
    // a browser that does not show them to an extension
  }
  return textList.filter(Boolean).join('\n')
}

async function blobTextOf(url: string) {
  const blob = await (await fetch(url)).blob()
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

function fieldCarry(source: Element, copy: Element) {
  if (source instanceof HTMLTextAreaElement) copy.textContent = source.value
  if (source instanceof HTMLInputElement && !['file', 'password'].includes(source.type)) {
    copy.setAttribute('value', source.value)
    copy.toggleAttribute('checked', source.checked)
  }
}

function canvasCarry(source: HTMLCanvasElement, copy: HTMLCanvasElement) {
  try {
    copy.width = source.width
    copy.height = source.height
    copy.getContext('2d')?.drawImage(source, 0, 0)
  } catch {
    // an empty canvas has nothing to draw
  }
}

// An element a script of the page answers for (a defined custom element) would be made anew by that
// script when its copy comes into the page, and draw itself once more: a plain element stands in
// for it. One whose shadow root is closed keeps its name: the script finds a root there it cannot
// make again, and leaves it alone.
function isStandInNeeded(source: Element, root: ShadowRoot | null) {
  return source.localName.includes('-') && root?.mode !== 'closed' && source.matches(':defined')
}

function standInMake(source: Element, copy: Element) {
  const standIn = inert.createElement('div')
  for (const attribute of [...copy.attributes]) standIn.setAttribute(attribute.name, attribute.value)
  standIn.setAttribute('data-element', source.localName)
  const display = getComputedStyle(source).display
  if (display !== 'block') standIn.style.setProperty('display', display)
  standIn.append(...copy.childNodes)
  if (copy.parentNode) copy.replaceWith(standIn)
  return standIn
}

export class PageCopier {
  // pictures being read out of the page: the copies are whole once these are done
  pendingList: Array<Promise<void>> = []

  copyOf(source: Element): Element {
    return this.carry(source, inert.importNode(source, true))
  }

  // the element alone, nothing in it
  shellOf(source: Element): Element {
    const copy = inert.importNode(source, false)
    return isStandInNeeded(source, shadowRootOf(source)) ? standInMake(source, copy) : copy
  }

  // what a copy of the markup alone lacks, brought into it. the element answered stands for the copy
  carry(sourceTop: Element, copyTop: Element): Element {
    // both trees have one shape, so one order: listed before anything is put in or replaced
    const sourceList = [sourceTop, ...sourceTop.querySelectorAll('*')]
    const copyList = [copyTop, ...copyTop.querySelectorAll('*')]
    let answered = copyTop
    sourceList.forEach((source, index) => {
      let copy = copyList[index]
      if (!copy) return
      if (source instanceof HTMLCanvasElement) canvasCarry(source, copy as HTMLCanvasElement)
      else if (source instanceof HTMLImageElement) this.pictureCarry(source, copy)
      else fieldCarry(source, copy)
      const root = shadowRootOf(source)
      if (isStandInNeeded(source, root)) {
        copy = standInMake(source, copy)
        if (index === 0) answered = copy
      }
      if (root) this.shadowCarry(root, copy)
    })
    return answered
  }

  shadowCarry(root: ShadowRoot, copy: Element) {
    let rootCopy: ShadowRoot
    try {
      rootCopy = copy.attachShadow({ mode: root.mode, delegatesFocus: root.delegatesFocus })
    } catch {
      return
    }
    for (const node of root.childNodes) {
      const nodeCopy = inert.importNode(node, true)
      rootCopy.append(node instanceof Element ? this.carry(node, nodeCopy as Element) : nodeCopy)
    }
    const sheetText = sheetTextOf(root)
    if (sheetText) {
      const style = inert.createElement('style')
      style.textContent = sheetText
      rootCopy.append(style)
    }
  }

  pictureCarry(source: HTMLImageElement, copy: Element) {
    if (!source.src.startsWith('blob:')) return
    this.pendingList.push(blobTextOf(source.src).then((text) => {
      copy.setAttribute('src', text)
      copy.removeAttribute('srcset')
    }, () => undefined))
  }

  async ready() {
    await Promise.all(this.pendingList)
    this.pendingList = []
  }
}
