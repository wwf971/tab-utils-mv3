// The part of a page that holds a text, written as markdown: paragraphs, headings, lists, quotes,
// code, tables, links, pictures, emphasis. What a page draws in a way of its own (a code block
// with its own buttons, a formula) is said by BLOCK RULES handed in, which are data:
//
//   { select, as: 'code',   language: Pick, text: Pick }    a fenced code block
//   { select, as: 'codeInline', text: Pick }                code inside a line
//   { select, as: 'math',   text: Pick, isInline }          $…$ or $$…$$
//   { select, as: 'unwrap' }                                what it holds, as if it were not there
//   { select, as: 'quote' }                                 a quote
//   { select, as: 'strong' | 'emphasis' | 'strike' }        words of a line made bold, italic, struck out
//   { select, as: 'divider' }                               a line across the text
//
// A Pick says where a value is read, seen from the element: { select?, closest?, attr?, join? }
// (pickRead below). dropList: selectors of parts that are no part of the text (buttons, labels):
// the one way to leave something out.

import { elementText, isHidden, matchesSafe, tagOf } from './page-read.js'

const NODE_ELEMENT = 1
const NODE_TEXT = 3

const TAG_SKIP = new Set(['script', 'style', 'noscript', 'link', 'meta', 'template', 'svg', 'canvas', 'button', 'input', 'select', 'textarea', 'iframe', 'video', 'audio'])
// the rules that make words of a line stand out, and the mark of markdown each is written with
const MARK_BY_RULE = { strong: '**', emphasis: '*', strike: '~~' }
const TAG_BLOCK = new Set([
  'p', 'div', 'section', 'article', 'main', 'header', 'footer', 'aside', 'nav', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'pre',
  'blockquote', 'table', 'thead', 'tbody', 'tr', 'hr', 'figure', 'figcaption', 'details', 'summary', 'dl', 'dt', 'dd', 'form'
])

// A value read from an element: of the element itself, of one it holds (select), or of one it is
// held by (closest); an attribute of it (attr), or its words. join: the words of EVERY element
// select names, joined by it (the lines of a code block drawn a line an element).
export function pickRead(element, pick, option = {}) {
  if (!pick || typeof pick !== 'object') return ''
  if (typeof pick.value === 'string') return pick.value
  let from = element
  try {
    if (pick.closest) from = from?.closest(pick.closest) ?? null
    if (from && pick.select && typeof pick.join === 'string' && !pick.attr) {
      return Array.from(from.querySelectorAll(pick.select)).map((one) => elementText(one, { dropList: option.dropList, isRaw: true }).replace(/\n+$/, '')).join(pick.join)
    }
    if (from && pick.select) from = from.matches(pick.select) ? from : from.querySelector(pick.select)
  } catch {
    return ''
  }
  if (!from) return ''
  if (pick.attr) return String(from.getAttribute(pick.attr) ?? '')
  return elementText(from, { dropList: option.dropList, isSpaceKept: pick.isSpaceKept === true, isRaw: option.isRaw === true })
}

// code as it is written: the empty lines around it taken off, the space its lines begin with kept
function codeTidy(text) {
  return String(text).replace(/\r\n?/g, '\n').replace(/^(?:[ \t]*\n)+/, '').replace(/\s+$/, '')
}

function codeOf(element, rule, state) {
  const picked = rule?.text ? codeTidy(pickRead(element, rule.text, { dropList: state.dropList, isRaw: true })) : ''
  return picked || codeTidy(elementText(element, { dropList: state.dropList, isRaw: true }))
}

function fenceOf(text) {
  let fence = '```'
  while (text.includes(fence)) fence += '`'
  return fence
}

