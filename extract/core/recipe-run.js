// A recipe: how the content of one kind of page is found, said as data. It is read by the code
// here and never run as code itself, so a recipe written by anyone (a person, an assistant) can
// be tried on a page without trusting it.
//
//   {
//     kind: 'chat',
//     fit:     [{ select, countMin?, countMax? }],     what a page must hold for the recipe to fit it
//     area:    'selector',                             the part of the page the chat stands in
//     message: [{ role, select, content?, body?, model?, time?, id? }],
//     drop:    ['selector'],                           parts that are no content (buttons, labels)
//     block:   [{ select, as, language?, text?, isInline? }],     see html-markdown.js
//     title:   Pick,  time: Pick,                      where the title and the time of the chat are read
//     isSameRoleJoined: true                           messages of one role in a row are one message
//   }
//
// message: every element a rule names is a message, in the order of the page. role: a word
// ('user', 'assistant', ...) or a Pick that reads it. content: 'markdown' (default) or 'text' (the
// words as they were typed). body: a selector of the part inside the message that holds its words.
// model / time / id: Picks.
//
// recipeRun answers the chat it found AND how well that went (the check): a recipe is only as good
// as its last run on a real page.

import { bodyOf, elementHead, elementText, elementTextPartList, isHidden, selectAll } from './page-read.js'
import { markdownOf, pickRead } from './html-markdown.js'
import { markdownBare, wordListOfParts, wordsFind } from './verbatim.js'

export const RECIPE_KIND_LIST = ['chat']
export const BLOCK_AS_LIST = ['code', 'codeInline', 'math', 'quote', 'strong', 'emphasis', 'strike', 'divider', 'unwrap']
export const CONTENT_LIST = ['markdown', 'text']
// the share of the words of the area that must stand in a message
export const COVERAGE_MIN = 0.97

const RECIPE_KEY = ['kind', 'fit', 'area', 'message', 'drop', 'block', 'title', 'time', 'isSameRoleJoined']
const MESSAGE_KEY = ['role', 'select', 'content', 'body', 'model', 'time', 'id']
const BLOCK_KEY = ['select', 'as', 'language', 'text', 'isInline']
const FIT_KEY = ['select', 'countMin', 'countMax']
const PICK_KEY = ['select', 'closest', 'attr', 'join', 'value', 'isSpaceKept']

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isText(value) {
  return typeof value === 'string' && value.trim() !== ''
}

function keyProblem(value, keyList, where, problemList) {
  for (const key of Object.keys(value)) {
    if (!keyList.includes(key)) problemList.push(`${where}: "${key}" is not known (known: ${keyList.join(', ')})`)
  }
}

function pickProblem(pick, where, problemList) {
  if (pick === undefined) return
  if (!isObject(pick)) {
    problemList.push(`${where} is a Pick: { select?, closest?, attr?, join?, value? }`)
    return
  }
  keyProblem(pick, PICK_KEY, where, problemList)
  for (const key of ['select', 'closest', 'attr', 'join', 'value']) {
    if (pick[key] !== undefined && typeof pick[key] !== 'string') problemList.push(`${where}.${key} is a text`)
  }
}

// a recipe with its parts in the order they are read in (what it is, what it fits, where the
// messages stand, what is left out, then the rest): what is kept and shown
export function recipeTidy(recipe) {
  if (!isObject(recipe)) return recipe
  const out = {}
  for (const key of RECIPE_KEY) if (recipe[key] !== undefined) out[key] = recipe[key]
  for (const key of Object.keys(recipe)) if (!(key in out)) out[key] = recipe[key]
  return out
}

