// A kept page as something that is READ: its elements and words a line each, numbered, so a part
// of it is named by a line and read without reading the whole. This is what a person, a recipe
// and an assistant all look at; nothing here knows what kind of page it is.
//
//   pageReadBuild(document)  -> read      the reading form of a document (a DOM Document: of a
//                                         browser, or of a library that reads html in node)
//   readInfo(read)                        how large it is
//   readLines(read, from, to)             lines as they are numbered
//   readWhole(read)                       every line, without its number
//   readOutline(read, { line, depth })    the shape under a line: the elements that carry a mark
//   readSearch(read, { query })           the lines that hold some words
//   readFind(read, { selector })          the elements a css selector names
//   readText(read, { line })              the words an element shows
//
// The reading form leaves out what is never read (styles, scripts, the inside of pictures), cuts a
// long attribute or text short and says how much it cut, and keeps every data-* attribute: those
// are the marks a page leaves on its own parts. What a page draws in a shadow root is read where it
// is seen (page-shadow.js): the document handed in is changed for it.

import { shadowFlatten } from './page-shadow.js'

const NODE_ELEMENT = 1
const NODE_TEXT = 3

// never part of the reading form
const TAG_SKIP = new Set(['script', 'style', 'noscript', 'link', 'meta', 'template', 'base'])
// one line, nothing of their inside
const TAG_LEAF = new Set(['svg', 'canvas', 'iframe', 'video', 'audio', 'object', 'embed', 'math'])
// attributes kept beside every data-* one
const ATTR_KEPT = new Set([
  'id', 'class', 'role', 'aria-label', 'href', 'src', 'alt', 'title', 'lang', 'dir', 'datetime', 'type', 'name',
  'contenteditable', 'open', 'hidden', 'colspan', 'rowspan', 'start'
])
// elements an outline lists even without a mark: the ones words are written with
const TAG_STRUCTURE = new Set([
  'main', 'article', 'section', 'nav', 'header', 'footer', 'aside', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'ul', 'ol', 'li',
  'pre', 'code', 'table', 'blockquote', 'img', 'time', 'a', 'hr', 'details', 'summary', 'figure', 'title', 'body'
])

const VALUE_CUT = 48
const CLASS_CUT = 64
const TEXT_CUT = 200
const DEPTH_INDENT_MAX = 24

export function tagOf(node) {
  return String(node.localName ?? node.tagName ?? '').toLowerCase()
}

export function classListOf(element) {
  return String(element.getAttribute?.('class') ?? '').split(/\s+/).filter(Boolean)
}

// what a page does not show: marked hidden by itself, or by the capture (SingleFile marks what was
// hidden with the class sf-hidden)
export function isHidden(element) {
  return element.hasAttribute?.('hidden') === true || classListOf(element).includes('sf-hidden')
}

function cut(text, size) {
  return text.length > size ? `${text.slice(0, size)}…(+${text.length - size})` : text
}

function sizeText(byteCount) {
  return byteCount < 1024 ? `${byteCount} B` : `${(byteCount / 1024).toFixed(1)} KiB`
}

