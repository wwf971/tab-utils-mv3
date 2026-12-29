// A chat taken from a page WITHOUT a recipe, two ways, each checked like a run of a recipe
// (recipe-run.js: the same answer { chat, check, previewList }):
//
//   chatOfLines(read, { title?, messageList: [{ role, line | lineList, content? }], drop?, block? })
//       someone POINTS at the elements that hold the messages (by the lines of the reading form,
//       page-read.js); the words are copied by the code, as a recipe copies them
//   chatOfWritten(read, { title?, messageList: [{ role, text, model?, time? }] })
//       someone TYPES the messages; every word is then looked for on the page, so words that are
//       not there are seen
//
// Neither is a recipe: nothing of it is kept for the next page. They are what is left when no
// recipe fits and none is worth writing.

import { bodyOf, elementAtLine, elementHead, elementText, elementTextPartList, selectAll } from './page-read.js'
import { markdownOf } from './html-markdown.js'
import { BLOCK_AS_LIST } from './recipe-run.js'
import { markdownBare, markdownWordsOnly, wordListOf, wordListOfParts, wordsFind } from './verbatim.js'

function cut(text, size) {
  return text.length > size ? `${text.slice(0, size)}…` : text
}

function isText(value) {
  return typeof value === 'string' && value.trim() !== ''
}

function timeRead(text) {
  const shown = String(text ?? '').trim()
  const timeMs = shown ? Date.parse(shown) : NaN
  return { timeText: shown, timeMs: Number.isFinite(timeMs) ? timeMs : 0 }
}

function titleOf(read, spec) {
  return String(spec.title ?? read.document.querySelector('title')?.textContent ?? '').trim()
}

function roleCountOf(messageList) {
  const roleCount = {}
  for (const message of messageList) roleCount[message.role] = (roleCount[message.role] ?? 0) + 1
  return roleCount
}

// how much of the words the body of the page shows stand in what was taken (dropped parts left out)
function pageShareOf(read, dropList, coveredCharCount) {
  const body = bodyOf(read.document)
  const pageCharCount = body ? elementTextPartList(body, { dropList }).reduce((sum, part) => sum + part.replace(/\s+/g, ' ').trim().length, 0) : 0
  return { pageCharCount, share: pageCharCount > 0 ? Math.min(1, coveredCharCount / pageCharCount) : 0 }
}

export function chatOfLines(read, spec = {}) {
  const problemList = []
  if (!Array.isArray(spec.messageList) || spec.messageList.length === 0) problemList.push('messageList is a list of at least one message')
  const dropList = Array.isArray(spec.drop) ? spec.drop.filter(isText) : []
  const blockList = Array.isArray(spec.block) ? spec.block : []
  blockList.forEach((rule, index) => {
    if (!rule || !isText(rule.select) || !BLOCK_AS_LIST.includes(rule.as)) problemList.push(`block[${index}] is { select, as: ${BLOCK_AS_LIST.join(' | ')} }`)
  })
  for (const select of [...dropList, ...blockList.map((rule) => rule?.select).filter(isText)]) {
    const found = selectAll(read, select)
    if (found.code !== 0) problemList.push(found.message)
  }
  const pointedList = []
  ;(Array.isArray(spec.messageList) ? spec.messageList : []).forEach((one, index) => {
    const where = `messageList[${index}]`
    if (!one || !isText(one.role)) {
      problemList.push(`${where}.role is a word (user, assistant, ...)`)
      return
    }
    const lineList = Array.isArray(one.lineList) ? one.lineList : [one.line]
    const elementList = []
    for (const line of lineList) {
      const element = Number.isInteger(line) ? elementAtLine(read, line) : null
      if (!element) problemList.push(`${where}: no element stands at line ${JSON.stringify(line)}`)
      else elementList.push(element)
    }
    pointedList.push({ role: one.role.trim().toLowerCase(), format: one.content === 'text' ? 'text' : 'markdown', elementList, model: String(one.model ?? '').trim(), time: timeRead(one.time) })
  })
  if (problemList.length > 0) return { code: -1, message: problemList.join('; '), data: { problemList } }

  const blockCount = {}
  const lostList = []
  let lostCount = 0
  let coveredCharCount = 0
  const messageList = []
  const previewList = []
  pointedList.forEach((pointed, index) => {
    const textList = []
    const partList = []
    for (const element of pointed.elementList) {
      textList.push(pointed.format === 'text' ? elementText(element, { dropList, isSpaceKept: true }) : markdownOf(element, { dropList, blockList, count: blockCount }))
      partList.push(...elementTextPartList(element, { dropList }))
    }
    const text = textList.filter(Boolean).join('\n\n')
    coveredCharCount += partList.reduce((sum, part) => sum + part.replace(/\s+/g, ' ').trim().length, 0)
    messageList.push({ role: pointed.role, format: pointed.format, text, model: pointed.model, timeText: pointed.time.timeText, timeMs: pointed.time.timeMs, id: '' })
    const found = wordsFind(wordListOfParts(partList), pointed.format === 'text' ? text : markdownBare(text), { listMax: 4 })
    lostCount += found.lostCount
    for (const lost of found.lostList) if (lostList.length < 12) lostList.push({ message: index + 1, word: lost.word, near: lost.near })
    previewList.push({
      message: index + 1, role: pointed.role, line: read.lineByNode.get(pointed.elementList[0]) ?? 0, element: elementHead(pointed.elementList[0]),
      charCount: text.length, begins: cut(text.replace(/\s+/g, ' '), 100), ends: text.length > 160 ? `…${text.replace(/\s+/g, ' ').slice(-60)}` : '',
    })
  })
  const emptyCount = messageList.filter((message) => !message.text.trim()).length
  const roleCount = roleCountOf(messageList)
  const page = pageShareOf(read, dropList, coveredCharCount)
  const itemList = [
    { name: 'messages', isPassed: messageList.length > 0, text: `${messageList.length} message${messageList.length === 1 ? '' : 's'} pointed at (${Object.entries(roleCount).map(([role, count]) => `${role} ${count}`).join(', ')})` },
    { name: 'empty', isPassed: emptyCount === 0, text: emptyCount === 0 ? 'No message is empty' : `${emptyCount} message${emptyCount === 1 ? ' is' : 's are'} empty` },
    { name: 'words', isPassed: lostCount === 0, text: lostCount === 0 ? 'Every word a message shows was written' : `${lostCount} word${lostCount === 1 ? '' : 's'} a message shows ${lostCount === 1 ? 'was' : 'were'} not written` },
  ]
  const check = {
    isPassed: itemList.every((item) => item.isPassed), itemList, messageCount: messageList.length, roleCount,
    coverage: { share: Math.round(page.share * 1000) / 1000, coveredCharCount, areaCharCount: page.pageCharCount, pageCharCount: page.pageCharCount },
    uncoveredCount: 0, uncoveredList: [], lostCount, lostList, blockCount,
    noteList: [`The messages hold ${(page.share * 100).toFixed(1)}% of the words the page shows: whether a message was left out is for whoever pointed to say`],
  }
  return { code: 0, data: { chat: { kind: 'chat', title: titleOf(read, spec), timeText: '', timeMs: 0, messageList }, check, previewList, selectorList: [] } }
}