// what is wrong with the shape of a recipe: [] when it reads
export function recipeCheck(recipe) {
  const problemList = []
  if (!isObject(recipe)) return ['A recipe is an object']
  keyProblem(recipe, RECIPE_KEY, 'recipe', problemList)
  if (!RECIPE_KIND_LIST.includes(recipe.kind)) problemList.push(`kind is one of: ${RECIPE_KIND_LIST.join(', ')}`)
  if (!Array.isArray(recipe.message) || recipe.message.length === 0) {
    problemList.push('message is a list of at least one rule')
  } else {
    recipe.message.forEach((rule, index) => {
      const where = `message[${index}]`
      if (!isObject(rule)) {
        problemList.push(`${where} is an object`)
        return
      }
      keyProblem(rule, MESSAGE_KEY, where, problemList)
      if (!isText(rule.select)) problemList.push(`${where}.select is a css selector`)
      if (isObject(rule.role)) pickProblem(rule.role, `${where}.role`, problemList)
      else if (!isText(rule.role)) problemList.push(`${where}.role is a word (user, assistant, ...) or a Pick`)
      if (rule.content !== undefined && !CONTENT_LIST.includes(rule.content)) problemList.push(`${where}.content is one of: ${CONTENT_LIST.join(', ')}`)
      if (rule.body !== undefined && !isText(rule.body)) problemList.push(`${where}.body is a css selector`)
      for (const key of ['model', 'time', 'id']) pickProblem(rule[key], `${where}.${key}`, problemList)
    })
  }
  if (recipe.fit !== undefined) {
    if (!Array.isArray(recipe.fit)) problemList.push('fit is a list')
    else {
      recipe.fit.forEach((one, index) => {
        const where = `fit[${index}]`
        if (!isObject(one)) {
          problemList.push(`${where} is an object`)
          return
        }
        keyProblem(one, FIT_KEY, where, problemList)
        if (!isText(one.select)) problemList.push(`${where}.select is a css selector`)
        for (const key of ['countMin', 'countMax']) {
          if (one[key] !== undefined && !(Number.isInteger(one[key]) && one[key] >= 0)) problemList.push(`${where}.${key} is a whole number`)
        }
      })
    }
  }
  if (recipe.area !== undefined && !isText(recipe.area)) problemList.push('area is a css selector')
  if (recipe.drop !== undefined) {
    if (!Array.isArray(recipe.drop) || recipe.drop.some((one) => !isText(one))) problemList.push('drop is a list of css selectors')
  }
  if (recipe.block !== undefined) {
    if (!Array.isArray(recipe.block)) problemList.push('block is a list')
    else {
      recipe.block.forEach((rule, index) => {
        const where = `block[${index}]`
        if (!isObject(rule)) {
          problemList.push(`${where} is an object`)
          return
        }
        keyProblem(rule, BLOCK_KEY, where, problemList)
        if (!isText(rule.select)) problemList.push(`${where}.select is a css selector`)
        if (!BLOCK_AS_LIST.includes(rule.as)) problemList.push(`${where}.as is one of: ${BLOCK_AS_LIST.join(', ')}`)
        pickProblem(rule.language, `${where}.language`, problemList)
        pickProblem(rule.text, `${where}.text`, problemList)
        if (rule.isInline !== undefined && typeof rule.isInline !== 'boolean') problemList.push(`${where}.isInline is true or false`)
      })
    }
  }
  pickProblem(recipe.title, 'title', problemList)
  pickProblem(recipe.time, 'time', problemList)
  if (recipe.isSameRoleJoined !== undefined && typeof recipe.isSameRoleJoined !== 'boolean') problemList.push('isSameRoleJoined is true or false')
  return problemList
}

function timeRead(text) {
  const shown = String(text ?? '').trim()
  if (!shown) return { timeText: '', timeMs: 0 }
  const numeric = /^\d{10,13}(?:\.\d+)?$/.test(shown) ? Number(shown) * (shown.split('.')[0].length <= 10 ? 1000 : 1) : Date.parse(shown)
  return { timeText: shown, timeMs: Number.isFinite(numeric) ? Math.round(numeric) : 0 }
}

function cut(text, size) {
  return text.length > size ? `${text.slice(0, size)}…` : text
}