function codeInline(text) {
  const tickRun = Math.max(0, ...Array.from(text.matchAll(/`+/g), (found) => found[0].length))
  const fence = '`'.repeat(tickRun + 1)
  return tickRun > 0 ? `${fence} ${text} ${fence}` : `\`${text}\``
}

// the language a piece of code says it is written in: its own mark, or a class the way
// highlighters write it
function languageOfClass(element) {
  for (const one of [element, ...Array.from(element.querySelectorAll?.('code') ?? [])]) {
    const marked = String(one.getAttribute?.('data-language') ?? '').trim()
    if (/^[\w+#.-]+$/.test(marked)) return marked
    const found = String(one.getAttribute?.('class') ?? '').match(/(?:^|\s)(?:language|lang)-([\w+#.-]+)/)
    if (found) return found[1]
  }
  return ''
}

function isCodeOfLines(element, state) {
  return tagOf(element) === 'code' && /\n/.test(elementText(element, { dropList: state.dropList, isSpaceKept: true }))
}

// markdown of what an element holds. context: { dropList, blockList, count } (count: how many of
// each kind of block rule were used, for whoever checks the outcome)
export function markdownOf(element, context = {}) {
  const state = { dropList: context.dropList ?? [], blockList: context.blockList ?? [], count: context.count ?? {} }
  return blocksOf(element, state, true).join('\n\n').replace(/\n{3,}/g, '\n\n').trim()
}

function ruleOf(element, state) {
  return state.blockList.find((rule) => rule?.select && matchesSafe(element, rule.select)) ?? null
}

function isDropped(element, state) {
  return isHidden(element) || state.dropList.some((selector) => matchesSafe(element, selector))
}

function counted(state, kind) {
  state.count[kind] = (state.count[kind] ?? 0) + 1
}

function isBlockElement(element, state) {
  const rule = ruleOf(element, state)
  if (rule) return rule.as === 'code' || rule.as === 'quote' || rule.as === 'divider' || (rule.as === 'math' && rule.isInline !== true) || (rule.as === 'unwrap' && holdsBlock(element, state))
  return TAG_BLOCK.has(tagOf(element))
}

function holdsBlock(element, state) {
  return Array.from(element.childNodes ?? []).some((child) => child.nodeType === NODE_ELEMENT && !isDropped(child, state) && isBlockElement(child, state))
}

// the words written inside a line
function inlineOf(node, state) {
  if (node.nodeType === NODE_TEXT) return String(node.nodeValue ?? node.textContent ?? '').replace(/\s+/g, ' ')
  if (node.nodeType !== NODE_ELEMENT) return ''
  const tag = tagOf(node)
  if (isDropped(node, state)) return ''
  const inner = () => Array.from(node.childNodes ?? []).map((child) => inlineOf(child, state)).join('')
  const wrap = (mark) => {
    const text = inner()
    const core = text.trim()
    if (!core) return text
    // the marks hug the words: a space inside them would stop them from meaning anything
    return `${text.match(/^\s*/)[0]}${mark}${core}${mark}${text.match(/\s*$/)[0]}`
  }
  const rule = ruleOf(node, state)
  if (rule) {
    counted(state, rule.as)
    if (MARK_BY_RULE[rule.as]) return wrap(MARK_BY_RULE[rule.as])
    if (rule.as === 'divider') return ''
    if (rule.as === 'unwrap') return Array.from(node.childNodes ?? []).map((child) => inlineOf(child, state)).join('')
    if (rule.as === 'codeInline') return codeInline(pickRead(node, rule.text ?? {}, state) || elementText(node, state))
    if (rule.as === 'math') {
      const source = pickRead(node, rule.text ?? {}, state) || elementText(node, state)
      return rule.isInline === false ? `\n\n$$\n${source}\n$$\n\n` : `$${source}$`
    }
    if (rule.as === 'code') return codeInline(codeOf(node, rule, state).replace(/\s+/g, ' '))
  }
  if (TAG_SKIP.has(tag)) return ''
  if (tag === 'br') return '\n'
  if (tag === 'strong' || tag === 'b') return wrap('**')
  if (tag === 'em' || tag === 'i') return wrap('*')
  if (tag === 'del' || tag === 's' || tag === 'strike') return wrap('~~')
  if (tag === 'code' || tag === 'kbd' || tag === 'samp') {
    const text = elementText(node, { dropList: state.dropList, isSpaceKept: true })
    if (/\n/.test(text)) counted(state, 'codeLineBroken')
    return text ? codeInline(text.replace(/\s*\n\s*/g, ' ')) : ''
  }
  if (tag === 'a') {
    const text = inner().trim()
    const href = String(node.getAttribute('href') ?? '').trim()
    if (!href || href.startsWith('javascript:')) return text
    if (!text) return ''
    return text === href ? `<${href}>` : `[${text.replace(/[[\]]/g, '\\$&')}](${href.replace(/\s/g, '%20').replace(/\)/g, '%29')})`
  }
  if (tag === 'img') {
    const alt = String(node.getAttribute('alt') ?? '').replace(/[[\]]/g, '')
    const src = String(node.getAttribute('src') ?? '')
    // a picture written into its address would be the largest thing of the text: named, not carried
    return `![${alt}](${src.startsWith('data:') ? '' : src})`
  }
  if (tag === 'sup') return `^${inner().trim()}^`
  if (tag === 'sub') return `~${inner().trim()}~`
  return inner()
}

// the lines of a run of words, as the page breaks them
function paragraphTidy(text) {
  return text.split('\n').map((line) => line.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/^\n+|\n+$/g, '')
}

// a run of words as paragraphs: a line break of the page is a hard break of markdown (a backslash
// before the line end), two in a row part two paragraphs
function paragraphListOf(text) {
  return paragraphTidy(text).split(/\n{2,}/).map((one) => one.split('\n').join('\\\n')).filter(Boolean)
}

// the blocks of a list item under one another: only two paragraphs need an empty line between
function blocksJoinTight(blockList) {
  let out = ''
  blockList.forEach((block, index) => {
    if (index === 0) {
      out = block
      return
    }
    const isAttached = /^(?:[-*+] |\d+\. |```|~~~)/.test(block)
    out += `${isAttached ? '\n' : '\n\n'}${block}`
  })
  return out
}

function indentLines(text, prefixFirst, prefixRest) {
  return text.split('\n').map((line, index) => (index === 0 ? `${prefixFirst}${line}` : (line ? `${prefixRest}${line}` : ''))).join('\n')
}

function tableOf(element, state) {
  const rowList = Array.from(element.querySelectorAll('tr')).filter((row) => row.closest('table') === element)
  if (rowList.length === 0) return ''
  const cellText = (cell) => paragraphTidy(Array.from(cell.childNodes ?? []).map((child) => inlineOf(child, state)).join('')).replace(/\n+/g, '<br>').replace(/\|/g, '\\|')
  const rows = rowList.map((row) => Array.from(row.childNodes ?? []).filter((cell) => cell.nodeType === NODE_ELEMENT && ['td', 'th'].includes(tagOf(cell))).map(cellText))
  const width = Math.max(...rows.map((row) => row.length))
  if (width === 0) return ''
  const line = (row) => `| ${Array.from({ length: width }, (_unused, index) => row[index] ?? '').join(' | ')} |`
  return [line(rows[0]), `| ${Array.from({ length: width }, () => '---').join(' | ')} |`, ...rows.slice(1).map(line)].join('\n')
}

function listOf(element, state) {
  const isOrdered = tagOf(element) === 'ol'
  let number = Number(element.getAttribute('start')) || 1
  const itemList = []
  for (const child of Array.from(element.childNodes ?? [])) {
    if (child.nodeType !== NODE_ELEMENT || isDropped(child, state)) continue
    if (tagOf(child) !== 'li') {
      // a list drawn with something between it and its items
      itemList.push(...listOf(child, state).split('\n').filter(Boolean))
      continue
    }
    const marker = isOrdered ? `${number}. ` : '- '
    number += 1
    const body = blocksJoinTight(blocksOf(child, state, false))
    itemList.push(indentLines(body, marker, ' '.repeat(marker.length)))
  }
  return itemList.join('\n')
}

// the blocks an element holds, each a text of markdown. isLoose: paragraphs stand apart
function blocksOf(element, state, isLoose) {
  const blockList = []
  let run = ''
  const flush = () => {
    blockList.push(...paragraphListOf(run))
    run = ''
  }
  for (const child of Array.from(element.childNodes ?? [])) {
    if (child.nodeType === NODE_TEXT) {
      run += inlineOf(child, state)
      continue
    }
    if (child.nodeType !== NODE_ELEMENT || isDropped(child, state)) continue
    const tag = tagOf(child)
    const rule = ruleOf(child, state)
    if (rule && rule.as === 'unwrap') {
      if (holdsBlock(child, state)) {
        counted(state, 'unwrap')
        flush()
        blockList.push(...blocksOf(child, state, isLoose))
      } else {
        run += inlineOf(child, state)
      }
      continue
    }
    if (rule && rule.as === 'code') {
      flush()
      counted(state, 'code')
      const source = codeOf(child, rule, state)
      const language = (pickRead(child, rule.language ?? {}, state) || '').trim().split(/\s+/)[0] ?? ''
      const fence = fenceOf(source)
      blockList.push(`${fence}${language}\n${source}\n${fence}`)
      continue
    }
    if (rule && rule.as === 'math' && rule.isInline !== true) {
      flush()
      counted(state, 'math')
      blockList.push(`$$\n${(pickRead(child, rule.text ?? {}, state) || elementText(child, state)).trim()}\n$$`)
      continue
    }
    if (rule && rule.as === 'quote') {
      flush()
      counted(state, 'quote')
      blockList.push(indentLines(blocksOf(child, state, true).join('\n\n'), '> ', '> ').replace(/^$/gm, '>'))
      continue
    }
    if (rule && rule.as === 'divider') {
      flush()
      counted(state, 'divider')
      blockList.push('---')
      continue
    }
    if (rule && (rule.as === 'codeInline' || rule.as === 'math' || MARK_BY_RULE[rule.as])) {
      run += inlineOf(child, state)
      continue
    }
    if (TAG_SKIP.has(tag)) continue
    if (!rule && isCodeOfLines(child, state)) {
      // code of several lines standing on its own, not in a sentence: a block, whatever holds it
      flush()
      const source = codeOf(child, null, state)
      const fence = fenceOf(source)
      blockList.push(`${fence}${languageOfClass(child)}\n${source}\n${fence}`)
      continue
    }
    if (!rule && !TAG_BLOCK.has(tag)) {
      // an element of a line that holds blocks (a span around paragraphs) is passed through
      if (holdsBlock(child, state)) {
        flush()
        blockList.push(...blocksOf(child, state, isLoose))
      } else {
        run += inlineOf(child, state)
      }
      continue
    }
    flush()
    if (/^h[1-6]$/.test(tag)) {
      const text = paragraphTidy(Array.from(child.childNodes ?? []).map((one) => inlineOf(one, state)).join('')).replace(/\n+/g, ' ')
      if (text) blockList.push(`${'#'.repeat(Number(tag[1]))} ${text}`)
    } else if (tag === 'p' && !holdsBlock(child, state)) {
      blockList.push(...paragraphListOf(Array.from(child.childNodes ?? []).map((one) => inlineOf(one, state)).join('')))
    } else if (tag === 'ul' || tag === 'ol') {
      const text = listOf(child, state)
      if (text) blockList.push(text)
    } else if (tag === 'pre') {
      const source = codeOf(child, null, state)
      const fence = fenceOf(source)
      blockList.push(`${fence}${languageOfClass(child)}\n${source}\n${fence}`)
    } else if (tag === 'blockquote') {
      const text = blocksOf(child, state, true).join('\n\n')
      if (text) blockList.push(text.split('\n').map((line) => (line ? `> ${line}` : '>')).join('\n'))
    } else if (tag === 'hr') {
      blockList.push('---')
    } else if (tag === 'table') {
      const text = tableOf(child, state)
      if (text) blockList.push(text)
    } else {
      // a box of no meaning of its own: what it holds
      blockList.push(...blocksOf(child, state, isLoose))
    }
  }
  flush()
  return blockList
}