function attributeText(name, value) {
  if (value === '' || value === null || value === undefined) return name
  let shown = String(value)
  // a picture written into its address: what it is and how large, not its bytes
  if (shown.startsWith('data:')) {
    const kind = shown.slice(5, shown.indexOf(';') > 0 ? shown.indexOf(';') : shown.indexOf(','))
    shown = `data:${kind}…(${sizeText(shown.length)})`
  } else {
    shown = cut(shown.replace(/\s+/g, ' '), name === 'class' ? CLASS_CUT : VALUE_CUT)
  }
  return /[\s"'=<>`]/.test(shown) ? `${name}="${shown.replace(/"/g, '&quot;')}"` : `${name}=${shown}`
}

// an element as its line says it: <tag mark=value ...>
export function elementHead(element) {
  const partList = [tagOf(element)]
  for (const attribute of Array.from(element.attributes ?? [])) {
    const name = String(attribute.name).toLowerCase()
    if (!name.startsWith('data-') && !ATTR_KEPT.has(name)) continue
    partList.push(attributeText(name, attribute.value))
  }
  return `<${partList.join(' ')}>`
}

// the words an element shows: what is hidden, and what is never read, left out. dropList: css
// selectors of parts that are no part of the words either. isSpaceKept: the words as they are
// written (line breaks and runs of spaces), else every run of white space is one space. isRaw:
// nothing taken off the ends either (code, where the space a line begins with means something)
export function elementText(element, option = {}) {
  const dropList = option.dropList ?? []
  const partList = []
  const walk = (node) => {
    if (node.nodeType === NODE_TEXT) {
      partList.push(node.nodeValue ?? node.textContent ?? '')
      return
    }
    if (node.nodeType !== NODE_ELEMENT) return
    const tag = tagOf(node)
    if (TAG_SKIP.has(tag) || TAG_LEAF.has(tag) || isHidden(node)) return
    if (dropList.some((selector) => matchesSafe(node, selector))) return
    if (tag === 'br') partList.push('\n')
    for (const child of Array.from(node.childNodes ?? [])) walk(child)
  }
  walk(element)
  const text = partList.join('')
  if (option.isRaw) return text
  return option.isSpaceKept ? text.replace(/^\s+|\s+$/g, '') : text.replace(/\s+/g, ' ').trim()
}

// the words an element shows, a piece a text of the page (in the order they stand): what a check
// compares word by word, where joining them would glue the end of one box to the start of the next
export function elementTextPartList(element, option = {}) {
  const dropList = option.dropList ?? []
  const partList = []
  const walk = (node) => {
    if (node.nodeType === NODE_TEXT) {
      const text = String(node.nodeValue ?? node.textContent ?? '')
      if (text.trim()) partList.push(text)
      return
    }
    if (node.nodeType !== NODE_ELEMENT) return
    const tag = tagOf(node)
    if (TAG_SKIP.has(tag) || TAG_LEAF.has(tag) || isHidden(node)) return
    if (dropList.some((selector) => matchesSafe(node, selector))) return
    for (const child of Array.from(node.childNodes ?? [])) walk(child)
  }
  walk(element)
  return partList
}

export function matchesSafe(element, selector) {
  try {
    return element.matches(selector)
  } catch {
    return false
  }
}

// the body of a document. A reader of html that is less forgiving than a browser can leave an
// empty body before the real one: the one that holds the most is the body
export function bodyOf(document) {
  let best = document.body ?? null
  try {
    for (const one of Array.from(document.querySelectorAll('body'))) {
      if (!best || (one.childNodes?.length ?? 0) > (best.childNodes?.length ?? 0)) best = one
    }
  } catch {
    // a document without selectors: the body it names
  }
  return best ?? document.documentElement ?? null
}

export function pageReadBuild(document) {
  const shadowCount = shadowFlatten(document)
  const lineList = []
  const lineByNode = new Map()
  const orderByNode = new Map()
  let elementCount = 0
  const walk = (node, depth) => {
    if (node.nodeType === NODE_TEXT) {
      const whole = String(node.nodeValue ?? node.textContent ?? '')
      const text = whole.replace(/\s+/g, ' ').trim()
      if (!text) return
      lineList.push({ number: lineList.length + 1, depth, kind: 'text', node, text })
      return
    }
    if (node.nodeType !== NODE_ELEMENT) return
    const tag = tagOf(node)
    if (TAG_SKIP.has(tag)) return
    elementCount += 1
    orderByNode.set(node, orderByNode.size)
    const line = { number: lineList.length + 1, depth, kind: 'element', node, text: elementHead(node) }
    lineList.push(line)
    lineByNode.set(node, line.number)
    if (TAG_LEAF.has(tag)) return
    for (const child of Array.from(node.childNodes ?? [])) walk(child, depth + 1)
  }
  const root = document.documentElement ?? document
  walk(root, 0)
  return { document, lineList, lineByNode, orderByNode, elementCount, shadowCount }
}

// a line without its number
function lineBare(line) {
  return `${'  '.repeat(Math.min(line.depth, DEPTH_INDENT_MAX))}${line.kind === 'text' ? JSON.stringify(cut(line.text, TEXT_CUT)) : line.text}`
}

function lineShow(line) {
  return `${String(line.number).padStart(5)}  ${lineBare(line)}`
}

// every line, one a line of the text and without its number: for a view that numbers lines itself
export function readWhole(read) {
  return read.lineList.map(lineBare).join('\n')
}

export function readInfo(read) {
  const title = read.document.querySelector?.('title')?.textContent?.trim() ?? ''
  const body = bodyOf(read.document)
  return {
    title,
    lineCount: read.lineList.length,
    elementCount: read.elementCount,
    shadowCount: read.shadowCount ?? 0,
    textCharCount: body ? elementText(body).length : 0
  }
}

// the lines from..to as they are numbered (both included)
export function readLines(read, from, to) {
  const start = Math.max(1, Math.floor(Number(from) || 1))
  const end = Math.min(read.lineList.length, Math.floor(Number(to) || start + 79))
  if (start > read.lineList.length) return { code: -3, message: `The page has ${read.lineList.length} lines` }
  return { code: 0, data: { from: start, to: end, lineCount: read.lineList.length, text: read.lineList.slice(start - 1, end).map(lineShow).join('\n') } }
}

export function elementAtLine(read, lineNumber) {
  const line = read.lineList[Math.floor(Number(lineNumber)) - 1]
  if (!line) return null
  return line.kind === 'element' ? line.node : line.node.parentNode
}

function elementChildList(element) {
  return Array.from(element.childNodes ?? []).filter((node) => node.nodeType === NODE_ELEMENT && !TAG_SKIP.has(tagOf(node)))
}

function isMarked(element) {
  if (TAG_STRUCTURE.has(tagOf(element)) || element.hasAttribute?.('id')) return true
  return Array.from(element.attributes ?? []).some((attribute) => String(attribute.name).startsWith('data-'))
}

// two elements of one shape: the same tag carrying the same marks (whatever their values)
function shapeKey(element) {
  const nameList = Array.from(element.attributes ?? []).map((attribute) => String(attribute.name)).filter((name) => name.startsWith('data-') || name === 'role').sort()
  return `${tagOf(element)}|${nameList.join(',')}`
}

// The shape under a line (the whole page when none is named): the elements that carry a mark or
// write words, down to so many levels of them, each with how many characters of words it shows.
// Elements of one shape that come back among the parts of one element are said once, with the
// lines of the others.
export function readOutline(read, option = {}) {
  const depthMax = Math.max(1, Math.min(Number(option.depth) || 4, 12))
  const limit = Math.max(10, Math.min(Number(option.limit) || 150, 400))
  const root = option.line ? elementAtLine(read, option.line) : bodyOf(read.document)
  if (!root) return { code: -3, message: `No element stands at line ${option.line}` }
  const out = []
  let isCut = false
  const say = (element, level) => {
    const lineNumber = read.lineByNode.get(element)
    out.push(`${String(lineNumber).padStart(5)}  ${'  '.repeat(level)}${elementHead(element)} · ${elementText(element).length} chars, ${elementChildList(element).length} inside`)
  }
  const walk = (element, level) => {
    if (out.length >= limit) {
      isCut = true
      return
    }
    // what carries no mark is passed through: its marked parts stand at its own level
    const markedList = []
    const gather = (node) => {
      for (const child of elementChildList(node)) {
        if (TAG_LEAF.has(tagOf(child))) continue
        if (isMarked(child)) markedList.push(child)
        else gather(child)
      }
    }
    gather(element)
    // a shape that comes back three times or more (the turns of a chat, the rows of a list) is
    // shown once, with the lines of the others
    const listByShape = new Map()
    for (const one of markedList) {
      const key = shapeKey(one)
      if (!listByShape.has(key)) listByShape.set(key, [])
      listByShape.get(key).push(one)
    }
    for (const one of markedList) {
      const sameList = listByShape.get(shapeKey(one))
      const isFolded = sameList.length >= 3
      if (isFolded && sameList[0] !== one) continue
      if (out.length >= limit) {
        isCut = true
        return
      }
      say(one, level)
      if (level + 1 < depthMax) walk(one, level + 1)
      if (isFolded) {
        const restList = sameList.slice(1).map((other) => read.lineByNode.get(other))
        out.push(`${' '.repeat(7)}${'  '.repeat(level)}… ${restList.length} more of this shape, at lines ${restList.slice(0, 12).join(', ')}${restList.length > 12 ? ', …' : ''}`)
      }
    }
  }
  say(root, 0)
  walk(root, 1)
  return { code: 0, data: { text: out.join('\n'), isCut, lineCount: read.lineList.length } }
}

// The lines that hold some words (or fit a pattern), each with what stands around the find.
// where: 'text' (the words of the page), 'element' (the marks), 'all'
export function readSearch(read, option = {}) {
  const query = String(option.query ?? '')
  if (!query) return { code: -1, message: 'Say what to look for' }
  const limit = Math.max(1, Math.min(Number(option.limit) || 30, 200))
  const where = option.where === 'text' || option.where === 'element' ? option.where : 'all'
  let test
  if (option.isPattern) {
    let pattern
    try {
      pattern = new RegExp(query, 'i')
    } catch (error) {
      return { code: -1, message: `The pattern does not read: ${error.message}` }
    }
    test = (text) => {
      const found = pattern.exec(text)
      return found ? [found.index, found[0].length] : null
    }
  } else {
    const needle = query.toLocaleLowerCase()
    test = (text) => {
      const at = text.toLocaleLowerCase().indexOf(needle)
      return at < 0 ? null : [at, needle.length]
    }
  }
  const foundList = []
  let total = 0
  for (const line of read.lineList) {
    if (where !== 'all' && line.kind !== where) continue
    const found = test(line.text)
    if (!found) continue
    total += 1
    if (foundList.length >= limit) continue
    const [at, length] = found
    const start = Math.max(0, at - 60)
    const end = Math.min(line.text.length, at + length + 60)
    foundList.push({ line: line.number, kind: line.kind, near: `${start > 0 ? '…' : ''}${line.text.slice(start, end)}${end < line.text.length ? '…' : ''}` })
  }
  return { code: 0, data: { total, foundList } }
}

// the elements of the page in the order they stand in it
export function elementListSorted(read, elementList) {
  return [...elementList].sort((one, other) => (read.orderByNode.get(one) ?? 0) - (read.orderByNode.get(other) ?? 0))
}

export function selectAll(read, selector, root = null) {
  try {
    return { code: 0, elementList: elementListSorted(read, Array.from((root ?? read.document).querySelectorAll(selector))) }
  } catch (error) {
    return { code: -1, message: `The selector ${JSON.stringify(selector)} does not read: ${error.message}`, elementList: [] }
  }
}

// The elements a css selector names: how many, and for the first of them where each stands, what
// it is, and how its words begin.
export function readFind(read, option = {}) {
  const selector = String(option.selector ?? '').trim()
  if (!selector) return { code: -1, message: 'Give a css selector' }
  const limit = Math.max(1, Math.min(Number(option.limit) || 20, 100))
  const root = option.line ? elementAtLine(read, option.line) : null
  if (option.line && !root) return { code: -3, message: `No element stands at line ${option.line}` }
  const found = selectAll(read, selector, root)
  if (found.code !== 0) return { code: found.code, message: found.message }
  return {
    code: 0,
    data: {
      total: found.elementList.length,
      foundList: found.elementList.slice(0, limit).map((element) => {
        const text = elementText(element)
        return { line: read.lineByNode.get(element) ?? 0, element: elementHead(element), charCount: text.length, begins: cut(text, 80) }
      })
    }
  }
}

// The words the element at a line shows, up to so many characters (from an offset, to read on).
export function readText(read, option = {}) {
  const element = elementAtLine(read, option.line)
  if (!element) return { code: -3, message: `No element stands at line ${option.line}` }
  const max = Math.max(50, Math.min(Number(option.max) || 2000, 20000))
  const offset = Math.max(0, Math.floor(Number(option.offset) || 0))
  const text = elementText(element, { isSpaceKept: option.isSpaceKept === true })
  return { code: 0, data: { line: read.lineByNode.get(element) ?? 0, element: elementHead(element), charCount: text.length, offset, text: text.slice(offset, offset + max), isCut: offset + max < text.length } }
}