// Whether a page is one the recipe is for: every fit line holds. A recipe without fit lines fits
// when it finds a message.
export function recipeFit(read, recipe) {
  const lineList = []
  for (const one of recipe.fit ?? []) {
    const found = selectAll(read, one.select)
    const count = found.elementList.length
    const min = one.countMin ?? 1
    const isHeld = found.code === 0 && count >= min && (one.countMax === undefined || count <= one.countMax)
    lineList.push({ select: one.select, count, isHeld, message: found.code === 0 ? '' : found.message })
  }
  return { isFit: lineList.every((line) => line.isHeld), lineList }
}

// The recipe run on a page.
//   -> { code, message, data: { chat, check, previewList, selectorList } }
// chat:  { kind, title, timeText, timeMs, messageList: [{ role, format, text, model, timeText, timeMs, id }] }
// check: { isPassed, itemList: [{ name, isPassed, text }], messageCount, roleCount, coverage,
//          uncoveredList, lostList, blockCount }
export function recipeRun(read, recipe, option = {}) {
  const problemList = recipeCheck(recipe)
  if (problemList.length > 0) return { code: -1, message: `The recipe does not read: ${problemList.join('; ')}`, data: { problemList } }
  const document = read.document
  const dropList = recipe.drop ?? []
  const blockList = recipe.block ?? []
  const selectorList = []
  const selectorProblemList = []
  const named = (use, select) => {
    const found = selectAll(read, select)
    selectorList.push({ use, select, count: found.elementList.length })
    if (found.code !== 0) selectorProblemList.push(found.message)
    return found.elementList
  }

  const fit = recipeFit(read, recipe)
  for (const line of fit.lineList) selectorList.push({ use: 'fit', select: line.select, count: line.count })

  // the parts that are no content
  const droppedSet = new Set()
  for (const select of dropList) for (const element of named('drop', select)) droppedSet.add(element)
  for (const rule of blockList) named(`block ${rule.as}`, rule.select)

  // the messages, in the order of the page
  const ruleByElement = new Map()
  recipe.message.forEach((rule, index) => {
    for (const element of named(`message[${index}]`, rule.select)) {
      if (!ruleByElement.has(element)) ruleByElement.set(element, rule)
    }
  })
  if (selectorProblemList.length > 0) return { code: -1, message: selectorProblemList.join('; '), data: { problemList: selectorProblemList, selectorList } }

  const orderedList = [...ruleByElement.keys()].sort((one, other) => (read.orderByNode.get(one) ?? 0) - (read.orderByNode.get(other) ?? 0))
  // an element is out when it, or what holds it, is hidden or dropped
  const outByElement = new Map()
  const isOut = (element) => {
    if (!element || element.nodeType !== 1) return false
    if (outByElement.has(element)) return outByElement.get(element)
    const value = droppedSet.has(element) || isHidden(element) || isOut(element.parentNode)
    outByElement.set(element, value)
    return value
  }
  let nestedCount = 0
  let outCount = 0
  const messageElementList = []
  for (const element of orderedList) {
    if (isOut(element)) {
      outCount += 1
      continue
    }
    let holder = element.parentNode
    let isNested = false
    while (holder && holder.nodeType === 1) {
      if (ruleByElement.has(holder)) {
        isNested = true
        break
      }
      holder = holder.parentNode
    }
    if (isNested) nestedCount += 1
    else messageElementList.push(element)
  }

  const blockCount = {}
  const lostList = []
  let lostCount = 0
  let messageList = []
  const previewList = []
  messageElementList.forEach((element, index) => {
    const rule = ruleByElement.get(element)
    const format = rule.content === 'text' ? 'text' : 'markdown'
    let bodyList = [element]
    if (rule.body) {
      const found = selectAll(read, rule.body, element)
      bodyList = found.elementList.filter((one) => !isOut(one))
    }
    const textList = []
    const partList = []
    for (const body of bodyList) {
      textList.push(format === 'text' ? elementText(body, { dropList, isSpaceKept: true }) : markdownOf(body, { dropList, blockList, count: blockCount }))
      partList.push(...elementTextPartList(body, { dropList }))
    }
    const text = textList.filter(Boolean).join('\n\n')
    const role = (isObject(rule.role) ? pickRead(element, rule.role, { dropList }) : String(rule.role)).trim().toLowerCase() || 'unknown'
    const time = timeRead(pickRead(element, rule.time, { dropList }))
    const message = {
      role,
      format,
      text,
      model: pickRead(element, rule.model, { dropList }).trim(),
      timeText: time.timeText,
      timeMs: time.timeMs,
      id: pickRead(element, rule.id, { dropList }).trim()
    }
    messageList.push(message)
    // what the message shows against what was written of it
    const found = wordsFind(wordListOfParts(partList), format === 'text' ? text : markdownBare(text), { listMax: 4 })
    lostCount += found.lostCount
    for (const lost of found.lostList) if (lostList.length < 12) lostList.push({ message: index + 1, word: lost.word, near: lost.near })
    previewList.push({
      message: index + 1,
      role,
      line: read.lineByNode.get(element) ?? 0,
      element: elementHead(element),
      charCount: text.length,
      begins: cut(text.replace(/\s+/g, ' '), 100),
      ends: text.length > 160 ? `…${text.replace(/\s+/g, ' ').slice(-60)}` : '',
      ...(message.model ? { model: message.model } : {}),
      ...(message.timeText ? { time: message.timeText } : {})
    })
  })

  if (recipe.isSameRoleJoined) {
    const joinedList = []
    for (const message of messageList) {
      const last = joinedList[joinedList.length - 1]
      if (last && last.role === message.role && last.format === message.format) {
        last.text = [last.text, message.text].filter(Boolean).join('\n\n')
        last.model = last.model || message.model
      } else {
        joinedList.push({ ...message })
      }
    }
    messageList = joinedList
  }

  // how much of the words of the area stand in a message
  let areaElementList = []
  if (recipe.area) areaElementList = named('area', recipe.area)
  else areaElementList = [document.querySelector('main') ?? bodyOf(document)].filter(Boolean)
  const areaSet = new Set(areaElementList)
  const messageSet = new Set(messageElementList)
  const placeByElement = new Map()
  const placeOf = (element) => {
    if (!element || element.nodeType !== 1) return { isInArea: false, isInMessage: false }
    if (placeByElement.has(element)) return placeByElement.get(element)
    const above = placeOf(element.parentNode)
    const place = { isInArea: above.isInArea || areaSet.has(element), isInMessage: above.isInMessage || messageSet.has(element) }
    placeByElement.set(element, place)
    return place
  }
  let areaCharCount = 0
  let coveredCharCount = 0
  let pageCharCount = 0
  let uncoveredCount = 0
  const uncoveredList = []
  for (const line of read.lineList) {
    if (line.kind !== 'text') continue
    const holder = line.node.parentNode
    if (isOut(holder)) continue
    pageCharCount += line.text.length
    const place = placeOf(holder)
    if (place.isInMessage) {
      coveredCharCount += line.text.length
      areaCharCount += line.text.length
    } else if (place.isInArea) {
      areaCharCount += line.text.length
      uncoveredCount += 1
      if (uncoveredList.length < (option.uncoveredMax ?? 15)) uncoveredList.push({ line: line.number, in: elementHead(holder), text: cut(line.text, 100) })
    }
  }
  const share = areaCharCount > 0 ? coveredCharCount / areaCharCount : 0

  const roleCount = {}
  for (const message of messageList) roleCount[message.role] = (roleCount[message.role] ?? 0) + 1
  const emptyCount = messageList.filter((message) => !message.text.trim()).length
  const unusedList = selectorList.filter((one) => one.count === 0 && one.use !== 'fit')

  const itemList = [
    { name: 'fit', isPassed: fit.isFit, text: fit.isFit ? `The page is one the recipe is for (${fit.lineList.length} fit line${fit.lineList.length === 1 ? '' : 's'})` : `The page is not one the recipe is for: ${fit.lineList.filter((line) => !line.isHeld).map((line) => `${line.select} names ${line.count}`).join('; ')}` },
    { name: 'messages', isPassed: messageList.length > 0, text: `${messageList.length} message${messageList.length === 1 ? '' : 's'} (${Object.entries(roleCount).map(([role, count]) => `${role} ${count}`).join(', ') || 'none'})` },
    { name: 'empty', isPassed: emptyCount === 0, text: emptyCount === 0 ? 'No message is empty' : `${emptyCount} message${emptyCount === 1 ? ' is' : 's are'} empty` },
    { name: 'nested', isPassed: nestedCount === 0, text: nestedCount === 0 ? 'No message stands inside another' : `${nestedCount} element${nestedCount === 1 ? '' : 's'} named as a message stand inside another message (left out)` },
    { name: 'coverage', isPassed: share >= COVERAGE_MIN, text: `${(share * 100).toFixed(1)}% of the words of the area stand in a message (${coveredCharCount} of ${areaCharCount} characters; at least ${Math.round(COVERAGE_MIN * 100)}% is asked)${uncoveredCount > 0 ? `; ${uncoveredCount} piece${uncoveredCount === 1 ? '' : 's'} of text stand outside` : ''}` },
    { name: 'words', isPassed: lostCount === 0, text: lostCount === 0 ? 'Every word a message shows was written' : `${lostCount} word${lostCount === 1 ? '' : 's'} a message shows ${lostCount === 1 ? 'was' : 'were'} not written` }
  ]
  const check = {
    isPassed: itemList.every((item) => item.isPassed),
    itemList,
    messageCount: messageList.length,
    roleCount,
    coverage: { share: Math.round(share * 1000) / 1000, coveredCharCount, areaCharCount, pageCharCount },
    uncoveredCount,
    uncoveredList,
    lostCount,
    lostList,
    blockCount,
    noteList: [
      ...(blockCount.codeLineBroken > 0 ? [`${blockCount.codeLineBroken} piece${blockCount.codeLineBroken === 1 ? '' : 's'} of code of several lines ${blockCount.codeLineBroken === 1 ? 'was' : 'were'} written inside a line: a block rule (as: code) may be missing`] : []),
      ...(outCount > 0 ? [`${outCount} element${outCount === 1 ? '' : 's'} named as a message ${outCount === 1 ? 'is' : 'are'} hidden or dropped`] : []),
      ...unusedList.map((one) => `${one.use}: ${one.select} names nothing on this page`)
    ]
  }
  const pageTime = timeRead(pickRead(document.documentElement, recipe.time, { dropList }))
  const title = (recipe.title ? pickRead(document.documentElement, recipe.title, { dropList }) : (document.querySelector('title')?.textContent ?? '')).trim()
  return {
    code: 0,
    data: {
      chat: { kind: 'chat', title, timeText: pageTime.timeText, timeMs: pageTime.timeMs, messageList },
      check,
      previewList,
      selectorList
    }
  }
}

// a run as it is told to someone tuning the recipe: the check, the messages by how they begin,
// what stands outside and what was lost. Small enough to read whole.
export function runReport(data, option = {}) {
  const previewMax = option.previewMax ?? 12
  const previewList = data.previewList.length > previewMax
    ? [...data.previewList.slice(0, previewMax - 3), { skipped: data.previewList.length - previewMax }, ...data.previewList.slice(-3)]
    : data.previewList
  return {
    isPassed: data.check.isPassed,
    checkList: data.check.itemList.map((item) => `${item.isPassed ? 'ok' : 'NOT OK'} · ${item.text}`),
    noteList: data.check.noteList,
    title: data.chat.title,
    time: data.chat.timeText,
    messageList: previewList,
    uncoveredList: data.check.uncoveredList,
    lostList: data.check.lostList,
    blockCount: data.check.blockCount,
    selectorList: data.selectorList
  }
}