export function chatOfWritten(read, spec = {}) {
  const problemList = []
  if (!Array.isArray(spec.messageList) || spec.messageList.length === 0) problemList.push('messageList is a list of at least one message')
  ;(Array.isArray(spec.messageList) ? spec.messageList : []).forEach((one, index) => {
    if (!one || !isText(one.role)) problemList.push(`messageList[${index}].role is a word (user, assistant, ...)`)
    if (!one || typeof one.text !== 'string') problemList.push(`messageList[${index}].text is the message, as markdown`)
  })
  if (problemList.length > 0) return { code: -1, message: problemList.join('; '), data: { problemList } }

  const body = bodyOf(read.document)
  const pageText = body ? elementTextPartList(body).join('') : ''
  const addedList = []
  let addedCount = 0
  let wordCount = 0
  let foundCharCount = 0
  const messageList = []
  const previewList = []
  spec.messageList.forEach((one, index) => {
    const text = one.text.replace(/\r\n?/g, '\n').trim()
    const time = timeRead(one.time)
    messageList.push({ role: one.role.trim().toLowerCase(), format: one.format === 'text' ? 'text' : 'markdown', text, model: String(one.model ?? '').trim(), timeText: time.timeText, timeMs: time.timeMs, id: '' })
    // every word that was typed, looked for on the page
    const found = wordsFind(wordListOf(markdownWordsOnly(text)), pageText, { listMax: 4 })
    wordCount += found.wordCount
    addedCount += found.lostCount
    foundCharCount += found.charCount - found.lostCharCount
    for (const lost of found.lostList) if (addedList.length < 12) addedList.push({ message: index + 1, word: lost.word, near: lost.near })
    previewList.push({ message: index + 1, role: messageList[index].role, line: 0, element: '', charCount: text.length, begins: cut(text.replace(/\s+/g, ' '), 100), ends: text.length > 160 ? `…${text.replace(/\s+/g, ' ').slice(-60)}` : '' })
  })
  const emptyCount = messageList.filter((message) => !message.text).length
  const roleCount = roleCountOf(messageList)
  const pageWordCharCount = wordListOf(pageText).reduce((sum, word) => sum + word.length, 0)
  const share = pageWordCharCount > 0 ? Math.min(1, foundCharCount / pageWordCharCount) : 0
  const itemList = [
    { name: 'messages', isPassed: messageList.length > 0, text: `${messageList.length} message${messageList.length === 1 ? '' : 's'} written (${Object.entries(roleCount).map(([role, count]) => `${role} ${count}`).join(', ')})` },
    { name: 'empty', isPassed: emptyCount === 0, text: emptyCount === 0 ? 'No message is empty' : `${emptyCount} message${emptyCount === 1 ? ' is' : 's are'} empty` },
    { name: 'added', isPassed: addedCount === 0, text: addedCount === 0 ? `Every one of the ${wordCount} words written stands on the page` : `${addedCount} of the ${wordCount} words written ${addedCount === 1 ? 'does' : 'do'} not stand on the page` },
  ]
  const check = {
    isPassed: itemList.every((item) => item.isPassed), itemList, messageCount: messageList.length, roleCount,
    coverage: { share: Math.round(share * 1000) / 1000, coveredCharCount: foundCharCount, areaCharCount: pageWordCharCount, pageCharCount: pageWordCharCount },
    uncoveredCount: 0, uncoveredList: [], lostCount: addedCount, lostList: addedList, blockCount: {},
    noteList: [`What was written holds ${(share * 100).toFixed(1)}% of the words the page shows: whether a message was left out is for whoever wrote it to say`],
  }
  return { code: 0, data: { chat: { kind: 'chat', title: titleOf(read, spec), timeText: '', timeMs: 0, messageList }, check, previewList, selectorList: [] } }
}
